const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  control: action => ipcRenderer.invoke('window-control', action),
  external: url => ipcRenderer.send('open-external', url),
  mediaSession: (action, payload) => ipcRenderer.invoke('media-session', action, payload),
  playlistArtwork: url => ipcRenderer.invoke('playlist-artwork', url),
  mediaAssets: (kind, payload) => ipcRenderer.invoke('media-assets', kind, payload),
  appleResources: action => ipcRenderer.invoke('apple-resources', action),
  appleClient: (action, payload) => ipcRenderer.invoke('apple-client', action, payload),
  karaoke: (action, payload) => ipcRenderer.invoke('karaoke', action, payload),
  onKaraokeState: callback => { const listener = (_event, state) => callback(state); ipcRenderer.on('karaoke-state', listener); return () => ipcRenderer.removeListener('karaoke-state', listener) },
  onKaraokeAudio: callback => { const listener = (_event, packet) => callback(packet); ipcRenderer.on('karaoke-audio', listener); return () => ipcRenderer.removeListener('karaoke-audio', listener) },
  airplay: (action, payload) => ipcRenderer.invoke('airplay', action, payload),
  onAirplayState: callback => { const listener = (_event, state) => callback(state); ipcRenderer.on('airplay-state', listener); return () => ipcRenderer.removeListener('airplay-state', listener) },
  appUpdate: action => ipcRenderer.invoke('app-update', action),
  onUpdateState: callback => {
    const listener = (_event, state) => callback(state)
    ipcRenderer.on('update-state', listener)
    return () => ipcRenderer.removeListener('update-state', listener)
  },
  windowState: () => ipcRenderer.invoke('window-state'),
  onWindowState: callback => { const listener = (_event, state) => callback(state); ipcRenderer.on('window-state', listener); return () => ipcRenderer.removeListener('window-state', listener) },
})
