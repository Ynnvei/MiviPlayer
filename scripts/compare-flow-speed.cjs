// Local, controlled motion measurements. The user's reference stays on disk.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const clips = [
  ['heaven', 18, 23], ['upside', 39, 40], ['ocean', 43, 45], ['forest', 47, 49],
  ['portrait', 50.5, 51.25], ['pink', 54, 57], ['couple', 60, 62], ['sky', 64, 65],
  ['mono', 70, 76], ['ringo', 84, 86], ['gold', 89, 90], ['adore', 94, 96], ['masks', 103, 109],
]
;(async () => {
  const folder = path.resolve('../_work/player-effect-20261129')
  const output = path.join(folder, 'motion-calibration'); fs.mkdirSync(output, { recursive: true })
  const browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
    const source = await (await page.request.get('http://127.0.0.1:5173/src/artworkFlow.ts')).text()
    await page.route('**/__calibrate/*.js', route => {
      const speed = Number(path.basename(new URL(route.request().url()).pathname, '.js'))
      return route.fulfill({ contentType: 'application/javascript', body: source.replace(/dt \* (?:1\.65|FLOW_SPEED)/g, `dt * ${speed}`) })
    })
    await page.route('**/__calibration.html', route => route.fulfill({ contentType: 'text/html', body: '<input type="file"><video muted></video><div id="field" style="width:640px;height:360px"><canvas></canvas></div>' }))
    await page.goto('http://127.0.0.1:5173/__calibration.html')
    await page.locator('input').setInputFiles(process.argv[2] || path.join(process.env.USERPROFILE, 'Desktop/effect.mp4'))
    await page.evaluate(async () => {
      const v = document.querySelector('video'); v.src = URL.createObjectURL(document.querySelector('input').files[0]); await new Promise(resolve => v.addEventListener('loadeddata', resolve, { once: true })); v.pause()
      const c = document.createElement('canvas'); c.width = 320; c.height = 180
      const ctx = c.getContext('2d', { willReadFrequently: true })
      window.__motionSample = source => { ctx.drawImage(source, 0, 0, 320, 180); return ctx.getImageData(0, 0, 320, 180).data }
      // Temporal colour change divided by local spatial gradient estimates the
      // boundary's normal speed. Exclude artwork, lyrics, controls and corners.
      window.__motionRate = (a, b, dt) => {
        let change = 0, gradient = 0, count = 0
        for (let y = 5; y < 176; y++) for (let x = 4; x < 315; x++) {
          if (!(y < 32 || y > 160 || x < 30 || (x > 140 && x < 158))) continue
          const i = (y * 320 + x) * 4; let temporal = 0, spatial = 0
          for (let c = 0; c < 3; c++) {
            temporal += (b[i+c]-a[i+c])**2
            const dx = (a[i+4+c]-a[i-4+c]+b[i+4+c]-b[i-4+c])/4
            const dy = (a[i+1280+c]-a[i-1280+c]+b[i+1280+c]-b[i-1280+c])/4
            spatial += dx*dx+dy*dy
          }
          if (spatial < .5 || spatial > 500) continue
          change += Math.sqrt(temporal); gradient += Math.sqrt(spatial); count++
        }
        return { pixelsPerSecond: change / Math.max(1, gradient) / dt, count }
      }
    })
    await page.clock.install()
    const report = []
    for (const [name, start, end] of clips) {
      const reference = await page.evaluate(async ({ start, end }) => {
        const v = document.querySelector('video'); let previous, rates = []; const frames = []
        for (let time = start; time <= end + .001; time += .25) {
          await new Promise(resolve => { v.addEventListener('seeked', resolve, { once: true }); v.currentTime = time })
          const pixels = window.__motionSample(v)
          if (previous) rates.push(window.__motionRate(previous, pixels, .25).pixelsPerSecond)
          if (time === start || time >= end-.001) {
            const c = document.createElement('canvas'); c.width = 640; c.height = 360; c.getContext('2d').drawImage(v,0,0,640,360); frames.push(c.toDataURL('image/jpeg',.9))
          }
          previous = pixels
        }
        return { rates, frames }
      }, { start, end })
      console.log(`${name}: reference frames ready`)
      const coverPath = path.join(folder, 'review-2.6.0', `${name}-cover.jpg`)
      const cover = 'data:image/jpeg;base64,' + fs.readFileSync(coverPath).toString('base64')
      const rates = {}
      for (const speed of [1.65, 1, .8, .65]) {
        await page.evaluate(async ({ cover, speed }) => {
          window.__engine?.dispose()
          const { createArtworkFlow } = await import(`/__calibrate/${speed}.js`)
          const { sampleArtwork } = await import('/src/artworkPalette.ts')
          const img = new Image(); img.src = cover; await img.decode()
          const c = document.createElement('canvas'); c.width=c.height=72; const ctx=c.getContext('2d');ctx.drawImage(img,0,0,72,72)
          window.__engine = createArtworkFlow(document.querySelector('#field canvas'),true)
          window.__engine.palette(sampleArtwork(ctx.getImageData(0,0,72,72).data))
        }, { cover, speed })
        // Use controlled animation time; do not tie the speed to wall-clock load.
        await page.clock.runFor(1600)
        const values=[]; await page.evaluate(()=>{window.__previousPixels=window.__motionSample(document.querySelector('#field canvas'))})
        for(let i=0;i<24;i++) {
          await page.clock.runFor(250)
          values.push(await page.evaluate(()=>{const pixels=window.__motionSample(document.querySelector('#field canvas'));const rate=window.__motionRate(window.__previousPixels,pixels,.25).pixelsPerSecond;window.__previousPixels=pixels;return rate}))
        }
        rates[speed]=values
      }
      const median = values => [...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]
      const row = { name, reference: median(reference.rates), candidates: Object.fromEntries(Object.entries(rates).map(([k,v])=>[k,median(v)])) }
      report.push(row); console.log(JSON.stringify(row))
      for(let i=0;i<reference.frames.length;i++) fs.writeFileSync(path.join(output,`${name}-reference-${i}.jpg`),Buffer.from(reference.frames[i].split(',')[1],'base64'))
      fs.writeFileSync(path.join(output,'rates.json'),JSON.stringify(report,null,2))
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exit(1) })
