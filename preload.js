const { contextBridge, ipcRenderer } = require('electron');

// Expose secure API to renderer process
contextBridge.exposeInMainWorld('electronAPI', {
  // Config operations
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (config) => ipcRenderer.invoke('save-config', config),
  
  // Whitelist operations
  addToWhitelist: (ipEntry) => ipcRenderer.invoke('add-whitelist', ipEntry),
  removeFromWhitelist: (ip) => ipcRenderer.invoke('remove-whitelist', ip),
  
  // Blacklist operations  
  addToBlacklist: (ipEntry) => ipcRenderer.invoke('add-blacklist', ipEntry),
  removeFromBlacklist: (ip) => ipcRenderer.invoke('remove-blacklist', ip),
  
  // Toggle IP entry
  toggleIP: (listType, ip) => ipcRenderer.invoke('toggle-ip', listType, ip),
  
  // Settings
  updateSettings: (settings) => ipcRenderer.invoke('update-settings', settings),
  
  // Pending
  getPending: () => ipcRenderer.invoke('get-pending'),
  
  // Submissions/Info
  getSubmissions: () => ipcRenderer.invoke('get-submissions'),
  clearSubmissions: () => ipcRenderer.invoke('clear-submissions'),
  approveSubmission: (id, code) => ipcRenderer.invoke('approve-submission', id, code),
  copyToClipboard: (text) => ipcRenderer.invoke('copy-to-clipboard', text),
  
  // Troubleshooting
  setTroubleshootStatus: (data) => ipcRenderer.invoke('set-troubleshoot-status', data),
  
  // Logs
  getLogs: (lines) => ipcRenderer.invoke('get-logs', lines),
  clearLogs: () => ipcRenderer.invoke('clear-logs'),
  
  // Import/Export
  exportConfig: () => ipcRenderer.invoke('export-config'),
  importConfig: () => ipcRenderer.invoke('import-config'),
  
  // Event listeners
  onConfigChanged: (callback) => {
    ipcRenderer.on('config-changed', (event, config) => callback(config));
  },
  
  onLogsUpdated: (callback) => {
    ipcRenderer.on('logs-updated', (event, logs) => callback(logs));
  },
  
  onPendingUpdated: (callback) => {
    ipcRenderer.on('pending-updated', (event, pending) => callback(pending));
  },
  
  onSubmissionsUpdated: (callback) => {
    ipcRenderer.on('submissions-updated', (event, submissions) => callback(submissions));
  },
  
  onInitialData: (callback) => {
    ipcRenderer.on('initial-data', (event, data) => callback(data));
  },
  
  // Remove listeners
  removeAllListeners: (channel) => {
    ipcRenderer.removeAllListeners(channel);
  }
});