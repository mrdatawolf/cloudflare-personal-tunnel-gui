const { contextBridge, ipcRenderer } = require('electron');

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  // Tunnel operations
  startTunnel: (hostname) => ipcRenderer.invoke('tunnel:start', hostname),
  stopTunnel: () => ipcRenderer.invoke('tunnel:stop'),
  getTunnelStatus: () => ipcRenderer.invoke('tunnel:get-status'),

  // Config operations
  loadConfig: () => ipcRenderer.invoke('config:load'),
  saveConfig: (hostname, type) => ipcRenderer.invoke('config:save', hostname, type),
  setConnectionType: (type) => ipcRenderer.invoke('config:set-connection-type', type),
  openTeleportRdp: (host) => ipcRenderer.invoke('teleport:open-rdp', host),

  // Diagnostics
  dnsLookup: (hostname) => ipcRenderer.invoke('diagnostics:dns-lookup', hostname),
  checkCloudflared: () => ipcRenderer.invoke('diagnostics:check-cloudflared'),
  getProcessInfo: () => ipcRenderer.invoke('diagnostics:get-process-info'),

  // Connection troubleshooting
  runTroubleshooter: (hostname) => ipcRenderer.invoke('troubleshoot:run', hostname),
  getSessionLog: () => ipcRenderer.invoke('troubleshoot:get-log'),
  clearSessionLog: () => ipcRenderer.invoke('troubleshoot:clear-log'),
  setVerboseLogging: (enabled) => ipcRenderer.invoke('troubleshoot:set-verbose', enabled),
  reauthenticate: (hostname) => ipcRenderer.invoke('troubleshoot:reauth', hostname),
  saveReport: (text) => ipcRenderer.invoke('troubleshoot:save-report', text),

  // Startup checks
  runPrechecks: (hostname, type) => ipcRenderer.invoke('prechecks:run', hostname, type),

  // Theme ('system' | 'light' | 'dark')
  getTheme: () => ipcRenderer.invoke('theme:get'),
  setTheme: (theme) => ipcRenderer.invoke('theme:set', theme),

  // Utility
  openExternal: (url) => ipcRenderer.invoke('utility:open-external', url),
  copyText: (text) => ipcRenderer.invoke('utility:copy-text', text),

  // Event listeners (Main → Renderer)
  onTunnelStatusChanged: (callback) => {
    ipcRenderer.on('tunnel:status-changed', (_event, data) => callback(data));
  },
  onRdpDisconnected: (callback) => {
    ipcRenderer.on('rdp:disconnected', (_event, data) => callback(data));
  },
  onAuthRequired: (callback) => {
    ipcRenderer.on('tunnel:auth-required', (_event, data) => callback(data));
  },
  onError: (callback) => {
    ipcRenderer.on('error:occurred', (_event, data) => callback(data));
  },

  // Cleanup listeners
  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel)
});
