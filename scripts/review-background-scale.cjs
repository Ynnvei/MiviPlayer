// Compare the same cover/phase at different fields of view; no live media control.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
const work = path.resolve(root, '../_work/player-scale-20261130')
const reference = path.resolve(root, '../_work/player-effect-20261129')
const output = path.join(work, process.argv[2] || 'draft')
const final = process.argv.includes('--final')
const scales = final ? [1, 0] : [1, 1.15, 1.25, 1.35]
const samples = [['heaven', 25], ['ocean', 44], ['mono', 72], ['gold', 90], ['masks', 111]]
;(async () => {
  fs.mkdirSync(output, { recursive: true })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
    const errors = []; page.on('pageerror', error => errors.push(error.message))
    await page.route('**/__scale/*/*.js*', route => {
      const url = new URL(route.request().url())
      const [, factor, file] = url.pathname.match(/\/__scale\/([\d.]+)\/(\w+)\.js/)
      let source = fs.readFileSync(path.join(Number(factor) === 0 ? path.join(root, 'src') : path.join(work, 'before'), `${file}.ts`), 'utf8')
      if (file === 'artworkFlow') {
        source = source.replace('phase = 0', `phase = ${Number(url.searchParams.get('phase') || 0)}`)
        if (Number(factor) !== 0) source = source.replace('vec2(aspect, 1.) * 2.;', `vec2(aspect, 1.) * 2. * ${Number(factor).toFixed(2)};`)
      }
      if (file === 'artworkField' && Number(factor) !== 0) source = source.replace('const px = (x - .5) * aspect * 2, py = (y - .5) * 2', `const px = (x - .5) * aspect * 2 * ${factor}, py = (y - .5) * 2 * ${factor}`)
      source = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replace(/from ['"]\.\/(artwork\w+)['"]/g, (_, name) => `from '/__scale/${factor}/${name}.js'`)
      return route.fulfill({ contentType: 'application/javascript', body: source })
    })
    await page.route('**/__scale-review.html', route => route.fulfill({ contentType: 'text/html', body: '<style>body{margin:0;background:#000;overflow:hidden}.stage{position:fixed;inset:0}.artwork-background{position:absolute;inset:-40px;overflow:hidden}canvas{width:100%;height:100%;filter:blur(8px);transform:scale(1.03)}</style><div class="stage"><div class="artwork-background"><canvas></canvas></div></div>' }))
    await page.goto('http://127.0.0.1:5173/__scale-review.html')
    const rows = []
    for (const [name, time] of samples) {
      const artwork = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(reference, 'review-3.0.0', `${name}-cover.jpg`)).toString('base64')
      const frameFile = path.join(reference, 'all-songs', `${time.toFixed(3)}.jpg`)
      const original = 'data:image/jpeg;base64,' + fs.readFileSync(fs.existsSync(frameFile) ? frameFile : path.join(reference, `${time.toFixed(3)}.jpg`)).toString('base64')
      for (const phase of [6, 12, 24]) {
        const frames = [original]
        for (const factor of scales) {
          await page.evaluate(async ({ artwork, phase, factor }) => {
            window.__scaleFlow?.dispose()
            document.querySelector('canvas').style.transform = factor === 0 ? 'none' : 'scale(1.03)'
            const { createArtworkFlow } = await import(`/__scale/${factor}/artworkFlow.js?phase=${phase}`)
            const { sampleArtwork } = await import(`/__scale/${factor}/artworkPalette.js`)
            const img = new Image(); img.src = artwork; await img.decode()
            const sample = document.createElement('canvas'); sample.width = sample.height = 72
            const ctx = sample.getContext('2d'); ctx.drawImage(img, 0, 0, 72, 72)
            window.__scaleFlow = createArtworkFlow(document.querySelector('canvas'), false)
            window.__scaleFlow.palette(sampleArtwork(ctx.getImageData(0, 0, 72, 72).data))
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          }, { artwork, phase, factor })
          const frame = await page.screenshot({ path: path.join(output, `${name}-${phase}-${factor}.png`) })
          frames.push('data:image/png;base64,' + frame.toString('base64'))
        }
        rows.push({ name, phase, frames })
      }
    }
    for (let index = 0; index < samples.length; index++) {
      const sheet = await page.evaluate(async ({ rows, scales, final }) => {
        const columns = scales.length + 1
        const w = 400, h = 225, label = 26, canvas = document.createElement('canvas'); canvas.width = w * columns; canvas.height = (h + label) * rows.length
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#181818'; ctx.fillRect(0, 0, canvas.width, canvas.height)
        for (let row = 0; row < rows.length; row++) for (let col = 0; col < columns; col++) {
          const img = new Image(); img.src = rows[row].frames[col]; await img.decode()
          ctx.drawImage(img, col * w, row * (h + label), w, h); ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif'
          ctx.fillText(col === 0 ? `${rows[row].name} | original video` : `phase ${rows[row].phase} | ${final ? col === 1 ? '1.0.0' : 'updated' : `view ${scales[col - 1]}x`}`, col * w + 8, row * (h + label) + h + 18)
        }
        return canvas.toDataURL('image/jpeg', .94)
      }, { rows: rows.slice(index * 3, index * 3 + 3), scales, final })
      fs.writeFileSync(path.join(output, `${samples[index][0]}-scales.jpg`), Buffer.from(sheet.split(',')[1], 'base64'))
    }
    fs.writeFileSync(path.join(output, 'review.json'), JSON.stringify({ scales, samples, phases: [6, 12, 24], errors }, null, 2))
    console.log(JSON.stringify({ output, errors }))
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exit(1) })
