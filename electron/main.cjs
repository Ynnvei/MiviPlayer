const { app, BrowserWindow, ipcMain, shell, session, net, nativeImage } = require('electron')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
let mainWindow, server, previousBounds
let systemMediaBridge
let mediaAssets
let appleResources
let fullscreenRestore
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
    const port = isSmokeTest ? 17656 : 17655
    server.listen(port, '127.0.0.1', () => resolve(`http://127.0.0.1:${port}`))
  })
}
app.setName('MiviPlayer')
if (process.platform === 'win32') app.setAppUserModelId('studio.mivi.player')
// Reuse this app's existing profile so renaming does not log the user out.
// New profiles live in a subfolder, separate from other apps named MiviPlayer.
const legacyData = path.join(app.getPath('appData'), 'Sequoia Lyrics')
const lyricsData = fs.existsSync(legacyData) ? legacyData : path.join(app.getPath('appData'), 'MiviPlayer', 'DesktopLyrics')
if (!isSmokeTest) { fs.mkdirSync(lyricsData, { recursive: true }); app.setPath('userData', lyricsData) }
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus() } })
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'mediaKeySystem'))
    const origin = isDev ? 'http://127.0.0.1:5173' : await serve()
    mainWindow = new BrowserWindow({ width: 1280, height: 860, minWidth: 800, minHeight: 580, frame: false, show: !isSmokeTest, icon: path.join(__dirname, '../dist/icon.ico'), backgroundColor: '#f7f6f5', title: 'MiviPlayer', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: !isSmokeTest } })
    systemMediaBridge = require('./system-media.cjs')()
    appleResources = require('./apple-resource-session.cjs')({ parent: () => mainWindow, userData: app.getPath('userData'), isTest: isSmokeTest })
    const appleProvider = require('./apple-resource-provider.cjs')(appleResources)
    mediaAssets = require('./media-assets.cjs')((url, options) => net.fetch(url, options), { apple: appleProvider, imageSize: bytes => nativeImage.createFromBuffer(bytes).getSize() })
    mainWindow.on('closed', () => app.quit())
    ipcMain.handle('media-session', (event, action, payload) => {
      if (event.sender !== mainWindow.webContents) throw new Error('不允许的调用来源')
      return systemMediaBridge.request(action, payload)
    })
    ipcMain.handle('media-assets', (event, kind, payload) => {
      if (event.sender !== mainWindow.webContents) throw new Error('不允许的调用来源')
      return mediaAssets.lookup(kind, payload)
    })
    ipcMain.handle('apple-resources', (event, action) => {
      if (event.sender !== mainWindow.webContents) throw new Error('不允许的调用来源')
      return appleResources.handle(action)
    })
    const windowState = () => ({ maximized: mainWindow.isMaximized(), fullscreen: mainWindow.isFullScreen() })
    const enterFullscreen = () => {
      if (!mainWindow.isFullScreen()) fullscreenRestore = { alwaysOnTop: mainWindow.isAlwaysOnTop(), maximized: mainWindow.isMaximized(), bounds: mainWindow.getBounds() }
      mainWindow.setAlwaysOnTop(true, 'screen-saver')
      mainWindow.setFullScreen(true)
      mainWindow.setMenuBarVisibility(false)
      if (mainWindow.isVisible()) { mainWindow.focus(); mainWindow.moveTop() }
    }
    mainWindow.on('enter-full-screen', () => { if (!mainWindow.isDestroyed()) { fullscreenRestore ||= { alwaysOnTop: mainWindow.isAlwaysOnTop() }; mainWindow.setAlwaysOnTop(true, 'screen-saver') } })
    const restoreFullscreen = () => {
      if (mainWindow.isDestroyed() || !fullscreenRestore) return
      const restore = fullscreenRestore; fullscreenRestore = null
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
    })
    ipcMain.on('open-external', (event, url) => { if (event.sender !== mainWindow.webContents || typeof url !== 'string') return; try { const u = new URL(url); if (u.protocol === 'https:') void shell.openExternal(u.href) } catch {} })
    await mainWindow.loadURL(origin)
    mainWindow.setTitle('MiviPlayer')
    if (!isSmokeTest) mainWindow.maximize()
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
  server?.close(); app.quit()
})
