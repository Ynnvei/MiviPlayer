const { chromium } = require('playwright')
const { version } = require('../package.json')
const fs = require('node:fs')
;(async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
    await page.addInitScript(() => {
      const text = '[00:00]把城市的声音调低\n[00:10]让晚风慢慢靠近\n[00:20]有些光，不必追寻\n[00:30]它会落在你的掌心\n[00:40]我们沿着黄昏走去\n[00:50]把时间留在原地'
      window.desktop = { isDesktop: true, control: async () => {}, external: () => {},
        appleResources: async () => ({ authorized: true, open: true, storefrontId: 'tr', generation: 1 }),
        mediaSession: async () => ({ current: 'AppleMusic', sessions: [{ id: 'AppleMusic', title: '晚风来信', artist: 'Mivi Sessions', album: 'Afterglow', position: 24, duration: 80, status: 'Paused', artwork: './artwork/afterglow.svg', artworkWidth: 1200, artworkHeight: 1200 }] }),
        mediaAssets: async kind => kind === 'lyrics' ? new Promise(resolve => { window.__showPolishLyrics = () => resolve({ text, format: 'lrc', provider: '视觉预览' }) }) : kind === 'cover' ? { video: './artwork/afterglow.webm', provider: 'Apple Music', appleStatus: 'ready' } : {},
      }
    })
    await page.goto('http://127.0.0.1:5173')
    await page.waitForFunction(() => !!window.__showPolishLyrics)
    await page.screenshot({ path: `screenshots/loading-blank-${version}.png` })
    await page.evaluate(() => window.__showPolishLyrics())
    await page.waitForSelector('.reference-line.active'); await page.waitForTimeout(700)
    await page.evaluate(async () => {
      const proof = document.createElement('div'); proof.id = 'font-proof'; proof.style.cssText = 'position:absolute;left:-10000px;top:0;font-family:var(--font-ui);font-size:24px;font-weight:500'
      proof.innerHTML = '<span id="font-proof-en">Apple Music</span><span id="font-proof-zh">歌词与背景</span>'; document.body.appendChild(proof)
      await document.fonts.ready
    })
    const cdp = await page.context().newCDPSession(page); await cdp.send('DOM.enable'); await cdp.send('CSS.enable')
    const { root } = await cdp.send('DOM.getDocument')
    const fontReport = {}
    for (const [name, selector] of [['latin','#font-proof-en'],['chinese','#font-proof-zh']]) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector })
      fontReport[name] = (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts
    }
    fs.writeFileSync(`screenshots/font-rendering-${version}.json`, JSON.stringify(fontReport, null, 2))
    await page.evaluate(() => document.querySelector('#font-proof').remove())
    await page.screenshot({ path: `screenshots/lyrics-polish-${version}.png` })
    await page.mouse.move(1580, 80); await page.waitForTimeout(250)
    await page.screenshot({ path: `screenshots/window-controls-${version}.png` })
    await page.mouse.move(40, 400)
    await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
    await page.waitForTimeout(250)
    await page.screenshot({ path: `screenshots/settings-polish-${version}.png` })
    await page.locator('.apple-popover').screenshot({ path: `screenshots/settings-popover-${version}.png` })
    console.log(JSON.stringify({ fonts: fontReport, ...await page.locator('.apple-popover').evaluate(el => ({ bounds: el.getBoundingClientRect().toJSON(), font: getComputedStyle(el).fontFamily })) }))
    await page.getByRole('button', { name: '关闭歌词设置', exact: true }).click()
    await page.getByRole('button', { name: '有些光，不必追寻', exact: true }).click()
    await page.waitForTimeout(450); await page.screenshot({ path: `screenshots/apple-seek-notice-${version}.png` })
    await page.locator('.seek-notice').screenshot({ path: `screenshots/apple-seek-capsule-${version}.png` })
    await page.mouse.move(40, 400); await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
    await page.setViewportSize({ width: 1100, height: 680 }); await page.waitForTimeout(200)
    await page.screenshot({ path: `screenshots/settings-compact-${version}.png` })
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exit(1) })
