const { spawn, exec } = require('child_process');
const { BrowserWindow } = require('electron');
const { RDP_LOCAL_PORT } = require('./constants');

class ProcessManager {
  constructor() {
    this.cloudflaredProcess = null;
    this.rdpProcess = null;
    this.tunnelEstablished = false;
    this.rdpMonitorInterval = null;
    this.wasRdpRunning = false;
    this.currentHostname = null;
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

    return new Promise((resolve) => {
      try {
        const args = [
          'access',
          'rdp',
          '--hostname',
          hostname,
          '--url',
          `rdp://localhost:${RDP_LOCAL_PORT}`
        ];

        this.cloudflaredProcess = spawn('cloudflared', args, {
          windowsHide: true,
          shell: false
        });

        this.sendStatusUpdate('starting', `Starting tunnel to ${hostname}...`);

        // Monitor stdout for tunnel establishment
        this.cloudflaredProcess.stdout.on('data', (data) => {
          const output = data.toString();
          console.log('[Cloudflared stdout]:', output);

          // Look for success indicators
          if (!this.tunnelEstablished &&
              (output.includes('Connection') ||
               output.includes('registered') ||
               output.includes('ready') ||
               output.toLowerCase().includes('tunnel'))) {
            this.tunnelEstablished = true;
            this.sendStatusUpdate('established', 'Tunnel established, launching RDP...');
            this.launchRDP();
            resolve({ success: true, message: 'Tunnel started successfully' });
          }
        });

        // Monitor stderr for errors
        this.cloudflaredProcess.stderr.on('data', (data) => {
          const error = data.toString();
          console.error('[Cloudflared stderr]:', error);

          // Don't treat all stderr as errors (cloudflared logs to stderr)
          // Only send critical errors
          if (error.toLowerCase().includes('error') || error.toLowerCase().includes('failed')) {
            this.sendError('tunnel', error);
          }
        });

        // Monitor process exit
        this.cloudflaredProcess.on('exit', (code, signal) => {
          console.log(`[Cloudflared] Process exited with code ${code}, signal ${signal}`);
          this.handleCloudflaredExit(code, signal);

          if (!this.tunnelEstablished) {
            resolve({
              success: false,
              error: `Cloudflared exited unexpectedly (code: ${code})`
            });
          }
        });

        this.cloudflaredProcess.on('error', (error) => {
          console.error('[Cloudflared] Spawn error:', error);
          this.sendError('tunnel', error.message);
          resolve({ success: false, error: error.message });
        });

        // Timeout if tunnel doesn't establish in 30 seconds
        setTimeout(() => {
          if (!this.tunnelEstablished) {
            this.sendStatusUpdate('timeout', 'Tunnel connection timeout - launching RDP anyway...');
            this.launchRDP();
            resolve({ success: true, message: 'Tunnel started (connection not confirmed)' });
          }
        }, 30000);

      } catch (error) {
        console.error('[ProcessManager] Error starting tunnel:', error);
        resolve({ success: false, error: error.message });
      }
    });
  }

  /**
   * Launch the RDP client
   */
  launchRDP() {
    try {
      this.rdpProcess = spawn('mstsc.exe', [`/v:localhost:${RDP_LOCAL_PORT}`], {
        windowsHide: false,
        detached: true,
        stdio: 'ignore'
      });

      this.rdpProcess.unref(); // Allow parent to exit independently

      this.sendStatusUpdate('connected', 'RDP session launched');

      // Start monitoring RDP process
      this.startRdpMonitoring();

    } catch (error) {
      console.error('[ProcessManager] Error launching RDP:', error);
      this.sendError('rdp', `Failed to launch RDP: ${error.message}`);
    }
  }

  /**
   * Monitor RDP process by polling for mstsc.exe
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
   * Check if RDP is running via tasklist
   */
  checkRdpRunning() {
    exec('tasklist /FI "IMAGENAME eq mstsc.exe" /FO CSV /NH', (error, stdout) => {
      if (error) {
        console.error('[RDP Monitor] Error checking RDP:', error);
        return;
      }

      const isRunning = stdout.includes('mstsc.exe');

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

    // Stop monitoring
    if (this.rdpMonitorInterval) {
      clearInterval(this.rdpMonitorInterval);
      this.rdpMonitorInterval = null;
    }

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
   */
  handleCloudflaredExit(code, signal) {
    this.cloudflaredProcess = null;
    this.tunnelEstablished = false;

    if (code !== 0 && code !== null) {
      this.sendStatusUpdate('error', `Tunnel closed unexpectedly (code: ${code})`);
    } else {
      this.sendStatusUpdate('disconnected', 'Tunnel closed');
    }
  }

  /**
   * Stop the cloudflared process
   */
  async stopCloudflared() {
    if (this.cloudflaredProcess) {
      try {
        // Use taskkill to ensure process tree is killed
        const pid = this.cloudflaredProcess.pid;
        exec(`taskkill /pid ${pid} /T /F`, (error) => {
          if (error) {
            console.error('[ProcessManager] Error killing cloudflared:', error);
          }
        });

        this.cloudflaredProcess = null;
        this.tunnelEstablished = false;
        this.currentHostname = null;
        this.sendStatusUpdate('disconnected', 'Tunnel stopped');
      } catch (error) {
        console.error('[ProcessManager] Error stopping tunnel:', error);
      }
    }

    // Stop RDP monitoring
    if (this.rdpMonitorInterval) {
      clearInterval(this.rdpMonitorInterval);
      this.rdpMonitorInterval = null;
    }
  }

  /**
   * Stop all processes
   */
  async stopAll() {
    console.log('[ProcessManager] Stopping all processes');

    if (this.rdpMonitorInterval) {
      clearInterval(this.rdpMonitorInterval);
      this.rdpMonitorInterval = null;
    }

    await this.stopCloudflared();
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
        connected: this.wasRdpRunning
      }
    };
  }

  /**
   * Send status update to renderer
   */
  sendStatusUpdate(status, message) {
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
   * Send error to renderer
   */
  sendError(type, message) {
    const mainWindow = BrowserWindow.getAllWindows()[0];
    if (mainWindow) {
      mainWindow.webContents.send('error:occurred', {
        type,
        message,
        timestamp: new Date().toISOString()
      });
    }
  }
}

// Create singleton instance
const processManager = new ProcessManager();

module.exports = { processManager };
