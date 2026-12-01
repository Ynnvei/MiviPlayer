const { _electron: electron } = require('playwright')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
;(async () => {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'sequoia-lyrics-check-'))
  const app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: ['--user-data-dir='+userData, '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'], env: { ...process.env, SEQUOIA_SMOKE_TEST: '1' } })
  try {
    const page = await app.firstWindow(); await page.waitForSelector('.immersive')
    assert.equal(await app.evaluate(({ app }) => app.getName()), 'MiviPlayer', 'The native app uses the new project name')
    assert.equal(await page.title(), 'MiviPlayer · 全屏歌词', 'The page uses the new project name')
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()), 'MiviPlayer', 'The native window uses the new project name')
    // State transitions are timed in the browser suite. Hidden Electron windows
    // do not run the compositor at a predictable rate, so capture their end states.
    await page.addStyleTag({ content: '.reference-controls,.reference-track-info,.reference-seek-thumb{transition:none!important}' })
    assert.equal(await page.locator('.sidebar').count(), 0)
    assert.equal(await page.evaluate(() => typeof window.desktop.appleSession), 'undefined')
    const result = await page.evaluate(() => window.desktop.mediaSession('snapshot'))
    assert.ok(Array.isArray(result.sessions), 'The unpacked PowerShell helper reads real Windows media sessions')
    // Validate controls without changing a user's live music. Fixtures exist
    // only in this isolated verification process; no demo source ships in UI.
    await app.evaluate(({ ipcMain }) => {
      const state = { position: 6, at: Date.now(), status: 'Paused' }
      const position = () => state.position + (state.status === 'Playing' ? (Date.now() - state.at) / 1000 : 0)
      ipcMain.removeHandler('media-session')
      ipcMain.handle('media-session', (_event, action, payload) => {
        if (action === 'control') {
          state.position = position(); state.at = Date.now()
          if (payload.operation === 'play') state.status = 'Playing'
          if (payload.operation === 'pause') state.status = 'Paused'
          if (payload.operation === 'seek') state.position = payload.value
          return { ok: true, confirmed: true, position: state.position }
        }
        const artwork = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><rect width="1200" height="1200" fill="#080b16"/><path d="M0 0h600v1200H0z" fill="#ad203f"/><circle cx="780" cy="560" r="340" fill="#6d829e"/></svg>')
        return { current: 'Spotify.exe', sessions: [{ id: 'Spotify.exe', title: 'Packaged source fixture', artist: 'Verification fixture', album: 'Test only', status: state.status, position: position(), capturedAt: Date.now(), rate: 1, duration: 180, canSeek: true, artwork, artworkWidth: 1200 }] }
      })
      ipcMain.removeHandler('media-assets')
      ipcMain.handle('media-assets', (_event, kind) => kind === 'lyrics' ? { text: '<tt xmlns:ttm="http://www.w3.org/ns/ttml#metadata"><body><p begin="0s" end="5s">First fixture line</p><p begin="5s" end="12s"><span begin="5s" end="8s">Second</span> <span begin="8s" end="12s">fixture line</span></p><p begin="12s" end="180s"><span begin="12s" end="16s">Seek target</span> <span begin="16s" end="180s">fixture</span><span ttm:role="x-translation">Auxiliary annotation</span></p></body></tt>', provider: 'Verification fixture', format: 'ttml' } : {})
    })
    await page.locator('.reference-source-zone').hover()
    await page.getByRole('button', { name: '选择系统播放源', exact: true }).click()
    assert.equal(await page.locator('.source-picker').count(), 1)
    await page.screenshot({ path: 'screenshots/system-sources.png' })
    assert.ok(!(await page.locator('.source-picker').textContent()).includes('演示动画'))
    await page.getByRole('button', { name: '刷新播放源', exact: true }).click()
    await page.locator('.source-picker').getByRole('button', { name: /Spotify/ }).click()
    await page.getByRole('button', { name: '播放', exact: true }).click()
    await page.waitForFunction(() => +document.querySelector('.reference-seek input').value > 6.2)
    await page.getByRole('button', { name: 'Seek target fixture', exact: true }).click()
    await page.waitForTimeout(800)
    assert.equal(await page.locator('.reference-line-text > *').count(), 0, 'Packaged lyrics render complete sentences even when input has nested timestamps')
    assert.equal(await page.locator('.reference-line.active .reference-line-text').textContent(), 'Seek target fixture')
    assert.equal((await page.locator('.reference-lines').textContent()).includes('Auxiliary annotation'), false, 'Only original lyrics are displayed in the packaged app')
    await page.screenshot({ path: 'screenshots/lyrics-only.png' })
    const background = await page.evaluate(() => {
      const source = document.querySelector('.artwork-background-fallback') || document.querySelector('.artwork-background canvas')
      const c = document.createElement('canvas'); c.width = 64; c.height = 36
      const ctx = c.getContext('2d'); ctx.drawImage(source, 0, 0, 64, 36)
      const pixels = [...ctx.getImageData(0, 0, 64, 36).data].filter((_value, i) => i % 4 !== 3)
      return { renderer: document.querySelector('.artwork-background-fallback') ? 'canvas' : 'webgl', range: Math.max(...pixels) - Math.min(...pixels) }
    })
    assert.ok(background.range > 10, 'Packaged artwork flow contains cover-derived colour variation')
    await page.locator('.reference-player[data-controls=idle]').waitFor()
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.reference-controls')).opacity) < .001 && Number(getComputedStyle(document.querySelector('.reference-track-info')).opacity) > .999, undefined, { polling: 100 })
    assert.equal(await page.locator('.reference-controls').evaluate(el => getComputedStyle(el).opacity), '0')
    assert.equal(await page.locator('.reference-track-info').evaluate(el => getComputedStyle(el).opacity), '1')
    await page.screenshot({ path: 'screenshots/effect-idle-2.3.png' })
    await page.mouse.move(40, 400)
    // The test window is intentionally hidden. Windows may discard native moves
    // for it; the browser suite separately exercises trusted pointer input.
    await page.dispatchEvent('.reference-player', 'pointermove', { clientX: 40, clientY: 400, pointerType: 'mouse' })
    await page.locator('.reference-player[data-controls=active]').waitFor({ state: 'attached' })
    assert.equal(await page.locator('.reference-controls').evaluate(el => getComputedStyle(el).opacity), '1')
    await page.screenshot({ path: 'screenshots/effect-active-2.3.png' })
    await page.dispatchEvent('.reference-player', 'pointermove', { clientX: 40, clientY: 400, pointerType: 'mouse' })
    await page.getByRole('button', { name: '歌曲更多选项', exact: true }).dispatchEvent('click')
    const expectedVersion = require('../package.json').version
    await page.getByRole('dialog', { name: '歌词与背景设置', exact: true }).waitFor()
    assert.equal((await page.locator('.popover-version').textContent()).trim(), `MiviPlayer ${expectedVersion}`, 'The packaged renderer has the intended name and version')
    assert.equal(await page.getByRole('list', { name: '词源优先级', exact: true }).locator('li').count(), 5, 'All sortable lyric providers are packaged')
    assert.ok(await page.locator('.popover-music-icon').evaluate(image => image.complete && image.naturalWidth === 256), 'Official Apple Music icon is packaged')
    await page.screenshot({ path: `screenshots/settings-desktop-${expectedVersion}.png` })
    const beforeFullscreen = await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return { top: w.isAlwaysOnTop(), fullscreen: w.isFullScreen() } })
    await page.evaluate(() => window.desktop.control('fullscreen'))
    await page.waitForTimeout(200)
    const fullscreen = await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; return { top: w.isAlwaysOnTop(), fullscreen: w.isFullScreen(), bounds: w.getBounds(), display: screen.getDisplayMatching(w.getBounds()).bounds } })
    assert.equal(fullscreen.fullscreen, true); assert.equal(fullscreen.top, true)
    await page.evaluate(() => window.desktop.control('windowed'))
    await page.waitForTimeout(200)
    const afterFullscreen = await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return { top: w.isAlwaysOnTop(), fullscreen: w.isFullScreen() } })
    assert.equal(afterFullscreen.fullscreen, false); assert.equal(afterFullscreen.top, beforeFullscreen.top)
    console.log(JSON.stringify({ result: 'PASS', version: expectedVersion, sessions: result.sessions.length, background, fullscreen, checks: ['direct lyric view', 'real Windows media source enumeration', 'source selector without demo', 'controlled source play/pause', 'controlled source lyric seeking', 'packaged cover-derived background', 'idle song details', 'movement restores transport', 'settings and correct packaged version', 'native fullscreen on top', 'window level restored on exit'] }, null, 2))
  } finally { await app.close() }
})().catch(error => { console.error(error); process.exit(1) })
