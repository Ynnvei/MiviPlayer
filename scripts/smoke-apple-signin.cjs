const { _electron: electron } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs/promises')
;(async () => {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'sequoia-apple-signin-test-'))
  const executablePath = process.argv[2] && path.resolve(process.argv[2])
  const app = await electron.launch({ ...(executablePath ? { executablePath } : {}), args: [...(executablePath ? [] : ['.']), '--user-data-dir=' + userData], env: { ...process.env, SEQUOIA_SMOKE_TEST: '1' } })
  try {
    const page = await app.firstWindow()
    await page.waitForSelector('.sidebar-account'); await page.locator('.sidebar-account').click()
    const signIn = page.locator('.apple-login'); assert.equal(await signIn.isEnabled(), true)
    await signIn.click()
    const getState = () => page.evaluate(() => window.desktop.appleSession('status'))
    let state; const deadline = Date.now() + 60000
    while (Date.now() < deadline) {
      state = await getState()
      if (state.configured) break
      if (state.loadingError) throw new Error(state.loadingError)
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    assert.equal(state?.configured, true, 'Apple official website loads its real SDK in Electron')
    assert.equal(state.authorized, false, 'A fresh profile remains unauthenticated')
    let authOrigin = ''; let accountFieldPresent = false
    const loginDeadline = Date.now() + 30000
    while (Date.now() < loginDeadline) {
      for (const site of app.windows()) for (const frame of site.frames()) {
        if (/^https:\/\/idmsa\.apple\.com\//.test(frame.url())) {
          authOrigin = new URL(frame.url()).origin
          accountFieldPresent = await frame.locator('#account_name_text_field, input[type="email"]').count() > 0
        }
      }
      if (authOrigin && accountFieldPresent) break
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    assert.ok(authOrigin && accountFieldPresent, 'The official website displays a real Apple account form')
    state = await getState()
    assert.equal(state.loginMethod, 'website', 'Sign-in uses the official site button instead of a separate SDK authorization popup')
    const windows = app.windows()
    const official = windows.find(w => w.url().startsWith('https://music.apple.com/'))
    if (official) assert.equal(await official.evaluate(() => typeof window.desktop), 'undefined', 'Remote website has no local IPC bridge')
    await assert.rejects(() => page.evaluate(() => window.desktop.appleSession('api', { path: '/v1/me/account' })), /不允许/)
    // Closing both unauthenticated Apple windows must unblock the original sign-in button.
    await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) { if (w.webContents.getURL().startsWith('https://')) w.destroy() } })
    await page.waitForFunction(() => { const button = document.querySelector('.apple-login'); return button && !button.disabled }, { timeout: 10000 })
    console.log(JSON.stringify({ result: 'PASS', checks: ['button enabled without developer token', 'real Apple Music website SDK loaded', 'website native commerce sign-in used', 'real Apple account form displayed', 'unauthenticated session not treated as connected', 'no local IPC bridge on remote page', 'API path allowlist enforced', 'cancel restores sign-in button'], authOrigin, accountLoginVerified: false }, null, 2))
  } finally { await app.close() }
})().catch(e => { console.error(e); process.exit(1) })
