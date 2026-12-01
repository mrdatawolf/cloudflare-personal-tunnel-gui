const { spawn, exec } = require('child_process');
const { BrowserWindow } = require('electron');
const {
  RDP_LOCAL_PORT,
  STARTUP_TIMEOUT_MS,
  MAX_RECONNECT_ATTEMPTS,
  RECONNECT_DELAY_MS,
  OUTPUT_BUFFER_MAX_CHARS
} = require('./constants');
const { resolveRdpClient, noRdpClientMessage, isProcessRunning } = require('./rdp-client');
const { sessionLog } = require('./session-log');

// Matches cloudflared's "open this URL to authenticate" prompt and captures the URL.
const AUTH_URL_PATTERN = /A browser window should have opened at the following URL:\s*(\S+)\s*If the browser failed to open/i;

// This boilerplate always contains the word "failed", so output containing it
// must never be classified as an error by ERROR_LOG_PATTERN below.
const AUTH_URL_BOILERPLATE_PATTERN = /browser (window|failed)/i;

// cloudflared's structured logger marks real problems with these level tags
// (e.g. "... ERR Failed to connect error=..."). A naive search for the words
// "error"/"failed" anywhere in the output also matches normal informational
// text, so match on the log-level markers instead.
const ERROR_LOG_PATTERN = /\b(ERR|FATAL|FTL|PANIC)\b|^Error:/im;

// cloudflared's generic error when Cloudflare's edge answers the WebSocket
// upgrade with anything but 101 (Access redirect/deny, tunnel offline, WAF
// challenge, TLS inspection...). The real reason is only discoverable by
// repeating the request - see connection-troubleshooter.js.
const BAD_HANDSHAKE_PATTERN = /websocket: bad handshake/i;

// Printed by older cloudflared builds that don't know the --loglevel flag.
const UNKNOWN_FLAG_PATTERN = /flag provided but not defined/i;

// Loose set of phrases cloudflared has used to indicate the local proxy/tunnel
// is up and ready to accept connections.
const ESTABLISHED_PATTERNS = [
  /connection.*registered/i,
  /registered.*connection/i,
  /connection established/i,
  /tunnel.*ready/i,
  /started running connection/i,
  /listening/i
];

class ProcessManager {
  constructor() {
    this.cloudflaredProcess = null;
    this.rdpProcess = null;
    this.rdpClient = null;
    this.tunnelEstablished = false;
    this.rdpMonitorInterval = null;
    this.wasRdpRunning = false;
    this.currentHostname = null;

    this.outputBuffer = '';
    this.authUrlSent = false;
    this.userInitiatedStop = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.startupTimer = null;
    this.startTunnelResolve = null;

    // Run cloudflared with --loglevel debug (toggled from the Troubleshoot dialog)
    this.verboseLogging = false;
    this.retryWithoutVerbose = false;
  }

  setVerboseLogging(enabled) {
    this.verboseLogging = Boolean(enabled);
    sessionLog.add('app', `Verbose cloudflared logging ${this.verboseLogging ? 'enabled' : 'disabled'} (applies to the next connection)`);
  }

  /**
   * Start the cloudflared tunnel
   * @param {string} hostname - The tunnel hostname
   * @returns {Promise<{success: boolean, message?: string, error?: string}>}
   */
  async startTunnel(hostname) {
    if (this.cloudflaredProcess) {
      return { success: false, error: 'Tunnel is already running' };
    }

    this.currentHostname = hostname;
    this.tunnelEstablished = false;
    this.userInitiatedStop = false;
    this.authUrlSent = false;
    this.outputBuffer = '';

    return new Promise((resolve) => {
      this.startTunnelResolve = (result) => {
        this.startTunnelResolve = null;
        resolve(result);
      };

      try {
        const args = [
          'access',
          'rdp',
          '--hostname',
          hostname,
          '--url',
          `rdp://localhost:${RDP_LOCAL_PORT}`
        ];
        if (this.verboseLogging) {
          args.push('--loglevel', 'debug');
        }

        sessionLog.add('app', `Starting: cloudflared ${args.join(' ')}`);

        this.cloudflaredProcess = spawn('cloudflared', args, {
          windowsHide: true,
          shell: false
        });

        this.sendStatusUpdate('starting', `Starting tunnel to ${hostname}...`);

        // cloudflared writes most of its status/log output to stderr, but
        // handle both streams identically since we classify by content.
        this.cloudflaredProcess.stdout.on('data', (data) => this.handleProcessOutput(data, 'stdout'));
        this.cloudflaredProcess.stderr.on('data', (data) => this.handleProcessOutput(data, 'stderr'));

        // Monitor process exit
        this.cloudflaredProcess.on('exit', (code, signal) => {
          console.log(`[Cloudflared] Process exited with code ${code}, signal ${signal}`);
          sessionLog.add('app', `cloudflared exited (code ${code}, signal ${signal})`);
          this.handleCloudflaredExit(code);
        });

        this.cloudflaredProcess.on('error', (error) => {
          console.error('[Cloudflared] Spawn error:', error);
          sessionLog.add('app', `Failed to start cloudflared: ${error.message}`);
          this.sendError('tunnel', error.message);
          if (this.startTunnelResolve) {
            this.startTunnelResolve({ success: false, error: error.message });
          }
        });

        // Fallback: if no explicit "established" signal is seen, launch RDP
        // anyway after a short wait - the local proxy listener is normally
        // ready almost immediately after spawn.
        this.startupTimer = setTimeout(() => {
          this.startupTimer = null;
          if (!this.tunnelEstablished && this.cloudflaredProcess) {
            this.sendStatusUpdate('timeout', 'Tunnel connection not confirmed - launching RDP anyway...');
            const rdp = this.launchRDP();
            if (this.startTunnelResolve) {
              this.startTunnelResolve({
                success: true,
                message: 'Tunnel started (connection not confirmed)',
                warning: rdp.warning
              });
            }
          }
        }, STARTUP_TIMEOUT_MS);

      } catch (error) {
        console.error('[ProcessManager] Error starting tunnel:', error);
        if (this.startTunnelResolve) {
          this.startTunnelResolve({ success: false, error: error.message });
        }
      }
    });
  }

  /**
   * Handle a chunk of stdout/stderr output from cloudflared
   * @param {Buffer} data
   * @param {'stdout'|'stderr'} source
   */
  handleProcessOutput(data, source = 'stderr') {
    const text = data.toString();
    console.log('[Cloudflared]:', text);
    sessionLog.add(source, text);

    if (this.verboseLogging && UNKNOWN_FLAG_PATTERN.test(text)) {
      // This cloudflared doesn't support --loglevel: restart without it
      // (handled on exit) rather than reporting a failed connection.
      this.verboseLogging = false;
      this.retryWithoutVerbose = true;
      sessionLog.add('app', 'This cloudflared does not support --loglevel; retrying without verbose logging');
      return;
    }

    // Keep a rolling buffer so multi-line messages split across chunks
    // (like the auth URL prompt) can still be matched.
    this.outputBuffer = (this.outputBuffer + text).slice(-OUTPUT_BUFFER_MAX_CHARS);

    // Cloudflare Access auth prompt - surface it as a clickable link instead
    // of a wall of text, and instead of misclassifying it as an error.
    if (!this.authUrlSent) {
      const match = this.outputBuffer.match(AUTH_URL_PATTERN);
      if (match) {
        this.authUrlSent = true;
        this.sendAuthRequired(match[1]);
      }
    }

    if (!this.tunnelEstablished && ESTABLISHED_PATTERNS.some((re) => re.test(text))) {
      this.markTunnelEstablished();
    }

    if (BAD_HANDSHAKE_PATTERN.test(text)) {
      this.sendError('tunnel',
        'Cloudflare refused the connection to the remote PC ("websocket: bad handshake"). '
        + 'Click Troubleshoot to find out why.',
        { troubleshoot: true, raw: text.trim() });
    } else if (!AUTH_URL_BOILERPLATE_PATTERN.test(text) && ERROR_LOG_PATTERN.test(text)) {
      this.sendError('tunnel', text.trim(), { troubleshoot: true });
    }
  }

  /**
   * Mark the tunnel as established, launch RDP, and resolve startTunnel()
   */
  markTunnelEstablished() {
    if (this.tunnelEstablished) {
      return;
    }

    this.tunnelEstablished = true;
    this.reconnectAttempts = 0;

    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }

    this.sendStatusUpdate('established', 'Tunnel established, launching RDP...');
    const rdp = this.launchRDP();

    if (this.startTunnelResolve) {
      this.startTunnelResolve({
        success: true,
        message: 'Tunnel started successfully',
        warning: rdp.warning
      });
    }
  }

  /**
   * Launch the RDP client for this platform (mstsc on Windows; Remmina, then
   * FreeRDP on Linux). If none is available, warn and leave the tunnel up so
   * the user can connect with a client of their choice.
   * @returns {{launched: boolean, warning?: string}}
   */
  launchRDP() {
    const client = resolveRdpClient();

    if (!client) {
      const warning = noRdpClientMessage();
      console.warn('[ProcessManager]', warning);
      this.sendStatusUpdate('rdp-unavailable', warning);
      return { launched: false, warning };
    }

    this.rdpClient = client;

    try {
      this.rdpProcess = spawn(client.command, client.args, {
        windowsHide: false,
        detached: true,
        stdio: 'ignore'
      });

      // A missing/unlaunchable binary is reported asynchronously via 'error',
      // not thrown - without this handler it would crash the main process.
      this.rdpProcess.on('error', (error) => {
        console.error(`[ProcessManager] Error launching ${client.name}:`, error);
        this.stopRdpMonitoring();
        this.sendError('rdp', `Failed to launch ${client.name}: ${error.message}`);
      });

      this.rdpProcess.unref(); // Allow parent to exit independently

      this.sendStatusUpdate('connected', `RDP session launched (${client.name})`);

      // Start monitoring RDP process
      this.startRdpMonitoring();

      return { launched: true };
    } catch (error) {
      console.error('[ProcessManager] Error launching RDP:', error);
      this.sendError('rdp', `Failed to launch RDP: ${error.message}`);
      return { launched: false };
    }
  }

  /**
   * Monitor the RDP client by polling for its process
   */
  startRdpMonitoring() {
    if (this.rdpMonitorInterval) {
      clearInterval(this.rdpMonitorInterval);
    }

    this.rdpMonitorInterval = setInterval(() => {
      this.checkRdpRunning();
    }, 2000); // Check every 2 seconds
  }

  /**
   * Check whether the RDP client is still running
   */
  checkRdpRunning() {
    if (!this.rdpClient) {
      return;
    }

    isProcessRunning(this.rdpClient.processName, (error, isRunning) => {
      if (error) {
        console.error('[RDP Monitor] Error checking RDP:', error);
        return;
      }

      if (!isRunning && this.wasRdpRunning) {
        console.log('[RDP Monitor] RDP session ended');
        this.handleRdpDisconnected();
      }

      this.wasRdpRunning = isRunning;
    });
  }

  /**
   * Handle RDP disconnection
   */
  handleRdpDisconnected() {
    console.log('[ProcessManager] Handling RDP disconnection');

    this.stopRdpMonitoring();

    // Notify renderer
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('rdp:disconnected', {
        timestamp: new Date().toISOString()
      });
    }

    // Stop the tunnel
    this.stopCloudflared();
  }

  /**
   * Handle cloudflared process exit
   * @param {number|null} code
   */
  handleCloudflaredExit(code) {
    this.cloudflaredProcess = null;
    this.tunnelEstablished = false;

    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }

    if (this.retryWithoutVerbose && !this.userInitiatedStop && this.currentHostname) {
      this.retryWithoutVerbose = false;
      const pendingResolve = this.startTunnelResolve;
      this.startTunnelResolve = null;
      this.startTunnel(this.currentHostname).then((result) => pendingResolve?.(result));
      return;
    }

    if (this.startTunnelResolve) {
      this.startTunnelResolve({
        success: false,
        error: `Cloudflared exited unexpectedly (code: ${code})`
      });
    }

    if (this.userInitiatedStop) {
      // stopCloudflared() already reported the disconnect status
      this.stopRdpMonitoring();
      return;
    }

    const exitedWithError = code !== 0 && code !== null;

    if (exitedWithError && this.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
      this.scheduleReconnect();
      return;
    }

    if (exitedWithError) {
      this.sendStatusUpdate('error', this.reconnectAttempts > 0
        ? 'Tunnel connection lost and could not be re-established. Please reconnect manually.'
        : `Tunnel closed unexpectedly (code: ${code})`);
    } else {
      this.sendStatusUpdate('disconnected', 'Tunnel closed');
    }

    this.reconnectAttempts = 0;
    this.stopRdpMonitoring();
  }

  /**
   * Schedule an automatic reconnect attempt after an unexpected disconnect.
   * Does nothing if the user already requested a disconnect.
   */
  scheduleReconnect() {
    this.reconnectAttempts++;

    this.sendStatusUpdate('reconnecting',
      `Connection lost. Reconnecting (attempt ${this.reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})...`);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;

      if (this.userInitiatedStop || !this.currentHostname) {
        return;
      }

      this.startTunnel(this.currentHostname);
    }, RECONNECT_DELAY_MS);
  }

  /**
   * Stop the cloudflared process
   */
  async stopCloudflared() {
    this.userInitiatedStop = true;
    this.reconnectAttempts = 0;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }

    if (this.cloudflaredProcess) {
      try {
        if (process.platform === 'win32') {
          // Use taskkill to ensure process tree is killed
          const pid = this.cloudflaredProcess.pid;
          exec(`taskkill /pid ${pid} /T /F`, (error) => {
            if (error) {
              console.error('[ProcessManager] Error killing cloudflared:', error);
            }
          });
        } else {
          // cloudflared is spawned directly (no shell), so there is no
          // process tree to clean up - SIGTERM lets it shut down gracefully.
          this.cloudflaredProcess.kill('SIGTERM');
        }

        this.cloudflaredProcess = null;
        this.tunnelEstablished = false;
        this.currentHostname = null;
        this.sendStatusUpdate('disconnected', 'Tunnel stopped');
      } catch (error) {
        console.error('[ProcessManager] Error stopping tunnel:', error);
      }
    }

    this.stopRdpMonitoring();
  }

  /**
   * Stop all processes
   */
  async stopAll() {
    console.log('[ProcessManager] Stopping all processes');

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.stopRdpMonitoring();
    await this.stopCloudflared();
  }

  /**
   * Stop RDP process monitoring
   */
  stopRdpMonitoring() {
    if (this.rdpMonitorInterval) {
      clearInterval(this.rdpMonitorInterval);
      this.rdpMonitorInterval = null;
    }
  }

  /**
   * Get current tunnel status
   */
  getTunnelStatus() {
    return {
      running: this.cloudflaredProcess !== null,
      established: this.tunnelEstablished,
      hostname: this.currentHostname,
      rdpConnected: this.wasRdpRunning
    };
  }

  /**
   * Get process information for diagnostics
   */
  getProcessInfo() {
    return {
      cloudflared: {
        running: this.cloudflaredProcess !== null,
        pid: this.cloudflaredProcess?.pid || null,
        established: this.tunnelEstablished
      },
      rdp: {
        connected: this.wasRdpRunning,
        client: this.rdpClient?.name || null
      }
    };
  }

  /**
   * Send status update to renderer
   */
  sendStatusUpdate(status, message) {
    sessionLog.add('app', `Status: ${status} - ${message}`);
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('tunnel:status-changed', {
        status,
        message,
        timestamp: new Date().toISOString()
      });
    }
  }

  /**
   * Send the Cloudflare Access authentication URL to the renderer
   */
  sendAuthRequired(url) {
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('tunnel:auth-required', {
        url,
        timestamp: new Date().toISOString()
      });
    }
  }

  /**
   * Send error to renderer
   * @param {string} type
   * @param {string} message
   * @param {{troubleshoot?: boolean, raw?: string}} [extra]
   */
  sendError(type, message, extra = {}) {
    if (type !== 'tunnel') sessionLog.add('app', `Error (${type}): ${message}`);
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('error:occurred', {
        type,
        message,
        ...extra,
        timestamp: new Date().toISOString()
      });
    }
  }
}

// Create singleton instance
const processManager = new ProcessManager();

module.exports = { processManager };
