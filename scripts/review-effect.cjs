// Controlled comparisons from effect.mp4; these are visual fixtures, not provider evidence.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const { version } = require('../package.json')
const samples = [
  ['heaven', 20, 404], ['upside', 39, 404], ['ocean', 44, 404], ['forest', 48, 404],
  ['portrait', 51, 404], ['pink', 55, 404], ['couple', 61, 1140], ['sky', 65, 404],
  ['mono', 72, 404], ['ringo', 86, 404], ['gold', 90, 404], ['adore', 95, 404], ['masks', 111, 404],
]
;(async () => {
  const folder = path.resolve('../_work/player-effect-20261129')
  const output = path.join(folder, `review-${version}`); fs.mkdirSync(output, { recursive: true })
  const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] })
  try {
    const imagePage = await browser.newPage()
    const fixtures = []
    for (const [name, time, left] of samples) {
      const filename = path.join(folder, 'all-songs', `${time.toFixed(3)}.jpg`)
      const reference = 'data:image/jpeg;base64,' + fs.readFileSync(fs.existsSync(filename) ? filename : path.join(folder, `${time.toFixed(3)}.jpg`)).toString('base64')
      const artwork = await imagePage.evaluate(async ({ reference, left }) => {
        const image = new Image(); image.src = reference; await image.decode()
        const c = document.createElement('canvas'); c.width = c.height = 720
        c.getContext('2d').drawImage(image, left + 3, 426, 1034, 1034, 0, 0, 720, 720)
        return c.toDataURL('image/jpeg', .95)
      }, { reference, left })
      fs.writeFileSync(path.join(output, `${name}-cover.jpg`), Buffer.from(artwork.split(',')[1], 'base64'))
      fixtures.push({ name, reference, artwork })
    }
    // User-supplied follow-up covers are local visual fixtures, never app assets.
    if (process.argv[2]?.split(',').some(name => ['city', 'see', 'tempt', 'ellen'].includes(name))) {
      const followup = path.resolve('../_work/player-blend-20261130')
      for (const name of ['city', 'see', 'tempt', 'ellen']) {
        const artwork = 'data:image/png;base64,' + fs.readFileSync(path.join(followup, `${name}-cover.png`)).toString('base64')
        fixtures.push({ name, artwork, reference: artwork })
      }
    }
    const record = process.env.SEQUOIA_RECORD_REFERENCE === '1'
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, ...(record ? { recordVideo: { dir: output, size: { width: 1600, height: 900 } } } : {}) })
    const page = await context.newPage()
    const video = page.video()
    const errors = []; page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(({ artwork }) => {
      localStorage.setItem('sequoia.preferences', JSON.stringify({ fluid: true, motion: true, fontSize: 36 }))
      const state = { title: 'heaven', artwork, position: 15, playing: true, received: performance.now(), calls: [] }; window.__effectFixture = state
      window.desktop = { isDesktop: true, control: async () => {}, external: () => {},
        mediaSession: async (action, payload) => {
          if (action === 'control') { state.calls.push(payload); if (payload.operation === 'seek') state.position = payload.value; return { ok: true } }
          return { current: 'AppleMusic', sessions: [{ id: 'AppleMusic', title: state.title, artist: 'Reference artist', album: 'Reference album', position: state.position + (performance.now() - state.received) / 1000, duration: 310, status: state.playing ? 'Playing' : 'Paused', canSeek: true, artwork: state.artwork, artworkWidth: 1200, artworkHeight: 1200 }] }
        },
        mediaAssets: async kind => kind === 'lyrics' ? { text: '[00:05]三更半暝 又擱睏袂去\n[00:12]最近的日子毋是很歡喜\n[00:20]想打電話俾你\n[00:28]撒嬌幾句\n[00:35]目睭紅紅 嘛想要講話\n[00:42]你的姿態 你的青睞', format: 'lrc', provider: '视频效果对照' } : {},
      }
    }, { artwork: fixtures[0].artwork })
    await page.goto('http://127.0.0.1:5173')
    await page.waitForSelector('.reference-line.active')
    const panels = [], statistics = []
    for (const fixture of fixtures.filter(item => !process.argv[2] || process.argv[2].split(',').includes(item.name))) {
      await page.evaluate(({ name, artwork }) => { window.__effectFixture.title = name; window.__effectFixture.artwork = artwork; window.__effectFixture.received = performance.now() }, fixture)
      await page.waitForFunction(name => document.querySelector('.reference-track-info h1')?.textContent === name, fixture.name)
      if (record) await page.mouse.move(800 + fixtures.indexOf(fixture) % 2 * 100, 700)
      await page.waitForTimeout(record ? 4200 : 1400)
      const screenshot = await page.screenshot({ path: path.join(output, `${fixture.name}-player.png`) })
      const stats = await page.evaluate(() => {
        const c = document.querySelector('.artwork-background canvas')
        const copy = document.createElement('canvas'); copy.width = 160; copy.height = 90
        const ctx = copy.getContext('2d'); ctx.drawImage(c, 0, 0, 160, 90)
        const pixels = ctx.getImageData(0, 0, 160, 90).data
        let r = 0, g = 0, b = 0, dark = 0, light = 0
        for (let i = 0; i < pixels.length; i += 4) { r += pixels[i]; g += pixels[i + 1]; b += pixels[i + 2]; const l = pixels[i] * .2126 + pixels[i + 1] * .7152 + pixels[i + 2] * .0722; if (l < 25) dark++; if (l > 120) light++ }
        const n = pixels.length / 4
        return { rgb: [r / n, g / n, b / n], dark: dark / n, light: light / n, renderer: c.style.display === 'none' ? 'fallback' : 'webgl', background: c.toDataURL('image/png') }
      })
      panels.push({ name: fixture.name, reference: fixture.reference, player: 'data:image/png;base64,' + screenshot.toString('base64'), background: stats.background })
      delete stats.background; statistics.push({ name: fixture.name, ...stats })
    }
    // Match the user's comparison: our player on the left, original on the right.
    for (let offset = 0; offset < panels.length; offset += 5) {
      const sheet = await imagePage.evaluate(async panels => {
        const width = 560, height = 315, label = 28, c = document.createElement('canvas'); c.width = width * 3; c.height = panels.length * (height + label)
        const ctx = c.getContext('2d'); ctx.fillStyle = '#171717'; ctx.fillRect(0, 0, c.width, c.height)
        for (let row = 0; row < panels.length; row++) for (let col = 0; col < 3; col++) {
          const img = new Image(); img.src = [panels[row].player, panels[row].reference, panels[row].background][col]; await img.decode()
          ctx.drawImage(img, col * width, row * (height + label), width, height)
          ctx.fillStyle = '#fff'; ctx.font = '15px monospace'; ctx.fillText(`${panels[row].name} | ${['player', 'original video', 'background'][col]}`, col * width + 10, row * (height + label) + height + 20)
        }
        return c.toDataURL('image/jpeg', .92)
      }, panels.slice(offset, offset + 5))
      fs.writeFileSync(path.join(output, `compare-${offset / 5 + 1}.jpg`), Buffer.from(sheet.split(',')[1], 'base64'))
    }
    fs.writeFileSync(path.join(output, 'statistics.json'), JSON.stringify({ errors, statistics }, null, 2))
    await context.close()
    if (video) await video.saveAs(`screenshots/effect-preview-${version}.webm`)
    console.log(JSON.stringify({ output, errors, statistics }))
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exit(1) })
