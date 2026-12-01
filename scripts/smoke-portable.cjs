// Portable wrappers do not forward Electron's inspector output to Playwright.
// Launch the actual self-extracting EXE, then attach only to its isolated CDP port.
const { chromium } = require('playwright')
const { spawn, execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const net = require('node:net')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
;(async () => {
  const executable = path.resolve(process.argv[2])
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'miviplayer-portable-check-'))
  const listener = net.createServer(); await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve))
  const port = listener.address().port; await new Promise(resolve => listener.close(resolve))
  const child = spawn(executable, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--mute-audio', '--disable-features=CalculateNativeWinOcclusion'], { windowsHide: true, stdio: 'ignore', env: { ...process.env, MIVIPLAYER_SMOKE_TEST: '1' } })
  let browser, page
  try {
    let ready = false
    for (let i = 0; i < 225; i++) {
      try { ready = (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(500) })).ok } catch {}
      if (ready) break
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    assert.ok(ready, 'The portable executable started its own embedded browser')
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    page = browser.contexts().flatMap(context => context.pages()).find(item => item.url().startsWith('http://127.0.0.1:17656'))
    assert.ok(page, 'The portable app runs in its isolated test profile')
    await page.waitForSelector('.reference-player')
    await page.locator('.reference-more').dispatchEvent('click')
    const version = require('../package.json').version
    assert.equal((await page.locator('.popover-version').textContent()).trim(), `MiviPlayer ${version}`)
    assert.equal(await page.title(), 'MiviPlayer · 全屏歌词')
    assert.equal(await page.evaluate(() => typeof window.desktop.mediaSession), 'function')
    const icon = await (await page.request.get('http://127.0.0.1:17656/icon.ico')).body()
    const digest = value => crypto.createHash('sha256').update(value).digest('hex')
    assert.equal(digest(icon), digest(fs.readFileSync(path.resolve('public/icon.ico'))))
    const report = { result: 'PASS', version, method: 'standalone portable EXE launched with an isolated profile', executable, iconMatchesApproved: true, nativeBridgeAvailable: true, personalProfileUntouched: true }
    fs.writeFileSync(path.resolve('release/portable-smoke.json'), JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report, null, 2))
  } finally {
    if (page) await page.evaluate(() => window.desktop.control('close')).catch(() => {})
    if (browser) await browser.close().catch(() => {})
    child.kill()
    // Clean up only processes whose command line contains this unique test profile.
    const script = '$taskProfile=$env:MIVI_PORTABLE_TEST_PROFILE; Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "MiviPlayer.exe" -and $_.CommandLine.Contains($taskProfile) } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }'
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, env: { ...process.env, MIVI_PORTABLE_TEST_PROFILE: profile }, stdio: 'pipe' })
  }
})().catch(error => { console.error(error); process.exit(1) })
