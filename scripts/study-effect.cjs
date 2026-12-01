// Extract local reference frames without uploading the user's video.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
;(async () => {
  const source = process.argv[2]
  const output = path.resolve(process.argv[3] || '../_work/player-effect-20261129')
  fs.mkdirSync(output, { recursive: true })
  const times = (process.argv[4] || Array.from({ length: 24 }, (_, i) => i * 5).join(',')).split(',').map(Number)
  const crop = process.argv[5] ? process.argv[5].split(',').map(Number) : null
  const browser = await chromium.launch({ headless: true, args: ['--allow-file-access-from-files'] })
  try {
    const page = await browser.newPage()
    await page.goto(pathToFileURL(path.resolve(source)).href)
    await page.locator('video').evaluate(v => new Promise(resolve => {
      v.pause()
      if (v.readyState >= 2) resolve()
      else v.addEventListener('loadeddata', resolve, { once: true })
    }))
    const frames = []
    for (const time of times) {
      const frame = await page.locator('video').evaluate(async (v, { time, crop }) => {
        if (Math.abs(v.currentTime - time) > .005) await new Promise(resolve => { v.addEventListener('seeked', resolve, { once: true }); v.currentTime = time })
        const canvas = document.createElement('canvas'); canvas.width = crop ? crop[2] : v.videoWidth; canvas.height = crop ? crop[3] : v.videoHeight
        if (crop) canvas.getContext('2d').drawImage(v, ...crop, 0, 0, canvas.width, canvas.height)
        else canvas.getContext('2d').drawImage(v, 0, 0)
        return canvas.toDataURL('image/jpeg', .9)
      }, { time, crop })
      frames.push({ time, frame })
      fs.writeFileSync(path.join(output, `${time.toFixed(3)}.jpg`), Buffer.from(frame.split(',')[1], 'base64'))
    }
    for (let offset = 0; offset < frames.length; offset += 12) {
      const sheet = await page.evaluate(async frames => {
        const width = 672, height = Math.round(672 * frames[0].ratio), label = 26
        const c = document.createElement('canvas'); c.width = width * 3; c.height = (height + label) * Math.ceil(frames.length / 3)
        const ctx = c.getContext('2d'); ctx.fillStyle = '#171717'; ctx.fillRect(0, 0, c.width, c.height)
        for (let i = 0; i < frames.length; i++) {
          const img = new Image(); img.src = frames[i].frame; await img.decode()
          const x = i % 3 * width, y = Math.floor(i / 3) * (height + label)
          ctx.drawImage(img, x, y, width, height); ctx.fillStyle = '#fff'; ctx.font = '16px monospace'; ctx.fillText(`${frames[i].time.toFixed(3)} s`, x + 10, y + height + 19)
        }
        return c.toDataURL('image/jpeg', .9)
      }, frames.slice(offset, offset + 12).map(f => ({ ...f, ratio: crop ? crop[3] / crop[2] : 1890 / 3360 })))
      fs.writeFileSync(path.join(output, `sheet-${offset / 12 + 1}.jpg`), Buffer.from(sheet.split(',')[1], 'base64'))
    }
    console.log(JSON.stringify({ output, times }))
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exit(1) })
