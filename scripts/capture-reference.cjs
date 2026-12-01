// A controlled visual comparison with the user's beijing.jpg. Not playback evidence.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
;(async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 2048, height: 1152 }, deviceScaleFactor: 1 })
    const artwork = 'data:image/png;base64,' + fs.readFileSync(path.resolve('../_work/player-reference-20261129/cover.png')).toString('base64')
    await page.addInitScript(({ artwork }) => {
      localStorage.setItem('sequoia.preferences', JSON.stringify({ fluid: false, motion: false, fontSize: 36 }))
      window.desktop = { isDesktop: true, control: async () => {}, external: () => {},
        mediaSession: async () => ({ current: 'AppleMusic', sessions: [{ id: 'AppleMusic', title: '参考图布局', artist: '魏如萱', album: '珍珠刑', position: 35, duration: 226, status: 'Playing', artwork }] }),
        mediaAssets: async kind => kind === 'lyrics' ? { text: '[00:34]是關鍵字 或連接詞\n[00:45]只是談論一點未來\n[00:55]就能讓你嫉惡如仇\n[01:05]既然所有歌詞 都行動紊之實\n[01:15]我也別客氣 承讀這惡毒的口\n[01:25]說錯了 甚麼 才能如此溫柔', format: 'lrc', provider: '参考图布局' } : {},
      }
    }, { artwork })
    await page.goto('http://127.0.0.1:5173')
    await page.waitForSelector('.reference-line.active')
    await page.mouse.move(2030, 1140)
    await page.waitForTimeout(350)
    await page.screenshot({ path: 'screenshots/beijing-layout-2048.png' })
    const boxes = await page.evaluate(() => {
      const box = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }
      return { cover: box('.reference-artwork'), lyrics: box('.reference-line.active'), progress: box('.reference-seek'), controls: box('.reference-controls'), font: getComputedStyle(document.querySelector('.reference-line.active')).fontSize }
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForTimeout(200)
    await page.screenshot({ path: 'screenshots/beijing-layout-1440.png' })
    console.log(JSON.stringify(boxes, null, 2))
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exit(1) })
