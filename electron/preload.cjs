const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  control: action => ipcRenderer.invoke('window-control', action),
  external: url => ipcRenderer.send('open-external', url),
  mediaSession: (action, payload) => ipcRenderer.invoke('media-session', action, payload),
  mediaAssets: (kind, payload) => ipcRenderer.invoke('media-assets', kind, payload),
  appleResources: action => ipcRenderer.invoke('apple-resources', action),
  windowState: () => ipcRenderer.invoke('window-state'),
  onWindowState: callback => { const listener = (_event, state) => callback(state); ipcRenderer.on('window-state', listener); return () => ipcRenderer.removeListener('window-state', listener) },
})
