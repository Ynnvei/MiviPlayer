// Fixed-phase comparisons, including sparse accents on nearly black covers.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
const work = path.resolve(root, '../_work/player-color-20261130')
const output = path.join(work, process.argv[2] || 'review')
const names = (process.argv[3] || 'heaven,portrait,pink,ocean,couple,ringo,mono,masks').split(',')
const phases = [0, 6, 12, 24]
;(async () => {
  fs.mkdirSync(output, { recursive: true })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
    const errors = []; page.on('pageerror', error => errors.push(error.message))
    await page.route('**/__color/*/*.js*', route => {
      const url = new URL(route.request().url())
      const [, version, file] = url.pathname.match(/\/__color\/(\w+)\/(\w+)\.js/)
      const folder = version === 'before' ? path.join(work, 'before') : path.join(root, 'src')
      let source = fs.readFileSync(path.join(folder, file + '.ts'), 'utf8')
      source = source.replace('phase = 0', `phase = ${Number(url.searchParams.get('phase') || 0)}`)
      source = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
        .replace(/from ['"]\.\/(artwork\w+)['"]/g, (_, name) => `from '/__color/${version}/${name}.js'`)
      return route.fulfill({ contentType: 'application/javascript', body: source })
    })
    await page.route('**/__color-review.html', route => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><div style="width:960px;height:540px"><canvas></canvas></div></body>' }))
    await page.goto('http://127.0.0.1:5173/__color-review.html')
    const rows = [], statistics = []
    for (const name of [...names, 'sparse']) {
      const artwork = name === 'sparse' ? null : 'data:image/jpeg;base64,' + fs.readFileSync(path.resolve(root, `../_work/player-effect-20261129/review-3.0.0/${name}-cover.jpg`)).toString('base64')
      const frames = []
      for (const version of ['before', 'after']) for (const phase of phases) {
        const result = await page.evaluate(async ({ version, phase, artwork }) => {
          window.__colorFlow?.dispose()
          const { createArtworkFlow } = await import(`/__color/${version}/artworkFlow.js?phase=${phase}`)
          const { sampleArtwork } = await import(`/__color/${version}/artworkPalette.js`)
          const cover = document.createElement('canvas'); cover.width = cover.height = 72
          const ctx = cover.getContext('2d')
          if (artwork) { const img = new Image(); img.src = artwork; await img.decode(); ctx.drawImage(img, 0, 0, 72, 72) }
          else {
            ctx.fillStyle = '#070709'; ctx.fillRect(0, 0, 72, 72)
            ctx.fillStyle = '#bb263b'; ctx.fillRect(15, 18, 8, 8)
            ctx.fillStyle = '#29a761'; ctx.fillRect(50, 44, 8, 8)
          }
          const palette = sampleArtwork(ctx.getImageData(0, 0, 72, 72).data)
          const canvas = document.querySelector('canvas')
          window.__colorFlow = createArtworkFlow(canvas, false); window.__colorFlow.palette(palette)
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          const sample = document.createElement('canvas'); sample.width = 160; sample.height = 90
          const sampleCtx = sample.getContext('2d'); sampleCtx.drawImage(canvas, 0, 0, 160, 90)
          const pixels = sampleCtx.getImageData(0, 0, 160, 90).data
          let red = 0, green = 0, chromatic = 0, dark = 0
          for (let i = 0; i < pixels.length; i += 4) {
            const [r, g, b] = pixels.slice(i, i + 3)
            if (r - Math.max(g, b) > 30) red++
            if (g - Math.max(r, b) > 30) green++
            if (Math.max(r, g, b) - Math.min(r, g, b) > 30) chromatic++
            if (Math.max(r, g, b) < 20) dark++
          }
          const n = pixels.length / 4
          return { frame: canvas.toDataURL(), cover: cover.toDataURL(), colors: palette.colors, weights: palette.weights, red: red / n, green: green / n, chromatic: chromatic / n, dark: dark / n, webgl: !document.querySelector('.artwork-background-fallback') }
        }, { version, phase, artwork })
        fs.writeFileSync(path.join(output, `${name}-${version}-${phase}.png`), Buffer.from(result.frame.split(',')[1], 'base64'))
        frames.push(result.frame)
        rows.push({ name, version, phase, frame: result.frame, cover: result.cover })
        delete result.frame; delete result.cover; statistics.push({ name, version, phase, ...result })
      }
      const sheet = await page.evaluate(async ({ name, frames, phases }) => {
        const w = 384, h = 216, label = 24, c = document.createElement('canvas'); c.width = w * 4; c.height = (h + label) * 2
        const ctx = c.getContext('2d'); ctx.fillStyle = '#151515'; ctx.fillRect(0, 0, c.width, c.height)
        for (let i = 0; i < frames.length; i++) {
          const img = new Image(); img.src = frames[i]; await img.decode()
          const x = i % 4 * w, y = Math.floor(i / 4) * (h + label)
          ctx.drawImage(img, x, y, w, h); ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif'; ctx.fillText(`${name} | ${i < 4 ? '3.0.0' : 'after'} | phase ${phases[i % 4]}`, x + 8, y + h + 17)
        }
        return c.toDataURL('image/jpeg', .94)
      }, { name, frames, phases })
      fs.writeFileSync(path.join(output, `${name}-compare.jpg`), Buffer.from(sheet.split(',')[1], 'base64'))
    }
    fs.writeFileSync(path.join(output, 'statistics.json'), JSON.stringify({ errors, statistics }, null, 2))
    console.log(JSON.stringify({ output, errors, statistics: statistics.map(({ colors, weights, ...value }) => value) }))
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exit(1) })
