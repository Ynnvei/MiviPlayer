const { _electron: electron } = require('playwright')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
;(async () => {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'sequoia-assets-check-'))
  const app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: ['--user-data-dir=' + userData], env: { ...process.env, SEQUOIA_SMOKE_TEST: '1' } })
  try {
    const page = await app.firstWindow()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.waitForSelector('.reference-player')
    const sessions = await page.evaluate(() => window.desktop.mediaSession('snapshot'))
    const live = sessions.sessions.find(song => song.title && song.artist)
    let rendering
    if (live) {
      await page.waitForFunction(() => /^(blob:|data:)/.test(document.querySelector('.reference-artwork img')?.src || '') && document.querySelector('.reference-artwork img').naturalWidth >= 800, undefined, { timeout: 20000 })
      await page.waitForSelector('.lyric-line', { timeout: 10000 }).catch(() => {})
      rendering = await page.evaluate(() => ({ title: document.querySelector('.reference-track-info h1').textContent, coverPixels: document.querySelector('.reference-artwork img').naturalWidth, lyricLines: document.querySelectorAll('.lyric-line').length, credit: document.querySelector('.reference-credit')?.textContent }))
      assert.ok(rendering.coverPixels >= 800)
      await page.mouse.move(1100, 800)
      await page.screenshot({ path: 'screenshots/live-source-2.2.png' })
    }
    const checks = []
    for (const query of [{ title: 'Rock Music', artist: 'Charli xcx — Music, Fashion, Film', album: '', duration: 115 }, { title: '晴天', artist: '周杰伦', album: '叶惠美', duration: 269 }, { title: '夜に駆ける', artist: 'YOASOBI', album: 'THE BOOK', duration: 261 }]) {
      const result = await page.evaluate(async query => {
        const requestId = 'live-' + query.title
        const [cover, lyrics] = await Promise.all(['cover', 'lyrics'].map(kind => window.desktop.mediaAssets(kind, { requestId, query })))
        await window.desktop.mediaAssets('cancel', { requestId })
        return { title: query.title, cover: !!cover.artwork, coverProvider: cover.provider, lyrics: !!lyrics.text, lyricProvider: lyrics.provider, format: lyrics.format, characters: lyrics.text?.length }
      }, query)
      assert.equal(result.cover, true, query.title + ' cover'); assert.equal(result.lyrics, true, query.title + ' lyrics')
      checks.push(result)
    }
    assert.equal(checks[2].format, 'ttml', 'Real AMLL community lyrics are reachable')
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ result: 'PASS', rendering, providers: checks }, null, 2))
  } finally { await app.close() }
})().catch(error => { console.error(error); process.exit(1) })
