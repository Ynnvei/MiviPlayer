// Render the original vector artwork into a small looping video for the built-in demo.
const { chromium } = require('playwright')
const fs = require('node:fs')
;(async () => {
  const browser = await chromium.launch({ channel: 'chromium' })
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:5173/')
  const base64 = await page.evaluate(async () => {
    const image = new Image(); image.src = './artwork/afterglow.svg'; await image.decode()
    const canvas = document.createElement('canvas'); canvas.width = 600; canvas.height = 600
    const ctx = canvas.getContext('2d'); const chunks = []
    const recorder = new MediaRecorder(canvas.captureStream(24), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 850000 })
    const result = new Promise(resolve => { recorder.ondataavailable = e => chunks.push(e.data); recorder.onstop = async () => { const blob = new Blob(chunks, { type: 'video/webm' }); const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.readAsDataURL(blob) } })
    recorder.start(); const start = performance.now()
    function draw(now) {
      const t = (now - start) / 1000; const period = t / 12 * Math.PI * 2
      ctx.drawImage(image, 0, 0, 600, 600)
      // Reflections breathe in a closed 12-second cycle; typography remains stationary.
      for (let j = 0; j < 16; j++) {
        const y = 435 + j * 7.5; const x = 369 + Math.sin(period + j * .55) * (3 + j * .6)
        const width = 18 + j * 5 + Math.sin(period * 2 + j) * 12
        ctx.beginPath(); ctx.lineWidth = .5 + (j % 3) * .2; ctx.strokeStyle = `rgba(255,216,182,${.08 + .08 * Math.sin(period + j * .7)})`
        ctx.moveTo(x - width, y); ctx.bezierCurveTo(x - width / 2, y + Math.sin(period + j) * 1.5, x + width / 2, y - 1, x + width, y); ctx.stroke()
      }
      const glow = ctx.createRadialGradient(372, 278, 0, 372, 278, 105); glow.addColorStop(0, `rgba(255,202,161,${.02 + .015 * Math.sin(period)})`); glow.addColorStop(1, 'rgba(255,202,161,0)'); ctx.fillStyle = glow; ctx.fillRect(250, 160, 245, 240)
      if (t < 12) requestAnimationFrame(draw); else recorder.stop()
    }
    requestAnimationFrame(draw); return result
  })
  fs.writeFileSync('public/artwork/afterglow.webm', Buffer.from(base64, 'base64'))
  await browser.close(); console.log('Created original animated artwork')
})().catch(error => { console.error(error); process.exit(1) })
