const { ipcMain, shell } = require('electron');
const { processManager } = require('./process-manager');
const { configManager } = require('./config-manager');
const { checkCloudflaredInstalled } = require('./cloudflared-checker');
const { verifyDns } = require('./dns-verifier');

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

  ipcMain.handle('config:save', async (event, hostname) => {
    try {
      await configManager.save(hostname);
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

  // Utility operations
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

module.exports = { setupIpcHandlers };
