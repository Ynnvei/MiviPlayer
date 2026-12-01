// Inspect geometry at fixed phases, independent of how long screenshots take.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
;(async () => {
  const base = path.resolve('../_work/player-effect-20261129')
  const output = path.join(base, 's-structure', process.argv[2] || 'draft'); fs.mkdirSync(output, { recursive: true })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    const errors = []; page.on('pageerror', error => errors.push(error.message))
    const source = await (await page.request.get('http://127.0.0.1:5173/src/artworkFlow.ts')).text()
    await page.route('**/__flow/*.js', route => {
      const phase = Number(path.basename(new URL(route.request().url()).pathname, '.js'))
      const body = source.replace('phase = 0', `phase = ${phase}`)
      if (phase && body === source) throw new Error('Preview phase was not set')
      return route.fulfill({ contentType: 'application/javascript', body })
    })
    await page.route('**/__flow-review.html', route => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><div style="width:1280px;height:720px"><canvas></canvas></div></body>' }))
    await page.goto('http://127.0.0.1:5173/__flow-review.html')
    const phases = [0, 6, 12, 18, 24, 30]
    const rows = []
    for (const name of ['heaven','ocean','mono','adore','masks']) {
      const artwork = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(base,'review-2.6.0',`${name}-cover.jpg`)).toString('base64')
      const frames = []
      for (const phase of phases) {
        const frame = await page.evaluate(async ({ artwork, phase }) => {
          window.__flow?.dispose()
          const { createArtworkFlow } = await import(`/__flow/${phase}.js`)
          const { sampleArtwork } = await import('/src/artworkPalette.ts')
          const img = new Image(); img.src=artwork; await img.decode()
          const sample = document.createElement('canvas'); sample.width=sample.height=72
          const ctx = sample.getContext('2d'); ctx.drawImage(img,0,0,72,72)
          window.__flow = createArtworkFlow(document.querySelector('canvas'),false)
          window.__flow.palette(sampleArtwork(ctx.getImageData(0,0,72,72).data))
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
          return document.querySelector('canvas').toDataURL('image/png')
        }, { artwork, phase })
        fs.writeFileSync(path.join(output,`${name}-${phase}.png`),Buffer.from(frame.split(',')[1],'base64')); frames.push(frame)
      }
      rows.push({ name, frames })
    }
    const sheet = await page.evaluate(async ({ rows, phases })=>{
      const w=384,h=216,label=25,c=document.createElement('canvas');c.width=w*3;c.height=(h+label)*rows.length*2
      const ctx=c.getContext('2d');ctx.fillStyle='#191919';ctx.fillRect(0,0,c.width,c.height)
      for(let row=0;row<rows.length;row++)for(let col=0;col<6;col++){
        const i=new Image();i.src=rows[row].frames[col];await i.decode();const x=(col%3)*w,y=(row*2+Math.floor(col/3))*(h+label)
        ctx.drawImage(i,x,y,w,h);ctx.fillStyle='#fff';ctx.font='14px monospace';ctx.fillText(`${rows[row].name} | ${phases[col]} s`,x+8,y+h+18)
      }return c.toDataURL('image/jpeg',.92)
    },{rows,phases})
    fs.writeFileSync(path.join(output,'timeline.jpg'),Buffer.from(sheet.split(',')[1],'base64'))
    console.log(JSON.stringify({ output, errors }))
  } finally { await browser.close() }
})().catch(error=>{console.error(error);process.exit(1)})
