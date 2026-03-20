const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('easySteamApi', {
  getInitialState: () => ipcRenderer.invoke('workflow:getInitialState'),
  clearLogs: () => ipcRenderer.invoke('workflow:clearLogs'),
  selectGameFolder: () => ipcRenderer.invoke('workflow:selectGameFolder'),
  selectRecentGame: (gameFolder) => ipcRenderer.invoke('workflow:selectRecentGame', gameFolder),
  runRecentGame: (gameFolder) => ipcRenderer.invoke('workflow:runRecentGame', gameFolder),
  getPacketRaftState: () => ipcRenderer.invoke('packetraft:getState'),
  openOrFocusPacketRaft: () => ipcRenderer.invoke('packetraft:openOrFocus'),
  getPacketRaftConnectionIntro: () => ipcRenderer.invoke('packetraft:getConnectionIntro'),
  prepareBroadcastFile: () => ipcRenderer.invoke('packetraft:prepareBroadcastFile'),
  saveBroadcastIps: (ips) => ipcRenderer.invoke('packetraft:saveBroadcastIps', { ips }),
  runWorkflow: (gameFolder) => ipcRenderer.invoke('workflow:run', gameFolder),
  getUserConfig: () => ipcRenderer.invoke('user:getConfig'),
  saveUserConfig: (payload) => ipcRenderer.invoke('user:saveConfig', payload),
  getGuideContent: () => ipcRenderer.invoke('guide:getContent'),
  openGuideExternal: (url) => ipcRenderer.invoke('guide:openExternal', url),
  onLog: (callback) => {
    const listener = (_event, entry) => callback(entry);
    ipcRenderer.on('log:append', listener);
    return () => ipcRenderer.removeListener('log:append', listener);
  }
});