// Real native playback verification. The imported lyric is a control fixture;
// the test neither signs into Apple nor claims to validate official lyric fetch.
const { _electron: electron } = require('playwright')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
;(async () => {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'sequoia-native-click-'))
  const app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: ['--user-data-dir=' + userData, '--mute-audio', '--disable-features=CalculateNativeWinOcclusion'], env: { ...process.env, SEQUOIA_SMOKE_TEST: '1' } })
  try {
    const page = await app.firstWindow(); await page.waitForSelector('.reference-player')
    await page.addStyleTag({ content: '.reference-lyric-content,.reference-controls,.reference-track-info{animation:none!important;transition:none!important}.reference-line{transform:none!important;transition:none!important}' })
    const sessions = await page.evaluate(() => window.desktop.mediaSession('snapshot'))
    const apple = sessions.sessions.find(source => /apple.*music/i.test(source.id) && source.status === 'Playing') || sessions.sessions.find(source => source.id === sessions.current && source.status === 'Playing') || sessions.sessions.find(source => source.status === 'Playing') || sessions.sessions[0]
    assert.ok(apple, 'A real native music session is available')
    const sourceLabel = /apple.*music/i.test(apple.id) ? 'Apple Music' : /spotify/i.test(apple.id) ? 'Spotify' : apple.id
    await page.locator('.reference-source-zone').hover()
    await page.getByRole('button', { name: '选择系统播放源', exact: true }).click()
    await page.locator('.source-picker').getByRole('button', { name: new RegExp(sourceLabel) }).click()
    const before = await page.evaluate(async id => (await window.desktop.mediaSession('snapshot')).sessions.find(source => source.id === id), apple.id)
    const started = Date.now()
    const direction = before.position > before.duration - 18 ? -1 : 1
    const target = Math.max(2, Math.round((before.position + direction * 7) * 10) / 10)
    const stamp = `${Math.floor(target / 60).toString().padStart(2, '0')}:${(target % 60).toFixed(2).padStart(5, '0')}`
    await page.locator('input[type=file][accept^=".lrc"]').setInputFiles({ name: 'native-control-check.lrc', mimeType: 'text/plain', buffer: Buffer.from(`[00:00.00]原生控制验证\n[${stamp}]点击跳转验证目标`) })
    if (before.status === 'Playing') await page.getByRole('button', { name: '点击跳转验证目标', exact: true }).click({ force: true })
    else {
      // Preserve a user-paused session: the normal lyric button also resumes
      // audio, so verify the packaged native command directly in this case.
      const result = await page.evaluate(({ source, title, value }) => window.desktop.mediaSession('control', { source, title, operation: 'seek', value }), { source: before.id, title: before.title, value: target })
      assert.equal(result.ok, true, 'The paused native seek was actually confirmed')
    }
    let observed
    for (let attempt = 0; attempt < 7; attempt++) {
      observed = await page.evaluate(async id => { const result = await window.desktop.mediaSession('snapshot'); if (!result.sessions) throw new Error('Native session unavailable: ' + result.error); return result.sessions.find(source => source.id === id) }, apple.id)
      assert.ok(observed, 'The selected source is still open during verification')
      assert.equal(observed.title, before.title, 'The user did not change songs during verification')
      if (Math.abs(observed.position - target) < 2.5 && (observed.position - before.position) * direction > 4) break
      await page.waitForTimeout(180)
    }
    assert.ok(Math.abs(observed.position - target) < 2.5 && (observed.position - before.position) * direction > 4, `Native playback actually moved from ${before.position} toward ${target}; observed ${observed.position}`)
    assert.equal(await page.getByRole('status').filter({ hasText: '没有完成跳转' }).count(), 0)
    const restore = before.position + (before.status === 'Playing' ? (Date.now() - started) / 1000 : 0)
    if (before.status === 'Paused' && observed.status === 'Playing') await page.evaluate(source => window.desktop.mediaSession('control', { source, operation: 'pause' }), before.id)
    const restored = await page.evaluate(({ source, title, value }) => window.desktop.mediaSession('control', { source, title, operation: 'seek', value }), { source: before.id, title: before.title, value: restore })
    const report = { result: 'PASS', source: sourceLabel, title: before.title, before: before.position, target, observed: observed.position, restored: !!restored.ok, checks: [before.status === 'Playing' ? 'packaged lyric button' : 'packaged native seek while user-paused', 'real native progress verified', 'original position/state requested after verification'] }
    await fs.writeFile(path.resolve('../_work/player-effect-20261129/native-click-2.3.2.json'), JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report, null, 2))
  } finally { await app.close() }
})().catch(error => { console.error(error); process.exit(1) })
