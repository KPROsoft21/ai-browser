const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('browser', {
  // Navigation
  navigate: (url) => ipcRenderer.send('navigate', url),
  goBack: () => ipcRenderer.send('go-back'),
  goForward: () => ipcRenderer.send('go-forward'),
  reload: () => ipcRenderer.send('reload'),
  stop: () => ipcRenderer.send('stop-loading'),

  // Tabs
  newTab: (url) => ipcRenderer.send('new-tab', url),
  closeTab: (index) => ipcRenderer.send('close-tab', index),
  switchTab: (index) => ipcRenderer.send('switch-tab', index),

  // AI
  sendAICommand: (command) => ipcRenderer.send('ai-command', command),
  stopAI: () => ipcRenderer.send('stop-ai'),

  // Settings
  setSearchEngine: (engine) => ipcRenderer.send('set-search-engine', engine),
  setPanelOpen: (open) => ipcRenderer.send('set-panel-open', open),

  // Events
  onTabsUpdated: (cb) => ipcRenderer.on('tabs-updated', (_, data) => cb(data)),
  onAIStatus: (cb) => ipcRenderer.on('ai-status', (_, data) => cb(data)),

  platform: process.platform,
});
