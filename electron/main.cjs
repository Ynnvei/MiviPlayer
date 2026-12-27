const { app, BrowserWindow, ipcMain, shell, dialog, session, net, nativeImage, utilityProcess } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { createGitHubFetch, createUpdater } = require('./app-updater.cjs')
let mainWindow, server, previousBounds
let systemMediaBridge
let mediaAssets
let appleResources
let appleClient
let airplay
let karaoke
let updater, updateDelay, updateInterval
let playbackRevision = 0
const playbackControl = require('./airplay/playback-control.cjs')(() => airplay)
let fullscreenRestore
let fullscreenRegion = ''
const startup = { mainStarted: performance.now() }
const isDev = process.argv.includes('--dev')
const isSmokeTest = !!(process.env.MIVIPLAYER_SMOKE_TEST || process.env.SEQUOIA_SMOKE_TEST)
const mediaTypes = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.webm': 'video/webm', '.ttf': 'font/ttf', '.woff2': 'font/woff2' }
function isApple(url) { try { const u = new URL(url); return u.protocol === 'https:' && (u.hostname === 'apple.com' || u.hostname.endsWith('.apple.com')) } catch { return false } }
function serve() {
  return new Promise(resolve => {
    const root = path.join(__dirname, '../dist')
    server = http.createServer((req, res) => {
      // Prevent other origins from reading the desktop app through its loopback server.
      if (req.headers['sec-fetch-site'] === 'cross-site') { res.writeHead(403); res.end(); return }
      let pathname
      try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname) } catch { res.writeHead(400); res.end(); return }
      const target = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
      if (!target.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return }
      fs.stat(target, (err, stats) => {
        if (err || !stats.isFile()) { res.writeHead(404); res.end(); return }
        const headers = { 'Content-Type': mediaTypes[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' }
        const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
        if (range) {
          const start = Number(range[1]); const end = Math.min(range[2] ? Number(range[2]) : stats.size - 1, stats.size - 1)
          if (start >= stats.size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${stats.size}` }); res.end(); return }
          res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stats.size}`, 'Content-Length': end - start + 1 })
          fs.createReadStream(target, { start, end }).pipe(res)
        } else { res.writeHead(200, { ...headers, 'Content-Length': stats.size }); fs.createReadStream(target).pipe(res) }
      })
    })
    // A stable origin is required for IndexedDB and Apple authorization to survive restarts.
    server.on('error', error => { if (error.code === 'EADDRINUSE') { app.quit() } else throw error })
    const port = isSmokeTest ? Number(process.env.MIVI_SMOKE_PORT) || 17756 : 17755
    server.listen(port, '127.0.0.1', () => resolve(`http://127.0.0.1:${port}`))
  })
}
app.setName('MiviPlayer')
if (process.platform === 'win32') app.setAppUserModelId('studio.mivi.client')
// Reuse this app's existing profile so renaming does not log the user out.
// New profiles live in a subfolder, separate from other apps named MiviPlayer.
const legacyData = path.join(app.getPath('appData'), 'Sequoia Lyrics')
const lyricsData = path.join(app.getPath('appData'), 'MiviPlayer', 'AppleClient')
if (!isSmokeTest) { fs.mkdirSync(lyricsData, { recursive: true }); app.setPath('userData', lyricsData) }
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus() } })
  app.whenReady().then(async () => {
    startup.appReady = performance.now()
    if (isSmokeTest) { global.__miviStartup = startup; global.__miviTestRequire = require }
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'mediaKeySystem'))
    const origin = isDev ? 'http://127.0.0.1:5173' : await serve()
    mainWindow = new BrowserWindow({ width: 1280, height: 860, minWidth: 800, minHeight: 580, frame: false, show: !isSmokeTest, icon: path.join(__dirname, '../dist/icon.ico'), backgroundColor: '#151619', title: 'MiviPlayer', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: !isSmokeTest } })
    startup.windowCreated = performance.now()
    updater = createUpdater({
      currentVersion: app.getVersion(),
      enabled: process.platform === 'win32' && process.arch === 'x64',
      fetch: createGitHubFetch(net),
      async saveDialog(filename) {
        const result = await dialog.showSaveDialog(mainWindow, {
          title: '保存 MiviPlayer 更新',
          defaultPath: path.join(app.getPath('downloads'), filename),
          filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
        })
        return result.canceled ? undefined : result.filePath
      },
      reveal: file => shell.showItemInFolder(file),
      changed: state => {
        if (!mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send('update-state', state)
      },
    })
    const updateActions = {
      status: updater.status,
      check: () => updater.check(true),
      download: updater.download,
      cancel: updater.cancel,
      reveal: updater.reveal,
    }
    ipcMain.handle('app-update', (event, action) => {
      if (event.sender !== mainWindow.webContents || event.senderFrame !== event.sender.mainFrame ||
          new URL(event.senderFrame.url).origin !== origin || !Object.hasOwn(updateActions, action)) {
        throw new Error('不允许的更新请求')
      }
      return updateActions[action]()
    })
    if (!isSmokeTest) mainWindow.maximize()
    const clientSession = () => isSmokeTest && global.__miviClientTestSession ? global.__miviClientTestSession : appleClient ||= require('./client/session.cjs')({ userData: app.getPath('userData') })
    const sendKaraoke = (channel, value) => { if (!mainWindow?.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send(channel, value) }
    const karaokeSession = () => karaoke ||= require('./karaoke/controller.cjs')({ fork: utilityProcess.fork, status: () => clientSession().status(), capture: (token, receive) => clientSession().captureKaraoke(token, receive), cancelCapture: token => clientSession().stopKaraoke(token), changed: value => sendKaraoke('karaoke-state', value), audio: value => sendKaraoke('karaoke-audio', value), airplayActive: () => !!airplay?.snapshot?.() && ['connecting','connected'].includes(airplay.snapshot().phase) })
    ipcMain.handle('karaoke', (event, action, payload) => {
      if (event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error('不允许的调用来源')
      return karaokeSession().handle(action, payload)
    })
    mainWindow.webContents.on('render-process-gone', () => { void karaoke?.stop() })
    mainWindow.webContents.on('did-start-navigation', (_event, _url, inPlace, isMainFrame) => { if (isMainFrame && !inPlace) void karaoke?.stop() })
    const airplaySession = () => airplay ||= require('./airplay/controller.cjs')({ fork: utilityProcess.fork, source: () => isSmokeTest && Number.isInteger(global.__miviAirplayTestSource) ? Promise.resolve({ pid: global.__miviAirplayTestSource }) : clientSession().audioSource(), changed: state => { if (!mainWindow?.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send('airplay-state',state) } })
    if (isSmokeTest) global.__miviAirplayTestPlayback = payload => airplaySession().playback(payload)
    ipcMain.handle('airplay', async (event, action, payload) => {
      if (event.sender !== mainWindow.webContents) throw new Error('不允许的调用来源')
      if (action === 'connect') await karaoke?.stop()
      return airplaySession().handle(action,payload)
    })
    const resourceAccount = () => appleResources ||= require('./apple-resource-session.cjs')({ parent: () => mainWindow, userData: app.getPath('userData'), isTest: isSmokeTest })
    const resourceSession = {
      async status() { const clientState = await clientSession().status(); return clientState.authorized ? { ...clientState, storefrontId: clientState.storefront } : resourceAccount().status() },
      async api(apiPath, options) { const clientState = await clientSession().status(); return clientState.authorized ? clientSession().api(apiPath, options) : resourceAccount().api(apiPath, options) },
    }
    const songAssets = () => mediaAssets ||= require('./media-assets.cjs')((url, options) => net.fetch(url, options), { apple: require('./apple-resource-provider.cjs')(resourceSession), imageSize: bytes => nativeImage.createFromBuffer(bytes).getSize() })
    mainWindow.on('closed', () => app.quit())
    ipcMain.handle('media-session', (event, action, payload) => {
      if (event.sender !== mainWindow.webContents) throw new Error('不允许的调用来源')
      systemMediaBridge ||= require('./system-media.cjs')()
      return systemMediaBridge.request(action, payload)
    })
    const readPlaylistArtwork = require('./client/playlist-artwork.cjs')
    ipcMain.handle('playlist-artwork', (event, source) => {
      if (event.sender !== mainWindow.webContents || event.senderFrame !== event.sender.mainFrame) return
      return readPlaylistArtwork(source, (url, options) => net.fetch(url, options))
    })
    ipcMain.handle('media-assets', (event, kind, payload) => {
      if (event.sender !== mainWindow.webContents) throw new Error('不允许的调用来源')
      return songAssets().lookup(kind, payload)
    })
    ipcMain.handle('apple-resources', (event, action) => {
      if (event.sender !== mainWindow.webContents) throw new Error('不允许的调用来源')
      return resourceAccount().handle(action)
    })
    ipcMain.handle('apple-client', async (event, action, payload) => {
      if (event.sender !== mainWindow.webContents) throw new Error('不允许的调用来源')
      if (action === 'disconnect') void airplay?.handle('disconnect')
      if (action === 'disconnect') await karaoke?.stop()
      let transport = false
      try {
        const policy = require('./client/policy.cjs')
        if (action === 'play') { policy.playRequest(payload); transport = true }
        else if (action === 'command') transport = ['play','pause','seek','next','previous'].includes(policy.commandRequest(payload).operation)
      } catch {}
      // The normal Apple dispatcher still validates requests. Audio gating is
      // local and never waits for inference or a network receiver.
      const control = transport ? karaoke?.beforePlayback(action, payload) : null
      const observationRevision = transport ? ++playbackRevision : playbackRevision
      const result = await playbackControl(action, payload, () => clientSession().handle(action, payload))
      if (control) void karaoke?.afterPlayback(control, result.ok ? result.data : undefined).catch(() => {})
      else if (result.ok && observationRevision === playbackRevision && ['status','connect'].includes(action)) karaoke?.observe(result.data)
      return result
    })
    const windowState = () => ({ maximized: mainWindow.isMaximized(), fullscreen: mainWindow.isFullScreen() })
    const fillFullscreenEdges = () => {
      if (mainWindow.isDestroyed() || !mainWindow.isFullScreen()) return
      mainWindow.setBackgroundColor('#101215')
      if (process.platform === 'win32') {
        // A rectangular native region prevents Windows 11's frameless-window
        // corner mask from exposing the desktop at the fullscreen corners.
        const { width, height } = mainWindow.getBounds()
        const shape = `${width}x${height}`
        if (shape !== fullscreenRegion) { fullscreenRegion = shape; mainWindow.setShape([{ x: 0, y: 0, width, height }]) }
      }
    }
    const enterFullscreen = () => {
      if (!mainWindow.isFullScreen()) fullscreenRestore = { alwaysOnTop: mainWindow.isAlwaysOnTop(), maximized: mainWindow.isMaximized(), bounds: mainWindow.getBounds(), background: mainWindow.getBackgroundColor() }
      mainWindow.setAlwaysOnTop(true, 'screen-saver')
      mainWindow.setFullScreen(true)
      fillFullscreenEdges()
      mainWindow.setMenuBarVisibility(false)
      if (mainWindow.isVisible()) { mainWindow.focus(); mainWindow.moveTop() }
    }
    mainWindow.on('enter-full-screen', () => { if (!mainWindow.isDestroyed()) { fullscreenRestore ||= { alwaysOnTop: mainWindow.isAlwaysOnTop() }; mainWindow.setAlwaysOnTop(true, 'screen-saver'); fillFullscreenEdges() } })
    mainWindow.on('resize', fillFullscreenEdges)
    const restoreFullscreen = () => {
      if (mainWindow.isDestroyed() || !fullscreenRestore) return
      const restore = fullscreenRestore; fullscreenRestore = null
      if (process.platform === 'win32') { mainWindow.setShape([]); fullscreenRegion = '' }
      mainWindow.setBackgroundColor(restore?.background || '#f7f6f5')
      mainWindow.setAlwaysOnTop(!!restore?.alwaysOnTop)
      if (restore?.maximized) mainWindow.maximize()
      else if (restore?.bounds) mainWindow.setBounds(restore.bounds, false)
    }
    mainWindow.on('leave-full-screen', restoreFullscreen)
    ipcMain.handle('window-state', event => event.sender === mainWindow.webContents ? windowState() : {})
    for (const name of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) mainWindow.on(name, () => { if (!mainWindow.webContents.isDestroyed()) mainWindow.webContents.send('window-state', windowState()) })
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isApple(url)) return { action: 'allow', overrideBrowserWindowOptions: { width: 650, height: 760, autoHideMenuBar: true, frame: true, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: undefined } } }
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })
    mainWindow.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(origin + '/') && url !== origin) { event.preventDefault(); if (url.startsWith('https://')) void shell.openExternal(url) } })
    ipcMain.handle('window-control', (event, action) => {
      if (event.sender !== mainWindow.webContents) return
      if (action === 'close') mainWindow.close()
      if (action === 'minimize') mainWindow.minimize()
      if (action === 'maximize') mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize()
      if (action === 'fullscreen') enterFullscreen()
      if (action === 'windowed') { if (mainWindow.isFullScreen()) { mainWindow.setFullScreen(false); if (!mainWindow.isFullScreen()) restoreFullscreen() } else if (mainWindow.isMaximized()) mainWindow.unmaximize() }
      if (action === 'mini') { previousBounds = mainWindow.getBounds(); if (mainWindow.isMaximized()) mainWindow.unmaximize(); mainWindow.setMinimumSize(340, 150); mainWindow.setSize(390, 154); mainWindow.setAlwaysOnTop(true) }
      if (action === 'restore') { mainWindow.setAlwaysOnTop(false); mainWindow.setMinimumSize(800, 580); if (previousBounds) mainWindow.setBounds(previousBounds); else mainWindow.setSize(1280, 860) }
      // Some Windows fullscreen transitions change the native flag without
      // emitting the expected event. Keep both renderer listeners in sync.
      if (!mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) { const state = windowState(); mainWindow.webContents.send('window-state',state); return state }
    })
    ipcMain.on('open-external', (event, url) => { if (event.sender !== mainWindow.webContents || typeof url !== 'string') return; try { const u = new URL(url); if (u.protocol === 'https:') void shell.openExternal(u.href) } catch {} })
    await mainWindow.loadURL(origin)
    startup.pageLoaded = performance.now()
    mainWindow.setTitle('MiviPlayer')
    if (app.isPackaged && !isSmokeTest) {
      updateDelay = setTimeout(() => void updater.check(), 12000)
      updateInterval = setInterval(() => void updater.check(), 6 * 60 * 60 * 1000)
    }
  })
}
app.on('window-all-closed', () => app.quit())
let exitPrepared = false
app.on('before-quit', event => {
  if (exitPrepared) return
  event.preventDefault(); exitPrepared = true
  systemMediaBridge?.close()
  mediaAssets?.close()
  appleResources?.destroy()
  airplay?.close()
  void karaoke?.close()
  server?.close()
  clearTimeout(updateDelay)
  clearInterval(updateInterval)
  void Promise.race([Promise.allSettled([appleClient?.destroy(), updater?.close()]), new Promise(resolve => setTimeout(resolve, 7000))]).finally(() => app.quit())
})
