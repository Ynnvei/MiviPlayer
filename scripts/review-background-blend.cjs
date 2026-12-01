// Local, equal-size visual review of the user's new side-by-side recording.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
const base = path.resolve(root, '../_work/player-blend-20261130')
const output = path.join(base, process.argv[2] || 'review')
const names = (process.argv[3] || 'city,see,tempt,ellen,heaven,ocean,mono,masks,portrait,gold').split(',')
const phases = [0, 6, 12, 24]
;(async () => {
  fs.mkdirSync(output, { recursive: true })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1216, height: 888 } })
    const errors = []; page.on('pageerror', error => errors.push(error.message))
    const files = ['0.000.jpg', '6.000.jpg', '12.000.jpg', '18.000.jpg', '24.000.jpg']
    const sources = await page.evaluate(async files => {
      const frames = []
      for (const data of files) {
        const img = new Image(); img.src = data; await img.decode()
        const crop = (x, y, w, h, outW = w, outH = h) => {
          const c = document.createElement('canvas'); c.width = outW; c.height = outH
          c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, outW, outH); return c.toDataURL('image/png')
        }
        frames.push({ cover: crop(1669, 341, 387, 387), left: crop(19, 208, 1214, 885), right: crop(1238, 185, 1268, 921) })
      }
      return frames
    }, files.map(file => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(base, 'reference', file)).toString('base64')))
    fs.writeFileSync(path.join(base, 'city-cover.png'), Buffer.from(sources[0].cover.split(',')[1], 'base64'))
    const extra = {}
    for (const [name, filename] of [['see', 'bandicam 2026-11-30 21-44-21-113.jpg'], ['tempt', 'bandicam 2026-11-30 21-44-57-121.jpg'], ['ellen', 'bandicam 2026-11-30 21-45-16-519.jpg']]) {
      extra[name] = await page.evaluate(async data => {
        const img = new Image(); img.src = data; await img.decode()
        const crop = (x, y, width, height) => { const c = document.createElement('canvas'); c.width = width; c.height = height; c.getContext('2d').drawImage(img, x, y, width, height, 0, 0, width, height); return c.toDataURL() }
        return { cover: crop(1346, 341, 387, 387), left: crop(43, 178, 1170, 925), right: crop(1219, 184, 1287, 923) }
      }, 'data:image/jpeg;base64,' + fs.readFileSync(path.join(process.env.USERPROFILE, 'Desktop', 'this', filename)).toString('base64'))
      fs.writeFileSync(path.join(base, `${name}-cover.png`), Buffer.from(extra[name].cover.split(',')[1], 'base64'))
    }
    await page.route('**/__blend/*/*.js*', route => {
      const url = new URL(route.request().url()), [, version, file] = url.pathname.match(/\/__blend\/(\w+)\/(\w+)\.js/)
      let source = fs.readFileSync(path.join(version === 'before' ? path.join(base, 'before') : path.join(root, 'src'), file + '.ts'), 'utf8')
      source = source.replace('phase = 0', `phase = ${Number(url.searchParams.get('phase') || 0)}`)
      source = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replace(/from ['"]\.\/(artwork\w+)['"]/g, (_, name) => `from '/__blend/${version}/${name}.js'`)
      return route.fulfill({ contentType: 'application/javascript', body: source })
    })
    await page.route('**/__blend-review.html', route => route.fulfill({ contentType: 'text/html', body: '<style>body{margin:0;background:#000;overflow:hidden}.stage{position:fixed;inset:0}.artwork-background{position:absolute;inset:-40px;overflow:hidden}canvas{width:100%;height:100%;filter:blur(10px)}</style><div class="stage"><div class="artwork-background"><canvas></canvas></div></div>' }))
    await page.goto('http://127.0.0.1:5173/__blend-review.html')
    const statistics = []
    for (const name of names) {
      const artwork = name === 'city' ? sources[0].cover : extra[name]?.cover || 'data:image/jpeg;base64,' + fs.readFileSync(path.resolve(root, `../_work/player-effect-20261129/review-3.0.0/${name}-cover.jpg`)).toString('base64')
      const supplied = name === 'city' || !!extra[name]
      const rows = []
      for (let index = 0; index < phases.length; index++) {
        const frames = supplied ? [(extra[name] || sources[index]).left, (extra[name] || sources[index]).right] : [artwork]
        for (const version of ['before', 'after']) {
          const result = await page.evaluate(async ({ artwork, phase, version }) => {
            window.__blendFlow?.dispose()
            const { createArtworkFlow } = await import(`/__blend/${version}/artworkFlow.js?phase=${phase}`)
            const { sampleArtwork } = await import(`/__blend/${version}/artworkPalette.js`)
            const img = new Image(); img.src = artwork; await img.decode()
            const c = document.createElement('canvas'); c.width = c.height = 72
            const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, 72, 72)
            const palette = sampleArtwork(ctx.getImageData(0, 0, 72, 72).data)
            const canvas = document.querySelector('canvas'); window.__blendFlow = createArtworkFlow(canvas, false); window.__blendFlow.palette(palette)
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            const copy = document.createElement('canvas'); copy.width = 160; copy.height = 116
            const copyCtx = copy.getContext('2d'); copyCtx.drawImage(canvas, 0, 0, copy.width, copy.height)
            const pixels = copyCtx.getImageData(0, 0, copy.width, copy.height).data
            const light = [], chroma = []; let coloured = 0, dark = 0
            for (let i = 0; i < pixels.length; i += 4) {
              const [r, g, b] = pixels.slice(i, i + 3), high = Math.max(r, g, b), low = Math.min(r, g, b)
              light.push(r * .2126 + g * .7152 + b * .0722); chroma.push(high ? (high - low) / high : 0)
              if (high - low > 25) coloured++; if (high < 25) dark++
            }
            light.sort((a, b) => a - b); chroma.sort((a, b) => a - b)
            return { colors: palette.colors, weights: palette.weights, light: [light[Math.floor(light.length * .1)], light[Math.floor(light.length * .5)], light[Math.floor(light.length * .9)]], saturation: chroma[Math.floor(chroma.length * .5)], coloured: coloured / light.length, dark: dark / light.length, webgl: !document.querySelector('.artwork-background-fallback') }
          }, { artwork, phase: phases[index], version })
          const shot = await page.screenshot({ path: path.join(output, `${name}-${version}-${phases[index]}.png`) })
          frames.push('data:image/png;base64,' + shot.toString('base64'))
          statistics.push({ name, version, phase: phases[index], ...result })
        }
        rows.push({ frames, phase: phases[index] })
      }
      const sheet = await page.evaluate(async ({ rows, city }) => {
        const w = 420, h = 307, label = 26, c = document.createElement('canvas'); c.width = w * (city ? 4 : 3); c.height = (h + label) * rows.length
        const ctx = c.getContext('2d'); ctx.fillStyle = '#171717'; ctx.fillRect(0, 0, c.width, c.height)
        for (let row = 0; row < rows.length; row++) for (let col = 0; col < rows[row].frames.length; col++) {
          const img = new Image(); img.src = rows[row].frames[col]; await img.decode()
          ctx.drawImage(img, col * w, row * (h + label), w, h); ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif'
          const labels = city ? ['recording: ours', 'recording: reference', '1.0.2 fixed phase', 'updated fixed phase'] : ['cover', '1.0.2 fixed phase', 'updated fixed phase']
          ctx.fillText(`${labels[col]}${city && col < 2 ? '' : ` | phase ${rows[row].phase}`}`, col * w + 8, row * (h + label) + h + 18)
        }
        return c.toDataURL('image/jpeg', .94)
      }, { rows, city: supplied })
      fs.writeFileSync(path.join(output, `${name}-compare.jpg`), Buffer.from(sheet.split(',')[1], 'base64'))
    }
    fs.writeFileSync(path.join(output, 'statistics.json'), JSON.stringify({ errors, statistics }, null, 2))
    console.log(JSON.stringify({ output, errors, covers: names.length }))
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exit(1) })
