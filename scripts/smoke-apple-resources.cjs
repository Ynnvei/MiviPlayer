const { _electron: electron } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
;(async () => {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'sequoia-official-resources-'))
  const app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: ['--user-data-dir=' + userData], env: { ...process.env, SEQUOIA_SMOKE_TEST: '1' } })
  try {
    const page = await app.firstWindow()
    await page.waitForSelector('.reference-player')
    const button = page.getByRole('button', { name: '连接 Apple Music 资源', exact: true })
    assert.equal(await button.isEnabled(), true)
    await button.click()
    let state, loginOrigin = '', hasForm = false
    const deadline = Date.now() + 60000
    while (Date.now() < deadline) {
      state = await page.evaluate(() => window.desktop.appleResources('status'))
      if (state.loadingError) throw new Error(state.loadingError)
      for (const site of app.windows()) for (const frame of site.frames()) if (/^https:\/\/idmsa\.apple\.com\//.test(frame.url())) {
        loginOrigin = new URL(frame.url()).origin
        hasForm = await frame.locator('#account_name_text_field, input[type=email]').count() > 0
      }
      if (state.configured && hasForm) break
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    assert.equal(state.configured, true, 'Real MusicKit initialized in the official page')
    assert.equal(state.authorized, false, 'No authenticated resource access is claimed before sign-in')
    assert.ok(loginOrigin && hasForm, 'Real Apple ID login form is present')
    const official = app.windows().find(page => page.url().startsWith('https://music.apple.com/'))
    assert.equal(await official.evaluate(() => typeof window.desktop), 'undefined')
    await assert.rejects(() => page.evaluate(() => window.desktop.appleResources('api')), /不允许/)
    await app.evaluate(({ BrowserWindow }) => { for (const window of BrowserWindow.getAllWindows()) if (window.webContents.getURL().startsWith('https://')) window.destroy() })
    await page.waitForFunction(() => !document.querySelector('button[aria-label="连接 Apple Music 资源"]').disabled, undefined, { timeout: 15000 })
    await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.maximize() })
    await page.getByRole('button', { name: '退出全屏', exact: true }).waitFor()
    await page.getByRole('button', { name: '退出全屏', exact: true }).click()
    await page.waitForFunction(async () => !(await window.desktop.windowState()).maximized)
    console.log(JSON.stringify({ result: 'PASS', loginOrigin, checks: ['real Apple ID sign-in form', 'MusicKit initialized', 'no account credentials entered', 'remote page has no local bridge', 'resource-only action allowlist', 'cancel restores connect button', 'native maximize exits to window'], authenticatedResourcesVerified: false }, null, 2))
  } finally { await app.close() }
})().catch(error => { console.error(error); process.exit(1) })
