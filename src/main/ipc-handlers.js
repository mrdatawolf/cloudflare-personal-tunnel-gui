const { ipcMain, shell, clipboard, nativeTheme, BrowserWindow, dialog } = require('electron');
const fs = require('fs').promises;
const { processManager } = require('./process-manager');
const { configManager } = require('./config-manager');
const { checkCloudflaredInstalled } = require('./cloudflared-checker');
const { verifyDns } = require('./dns-verifier');
const { runPrechecks } = require('./prechecks');
const { sessionLog, redact } = require('./session-log');
const { runConnectionDiagnostics, reauthenticate } = require('./connection-troubleshooter');

const { validateTeleportHost, TELEPORT_RDP_PORT, canReachRdp } = require('./teleport');
const { resolveRdpClient, openRdpClient } = require('./rdp-client');

const CONNECTION_TYPES = ['cloudflare', 'teleport'];

const THEMES = ['system', 'light', 'dark'];

// Window background per theme - shown before the page paints and while resizing.
const WINDOW_BACKGROUND = { light: '#f6f7f9', dark: '#15171c' };

/**
 * Apply a theme preference: 'system' follows the desktop's dark-mode setting.
 * @param {string} theme
 */
function applyTheme(theme) {
  nativeTheme.themeSource = THEMES.includes(theme) ? theme : 'system';
}

function currentWindowBackground() {
  return nativeTheme.shouldUseDarkColors ? WINDOW_BACKGROUND.dark : WINDOW_BACKGROUND.light;
}

/**
 * Validate hostname format
 * @param {string} hostname
 * @returns {boolean}
 */
function validateHostname(hostname) {
  if (!hostname || typeof hostname !== 'string') {
    return false;
  }

  // Basic validation
  const hostnameRegex = /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  if (!hostnameRegex.test(hostname)) {
    return false;
  }

  // Prevent command injection
  if (hostname.includes(';') || hostname.includes('&') || hostname.includes('|')) {
    return false;
  }

  return true;
}

/**
 * Setup all IPC handlers
 */
function setupIpcHandlers() {
  // Tunnel operations
  ipcMain.handle('tunnel:start', async (event, hostname) => {
    try {
      if (!validateHostname(hostname)) {
        return { success: false, error: 'Invalid hostname format' };
      }

      const result = await processManager.startTunnel(hostname);
      return result;
    } catch (error) {
      console.error('[IPC] Error starting tunnel:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('tunnel:stop', async () => {
    try {
      await processManager.stopCloudflared();
      return { success: true };
    } catch (error) {
      console.error('[IPC] Error stopping tunnel:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('tunnel:get-status', async () => {
    try {
      const status = processManager.getTunnelStatus();
      return { success: true, status };
    } catch (error) {
      console.error('[IPC] Error getting tunnel status:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('teleport:open-rdp', async (event, host) => {
    try {
      if (!validateTeleportHost(host)) throw new Error('Invalid remote PC address');
      const client = resolveRdpClient(`${host}:${TELEPORT_RDP_PORT}`);
      if (!client) throw new Error('Install Remmina or FreeRDP first');
      if (!(await canReachRdp(host))) {
        throw new Error('Remote PC is unreachable. Connect to Teleport in WiFiman and run setup checks.');
      }
      await openRdpClient(client);
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // Configuration operations
  ipcMain.handle('config:load', async () => {
    try {
      const config = await configManager.load();
      return { success: true, config };
    } catch (error) {
      console.error('[IPC] Error loading config:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('config:set-connection-type', async (event, connectionType) => {
    if (!CONNECTION_TYPES.includes(connectionType)) {
      return { success: false, error: 'Invalid connection type' };
    }
    try {
      return { success: true, config: await configManager.update({ connectionType }) };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('config:save', async (event, hostname, connectionType = 'cloudflare') => {
    try {
      const teleport = connectionType === 'teleport';
      if (!CONNECTION_TYPES.includes(connectionType)
          || !(teleport ? validateTeleportHost(hostname) : validateHostname(hostname))) {
        return { success: false, error: 'Invalid remote address' };
      }
      if (teleport) await configManager.update({ teleportHost: hostname });
      else await configManager.save(hostname);
      return { success: true };
    } catch (error) {
      console.error('[IPC] Error saving config:', error);
      return { success: false, error: error.message };
    }
  });

  // Diagnostics operations
  ipcMain.handle('diagnostics:dns-lookup', async (event, hostname) => {
    try {
      if (!validateHostname(hostname)) {
        return { success: false, error: 'Invalid hostname format' };
      }

      const result = await verifyDns(hostname);
      return result;
    } catch (error) {
      console.error('[IPC] Error performing DNS lookup:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('diagnostics:check-cloudflared', async () => {
    try {
      const result = await checkCloudflaredInstalled();
      return result;
    } catch (error) {
      console.error('[IPC] Error checking cloudflared:', error);
      return { installed: false, message: error.message };
    }
  });

  ipcMain.handle('diagnostics:get-process-info', async () => {
    try {
      const info = processManager.getProcessInfo();
      return { success: true, info };
    } catch (error) {
      console.error('[IPC] Error getting process info:', error);
      return { success: false, error: error.message };
    }
  });

  // Connection troubleshooting
  ipcMain.handle('troubleshoot:run', async (event, hostname) => {
    try {
      if (!validateHostname(hostname)) {
        return { success: false, error: 'Enter a valid tunnel hostname first' };
      }
      return { success: true, ...(await runConnectionDiagnostics(hostname)) };
    } catch (error) {
      console.error('[IPC] Error running troubleshooter:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('troubleshoot:get-log', async () => ({
    success: true,
    log: sessionLog.toText(),
    verbose: processManager.verboseLogging
  }));

  ipcMain.handle('troubleshoot:clear-log', async () => {
    sessionLog.clear();
    return { success: true };
  });

  ipcMain.handle('troubleshoot:set-verbose', async (event, enabled) => {
    processManager.setVerboseLogging(enabled === true);
    return { success: true, verbose: processManager.verboseLogging };
  });

  ipcMain.handle('troubleshoot:reauth', async (event, hostname) => {
    if (!validateHostname(hostname)) {
      return { success: false, error: 'Invalid hostname format' };
    }
    if (processManager.cloudflaredProcess) {
      await processManager.stopCloudflared();
    }
    return reauthenticate(hostname);
  });

  ipcMain.handle('troubleshoot:save-report', async (event, text) => {
    if (typeof text !== 'string' || text.length > 2_000_000) {
      return { success: false, error: 'Invalid report' };
    }
    const win = BrowserWindow.fromWebContents(event.sender);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Save troubleshooting report',
      defaultPath: `tunnel-troubleshooting-${stamp}.txt`,
      filters: [{ name: 'Text', extensions: ['txt'] }]
    });
    if (canceled || !filePath) return { success: false, canceled: true };
    await fs.writeFile(filePath, redact(text), 'utf8');
    return { success: true, filePath };
  });

  // Startup / on-demand environment checks
  ipcMain.handle('prechecks:run', async (event, hostname, connectionType) => {
    try {
      if (connectionType === 'teleport') {
        return { success: true, ...(await runPrechecks(typeof hostname === 'string' ? hostname : '', connectionType)) };
      }
      const override = typeof hostname === 'string' && validateHostname(hostname.trim())
        ? hostname.trim()
        : undefined;
      return { success: true, ...(await runPrechecks(override)) };
    } catch (error) {
      console.error('[IPC] Error running prechecks:', error);
      return { success: false, error: error.message };
    }
  });

  // Theme
  ipcMain.handle('theme:get', async () => {
    const config = await configManager.load().catch(() => ({ theme: 'system' }));
    return { theme: config.theme, dark: nativeTheme.shouldUseDarkColors };
  });

  ipcMain.handle('theme:set', async (event, theme) => {
    if (!THEMES.includes(theme)) {
      return { success: false, error: 'Invalid theme' };
    }
    applyTheme(theme);
    await configManager.update({ theme });
    return { success: true, theme, dark: nativeTheme.shouldUseDarkColors };
  });

  // Keep native window background in sync when the desktop theme changes
  nativeTheme.on('updated', () => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.setBackgroundColor(currentWindowBackground());
    }
  });

  // Utility operations
  ipcMain.handle('utility:copy-text', async (event, text) => {
    // Large enough for a full troubleshooting report
    if (typeof text !== 'string' || text.length > 2_000_000) {
      return { success: false, error: 'Invalid text' };
    }
    clipboard.writeText(text);
    return { success: true };
  });

  ipcMain.handle('utility:open-external', async (event, url) => {
    try {
      // Validate URL to prevent malicious links
      if (!url || typeof url !== 'string') {
        return { success: false, error: 'Invalid URL' };
      }

      // Only allow https and http URLs
      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        return { success: false, error: 'Only HTTP(S) URLs are allowed' };
      }

      await shell.openExternal(url);
      return { success: true };
    } catch (error) {
      console.error('[IPC] Error opening external URL:', error);
      return { success: false, error: error.message };
    }
  });

  console.log('[IPC] All handlers registered');
}

module.exports = { setupIpcHandlers, applyTheme, currentWindowBackground };
