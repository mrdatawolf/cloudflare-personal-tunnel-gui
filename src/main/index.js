const { app, BrowserWindow } = require('electron');
const path = require('path');
const { setupIpcHandlers, applyTheme, currentWindowBackground } = require('./ipc-handlers');
const { configManager } = require('./config-manager');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 820,
    height: 760,
    minWidth: 560,
    minHeight: 600,
    title: 'Cloudflare Tunnel Manager',
    backgroundColor: currentWindowBackground(),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, '../preload/preload.js')
    }
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  // Avoid a flash of unstyled/wrong-theme content on startup
  mainWindow.once('ready-to-show', () => mainWindow.show());

  // Open DevTools in development (uncomment to debug)
  // mainWindow.webContents.openDevTools();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Initialize IPC handlers
setupIpcHandlers();

app.whenReady().then(async () => {
  // Apply the saved theme before the window exists so it opens in the right colors
  const config = await configManager.load().catch(() => ({ theme: 'system' }));
  applyTheme(config.theme);

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Cleanup on app exit
app.on('before-quit', async () => {
  const { processManager } = require('./process-manager');
  await processManager.stopAll();
});

// Export for access in other modules
module.exports = { getMainWindow: () => mainWindow };
