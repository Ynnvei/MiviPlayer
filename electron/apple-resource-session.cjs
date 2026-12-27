const { BrowserWindow, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const pageOperation = require('./apple-page.cjs')
const { allowAppleStorage } = require('./apple-permissions.cjs')
const { validateAppleAPI } = require('./apple-api-policy.cjs')
const appleURL = value => { try { const u = new URL(value); return u.protocol === 'https:' && (u.hostname === 'apple.com' || u.hostname.endsWith('.apple.com')) } catch { return false } }

// This session only authenticates and reads song resources. Playback remains in
// the user's Apple Music app. No account tokens leave the official page.
module.exports = function createAppleResourceSession({ parent, userData, isTest = false }) {
  const partition = 'persist:sequoia-apple-official'
  const account = session.fromPartition(partition)
  const marker = path.join(userData, 'apple-resources-enabled.json')
  let window, signingIn = false, attempted = false, authorized = false, loadingError = '', storefront = '', generation = 0
  account.setPermissionCheckHandler((contents, permission, origin, details) => allowAppleStorage(permission, origin, contents?.getURL(), details.embeddingOrigin))
  account.setPermissionRequestHandler((contents, permission, callback, details) => callback(allowAppleStorage(permission, details.requestingUrl, contents.getURL())))
  function secure(contents) {
    contents.on('will-navigate', (event, url) => { if (!appleURL(url)) event.preventDefault() })
    contents.on('will-redirect', (event, url) => { if (!appleURL(url)) event.preventDefault() })
    contents.setWindowOpenHandler(({ url }) => appleURL(url) ? { action: 'allow', overrideBrowserWindowOptions: { width: 660, height: 780, show: !isTest, autoHideMenuBar: true, webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, preload: undefined } } } : { action: 'deny' })
    contents.on('did-create-window', popup => secure(popup.webContents))
  }
  async function execute(request) {
    if (!window || window.isDestroyed()) return { open: false, authorized: false, error: 'window-closed' }
    if (!window.webContents.getURL().startsWith('https://music.apple.com/')) return { configured: false, authorized: false, error: 'not-ready' }
    let timer
    try { return await Promise.race([window.webContents.executeJavaScript(`(${pageOperation.toString()})(${JSON.stringify(request)})`, request.kind === 'authorize'), new Promise(resolve => { timer = setTimeout(() => resolve({ error: 'request-timeout' }), 12000) })]) }
    catch { return { error: 'not-ready' } }
    finally { clearTimeout(timer) }
  }
  function open(silent) {
    if (window && !window.isDestroyed()) { if (!silent && !isTest) { window.show(); window.focus() }; return }
    loadingError = ''
    window = new BrowserWindow({ title: 'Apple Music · 登录以获取歌词与动态封面', width: 1050, height: 800, show: !silent && !isTest, autoHideMenuBar: true, parent: parent(), backgroundColor: '#1d1d1f', webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false } })
    secure(window.webContents)
    window.on('close', event => { if (authorized) { event.preventDefault(); window.hide() } })
    window.on('closed', () => { window = null; authorized = false; signingIn = false })
    window.webContents.on('did-finish-load', () => { loadingError = '' })
    void window.loadURL('https://music.apple.com/').catch(() => { loadingError = 'Apple Music 官方页面加载失败，请检查网络后重试。' })
  }
  async function status() {
    if (!window || window.isDestroyed()) return { open: false, configured: false, authorized: false, loadingError, storefrontId: storefront }
    const state = await execute({ kind: 'status' })
    if (state.configured) {
      const justConnected = !authorized && !!state.authorized
      authorized = !!state.authorized
      if (justConnected) {
        generation++
        fs.writeFileSync(marker, JSON.stringify({ enabled: true }))
        signingIn = false; if (!isTest) window.hide()
      }
      if (signingIn && !attempted && !state.authorized && !state.loginPending) { const login = await execute({ kind: 'authorize' }); attempted = login.loginMethod === 'website' || !!login.loginPending }
    }
    return { open: true, loadingError, ...state, storefrontId: storefront, generation }
  }
  async function api(apiPath, options) {
    // Only the provider calls this. Account/library writes are not exposed.
    if (!/^\/v1\/(?:me\/storefront|catalog\/[a-z]{2}\/(?:search|songs\/\d+(?:\/(?:lyrics|syllable-lyrics))?|albums\/\d+))$/.test(apiPath)) throw new Error('不允许的资源路径')
    const request = validateAppleAPI({ path: apiPath, options })
    const result = await execute({ kind: 'api', ...request })
    if (result.error) throw new Error(result.error)
    if (apiPath === '/v1/me/storefront') storefront = result.data?.data?.[0]?.id || storefront
    return result.data
  }
  return {
    api, status,
    async handle(action) {
      if (action === 'connect') { signingIn = true; attempted = false; open(false); return { opened: true } }
      if (action === 'restore') { if (fs.existsSync(marker)) open(true); return status() }
      if (action === 'status') return status()
      if (action === 'hide') { window?.hide(); return { hidden: true } }
      if (action === 'logout') {
        authorized = false; signingIn = false; storefront = ''
        if (window && !window.isDestroyed()) window.destroy()
        window = null
        fs.rmSync(marker, { force: true }); await account.clearStorageData()
        return { authorized: false }
      }
      throw new Error('不允许的 Apple Music 资源操作')
    },
    destroy() { authorized = false; if (window && !window.isDestroyed()) window.destroy(); window = null },
  }
}
