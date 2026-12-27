import { test, expect } from '@playwright/test'
import { clientFixture } from './client-fixture'

for (const width of [1440, 800, 520]) {
  test(`Apple refresh preserves usable controls at ${width}px in both appearances`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    await clientFixture(page)
    const bar = page.locator('.client-playerbar')
    await expect(page.getByRole('button', { name: '主页', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('button', { name: '随机播放', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '循环模式：关闭', exact: true })).toBeVisible()
    await expect(page.getByRole('slider', { name: '播放进度', exact: true })).toBeVisible()
    const bounds = (await bar.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: `output/apple-refresh-${width}-dark.png` })
    await page.locator('.client-account').click()
    await page.getByRole('dialog', { name: '账户与设置' }).getByRole('checkbox', { name: /深色外观/ }).uncheck()
    await page.getByRole('button', { name: '关闭设置', exact: true }).click()
    await expect(page.locator('.music-client')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('.client-scrim')).toHaveCount(0)
    await page.screenshot({ path: `output/apple-refresh-${width}-light.png` })
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('combobox', { name: '搜索 Apple Music' })).toBeFocused()
    await expect(page.getByRole('combobox', { name: '搜索 Apple Music' })).toBeVisible()
  })
}

test('startup locks mouse and shortcuts through status, feed, image decoding and the blur zoom reveal', async ({ page }) => {
  await clientFixture(page, { startupBlocked: true, waitReady: false, cached: false })
  let releaseImages!: () => void, imageRequests = 0
  const imagesReady = new Promise<void>(resolve => { releaseImages = resolve })
  await page.route('https://artwork.mivi.test/portrait/**', async route => {
    imageRequests++; await imagesReady
    await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#117b96"/></svg>' })
  })
  await expect(page.locator('.startup-spinner')).toBeVisible()
  await expect(page.locator('.client-shell')).toHaveAttribute('inert', '')
  await expect(page.locator('.client-shell')).toHaveCSS('opacity', '0')
  await page.keyboard.press('Control+k'); await page.keyboard.press('f'); await page.keyboard.press('Space'); await page.keyboard.press('ArrowRight')
  await page.mouse.click(100, 175)
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY')
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'closed')
  await page.evaluate(() => { (window as any).__miviClient.statusBlocked = false })
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.calls.some((call: any) => call.payload?.path === '/v1/me/recommendations'))).toBe(true)
  await expect(page.locator('.music-client')).toHaveAttribute('data-startup', 'loading')
  await page.evaluate(() => { (window as any).__miviClient.feedBlocked = false })
  await expect.poll(() => imageRequests).toBeGreaterThan(0)
  await expect(page.locator('.music-client')).toHaveAttribute('data-startup', 'loading')
  await expect(page.locator('button.featured-poster')).toHaveCount(10)
  await page.screenshot({ path: 'docs/screenshots/startup-loading-1.1.14.png' })
  releaseImages()
  await page.waitForFunction(() => document.querySelector('.music-client')?.getAttribute('data-startup') === 'revealing', { polling: 'raf' })
  const midpoint = await page.locator('.client-shell').evaluate(node => {
    const animation = node.getAnimations().find(animation => (animation.effect as KeyframeEffect)?.target === node)!
    animation.pause(); animation.currentTime = 400
    const style = getComputedStyle(node)
    return { blur: Number(style.filter.match(/[\d.]+/)?.[0]), scale: new DOMMatrixReadOnly(style.transform).a, opacity: Number(style.opacity) }
  })
  expect(midpoint.blur).toBeGreaterThan(0); expect(midpoint.blur).toBeLessThan(18)
  expect(midpoint.scale).toBeGreaterThan(1); expect(midpoint.scale).toBeLessThan(1.035)
  expect(midpoint.opacity).toBeGreaterThan(0); expect(midpoint.opacity).toBeLessThan(1)
  await expect(page.locator('.client-shell')).toHaveAttribute('inert', '')
  await page.keyboard.press('f'); await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'closed')
  await page.screenshot({ path: 'docs/screenshots/startup-reveal-1.1.14.png' })
  await page.locator('.client-shell').evaluate(node => node.getAnimations().forEach(animation => animation.finish()))
  await expect(page.locator('.music-client')).toHaveAttribute('data-startup', 'ready')
  await expect(page.locator('.startup-screen')).toHaveCount(0)
  await expect(page.locator('.client-shell')).not.toHaveAttribute('inert', '')
  const portraits = await page.locator('button.featured-poster').evaluateAll(nodes => nodes.map(node => { const box = node.getBoundingClientRect(); return { ratio: box.width / box.height, portrait: node.getAttribute('data-portrait') } }))
  expect(portraits.every(item => Math.abs(item.ratio - .75) < .01 && item.portrait === 'true')).toBe(true)
  expect(await page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.action === 'play' || call.action === 'connect' || call.action === 'command' && call.payload.operation !== 'volume'))).toHaveLength(0)
  await page.screenshot({ path: 'docs/screenshots/home-1.1.14.png' })
})

test('startup failures keep the home locked and retry can recover', async ({ page }) => {
  await clientFixture(page, { startupBlocked: true, waitReady: false })
  await page.evaluate(() => {
    const state = (window as any).__miviClient, original = window.desktop!.appleClient!
    state.failRecommendations = true; state.failCharts = true
    window.desktop!.appleClient = async (action, payload: any) => action === 'catalog' && payload.path.endsWith('/charts') && state.failCharts ? { ok: false, error: { code: 'unavailable', message: '网络不可用' } } : original(action, payload)
    state.statusBlocked = false; state.feedBlocked = false
  })
  await expect(page.locator('.startup-screen [role=alert]')).toContainText('暂时无法同步')
  await expect(page.locator('.client-shell')).toHaveAttribute('inert', '')
  await page.evaluate(() => { (window as any).__miviClient.failRecommendations = false; (window as any).__miviClient.failCharts = false })
  await page.getByRole('button', { name: '重新加载', exact: true }).click()
  await expect(page.locator('.music-client')).toHaveAttribute('data-startup', 'ready')
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.song-entry')).toHaveCount(3)
})

test('startup respects reduced motion and still waits for resources', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await clientFixture(page, { startupBlocked: true, waitReady: false, motion: true })
  await expect(page.locator('.client-shell')).toHaveCSS('filter', 'none')
  await page.evaluate(() => { (window as any).__miviClient.statusBlocked = false; (window as any).__miviClient.feedBlocked = false })
  const sample = await page.waitForFunction(() => {
    const shell = document.querySelector('.client-shell')!
    if (document.querySelector('.music-client')?.getAttribute('data-startup') !== 'revealing') return false
    const animation = shell.getAnimations()[0]
    if (!animation) return false
    animation.pause(); animation.currentTime = 60
    return (animation.effect as KeyframeEffect).getKeyframes()
  }, null, { polling: 'raf' })
  const frames = await sample.jsonValue()
  expect(frames.length).toBeGreaterThan(0)
  expect(frames.every(frame => !frame.filter && !frame.transform)).toBe(true)
  await page.locator('.client-shell').evaluate(node => node.getAnimations().forEach(animation => animation.finish()))
  await expect(page.locator('.music-client')).toHaveAttribute('data-startup', 'ready')
})

test('home resolves missing official portrait metadata and never promotes square-only artwork', async ({ page }) => {
  await clientFixture(page)
  const result = await page.evaluate(async () => {
    const original = window.desktop!.appleClient!, lookups: string[] = []
    const resources = Array.from({ length: 4 }, (_, index) => ({ id: 'pl.portrait-check-' + index, type: 'playlists', attributes: { name: '精选 ' + index, artwork: { url: 'https://artwork.mivi.test/square/{w}x{h}.jpg', width: 1000, height: 1000 } } }))
    window.desktop!.appleClient = async (action, payload: any) => {
      if (action !== 'catalog') return original(action, payload)
      if (payload.path === '/v1/me/recommendations') return { ok: true, data: { data: [{ id: 'portrait-check', relationships: { contents: { data: resources } } }] } }
      if (payload.path.endsWith('/charts')) return { ok: true, data: { results: {} } }
      if (payload.path.includes('/playlists/pl.portrait-check-')) {
        lookups.push(payload.path)
        const index = Number(payload.path.slice(-1))
        return { ok: true, data: { data: [{ ...resources[index], attributes: { ...resources[index].attributes, ...(index < 2 ? { editorialVideo: { motionTallVideo3x4: { previewFrame: { url: 'https://artwork.mivi.test/portrait/{w}x{h}.svg', width: 300, height: 400 } } } } : {}) } }] } }
      }
      return original(action, payload)
    }
    const { homeFeed } = await import('/src/client/catalog.ts' as string)
    try { const feed = await homeFeed('tr', true); return { featured: feed.featured, shelf: feed.sections[0].items, lookups } }
    finally { window.desktop!.appleClient = original }
  })
  expect(result.featured.map((item: any) => item.id)).toEqual(['pl.portrait-check-0', 'pl.portrait-check-1'])
  expect(result.shelf).toHaveLength(4)
  expect(result.lookups).toHaveLength(4)
})

test('AirPlay discovers on demand and shares output selection with fullscreen lyrics',async({page})=>{
  await clientFixture(page)
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.filter((call:any)=>call.airplay==='scan').length)).toBe(0)
  await page.getByRole('button',{name:'AirPlay 输出设备',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'AirPlay 输出',exact:true})
  await expect(dialog.getByRole('button',{name:'投放到 测试 HomePod'})).toBeVisible()
  await expect(dialog.getByRole('button',{name:'均衡 200 ms'})).toHaveAttribute('aria-pressed','true')
  await dialog.getByRole('button',{name:'低延迟 120 ms'}).click()
  await expect(dialog.getByRole('button',{name:'低延迟 120 ms'})).toHaveAttribute('aria-pressed','true')
  await dialog.getByRole('button',{name:'投放到 测试 HomePod'}).click()
  await expect(dialog).toContainText('正在转送播放器音频')
  await dialog.getByLabel('AirPlay 连接诊断').click()
  await expect(dialog.getByText('实际出声延迟',{exact:true})).toBeVisible()
  await expect(dialog.getByText('未测量',{exact:true})).toBeVisible()
  await page.screenshot({path:'docs/screenshots/airplay-1.1.13.png'})
  await dialog.getByRole('slider',{name:'AirPlay 音量'}).fill('21')
  await expect.poll(()=>page.evaluate(()=>(window as any).__miviClient.airplay.volume)).toBe(21)
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden()
  await page.getByRole('button',{name:'全屏歌词',exact:true}).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase','open')
  await page.locator('.client-lyrics-layer .reference-player').hover({position:{x:80,y:80}})
  await page.locator('.client-lyrics-layer').getByRole('button',{name:'AirPlay 输出设备'}).click()
  await expect(page.getByRole('dialog',{name:'AirPlay 输出'})).toContainText('正在转送播放器音频')
  await page.waitForTimeout(3200)
  await expect(page.locator('.client-lyrics-layer .reference-player')).toHaveAttribute('data-controls','active')
  await page.getByRole('dialog',{name:'AirPlay 输出'}).getByRole('button',{name:'这台电脑 本机播放'}).click()
  await expect.poll(()=>page.evaluate(()=>(window as any).__miviClient.airplay.phase)).toBe('local')
})

test('AirPlay connection errors and reverse closing animation remain usable',async({page})=>{
  await clientFixture(page)
  await page.evaluate(()=>{(window as any).__miviClient.airplayError=true})
  await page.getByRole('button',{name:'AirPlay 输出设备',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'AirPlay 输出'})
  await dialog.getByRole('button',{name:'投放到 测试 HomePod'}).click()
  await expect(dialog.getByRole('alert')).toHaveText('HomePod 连接失败')
  await dialog.getByLabel('连接需要密码').click();await expect(dialog.getByRole('textbox',{name:'AirPlay 设备密码'})).toBeVisible()
  await dialog.getByRole('button',{name:'关闭 AirPlay'}).click()
  await page.waitForTimeout(40)
  expect(await page.locator('.airplay-picker').count()).toBe(1)
  await page.getByRole('button',{name:'AirPlay 输出设备',exact:true}).click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden()
})

test('new client starts independently and connects through its own account bridge', async ({ page }) => {
  await clientFixture(page, { connected: false })
  await expect(page.getByRole('heading', { name: '主页', exact: true })).toBeVisible()
  await expect(page.locator('.client-lyrics-layer')).toBeHidden()
  await page.getByRole('button', { name: '连接 Apple Music', exact: true }).click()
  await expect(page.locator('.client-account strong')).toHaveText('Apple Music')
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.calls.some((call: any) => call.action === 'connect'))).toBe(true)
  await page.getByRole('button', { name: '切换浅色外观' }).click()
  await expect(page.locator('.music-client')).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(page.locator('.music-client')).toHaveAttribute('data-theme', 'light')
})

test('search uses the actual storefront and returns songs, albums, playlists, artists and radio', async ({ page }) => {
  await clientFixture(page)
  await expect(page.locator('.client-account small')).toContainText('TR')
  await page.getByRole('combobox', { name: '搜索 Apple Music' }).fill('喜欢的音乐')
  await page.getByRole('combobox', { name: '搜索 Apple Music' }).press('Enter')
  await expect(page.getByRole('heading', { name: '“喜欢的音乐”' })).toBeVisible()
  await expect(page.getByRole('button', { name: '打开 搜索到的专辑', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '播放 Apple Music 测试电台', exact: true })).toBeVisible()
  const calls = await page.evaluate(() => (window as any).__miviClient.calls)
  expect(calls.some((call: any) => call.payload?.path === '/v1/catalog/tr/search')).toBe(true)
})

test('a selected song uses full playback and the original fullscreen lyric view', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 101')
  await expect.poll(() => page.locator('.bar-progress input').inputValue().then(Number)).toBeGreaterThan(0)
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  await expect(page.locator('.reference-line.active')).toContainText('第一句完整歌词')
  await expect(page.locator('.reference-player .artwork-background canvas')).toBeVisible()
  await page.getByRole('button', { name: '第三句完整歌词', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.calls.some((call: any) => call.action === 'command' && call.payload.operation === 'seek' && call.payload.value === 12))).toBe(true)
  await page.locator('.client-lyrics-layer .reference-source-zone').hover()
  await page.getByRole('button', { name: '返回主界面', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'closed')
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 101')
  expect(await page.evaluate(() => (window as any).__miviClient.playing)).toBe(true)
})

test('lyrics hide and show continuously while keeping the same lyric DOM and playback', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const record = page.locator('.reference-record'), lines = page.locator('.reference-lyrics')
  const before = (await record.boundingBox())!.x
  await lines.evaluate(node => { (node as any).__identity = 'preserved' })
  await page.getByRole('button', { name: '隐藏歌词', exact: true }).click()
  await expect(lines).toHaveAttribute('aria-hidden', 'true')
  await page.waitForTimeout(180)
  const middle = (await record.boundingBox())!.x
  expect(middle).toBeGreaterThan(before + 2)
  expect(middle).toBeLessThan((1440 - (await record.boundingBox())!.width) / 2 - 1)
  await page.getByRole('button', { name: '显示歌词', exact: true }).click()
  await expect(lines).toHaveAttribute('aria-hidden', 'false')
  await expect.poll(() => record.boundingBox().then(box => Math.abs(box!.x - before))).toBeLessThan(1)
  expect(await lines.evaluate(node => (node as any).__identity)).toBe('preserved')
  expect(await page.evaluate(() => (window as any).__miviClient.playing)).toBe(true)
})

test('radio requests a station queue and song metadata can change without restarting the station', async ({ page }) => {
  await clientFixture(page)
  await page.getByRole('button', { name: '广播', exact: true }).click()
  await page.getByRole('button', { name: '播放 Apple Music 测试电台', exact: true }).click()
  await expect(page.locator('.bar-progress input')).toBeDisabled()
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.calls.some((call: any) => call.action === 'play' && call.payload.kind === 'station' && call.payload.id === 'ra.123'))).toBe(true)
  await page.evaluate(() => { (window as any).__miviClient.current = { ...(window as any).__miviClient.current, id: '902', title: '电台的下一首歌' } })
  await expect(page.locator('.bar-track strong')).toHaveText('电台的下一首歌')
  expect(await page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.action === 'play').length)).toBe(1)
})

test('library sync includes every page and a failed refresh keeps existing songs', async ({ page }) => {
  await clientFixture(page, { libraryCount: 205 })
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.song-list')).toHaveAttribute('data-total', '205')
  await page.evaluate(() => { (window as any).__miviClient.failLibrary = true })
  await page.getByRole('button', { name: '同步资料库', exact: true }).click()
  await expect(page.locator('.client-toast')).toContainText('资料库同步失败')
  await expect(page.locator('.song-list')).toHaveAttribute('data-total', '205')
})

test('album and playlist details fetch real tracks and request collection playback', async ({ page }) => {
  await clientFixture(page)
  await page.getByRole('button', { name: '新发现', exact: true }).first().click()
  await page.getByRole('button', { name: '打开 新的专辑', exact: true }).click()
  await expect(page.locator('.collection-intro h1')).toHaveText('新的专辑')
  await expect(page.locator('.song-entry')).toHaveCount(3)
  await page.locator('.collection-intro .client-primary').click()
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.calls.some((call: any) => call.action === 'play' && call.payload.kind === 'album' && call.payload.id === '202'))).toBe(true)
})

test('a late search cannot replace a newer result', async ({ page }) => {
  await clientFixture(page)
  await expect(page.locator('.client-account small')).toContainText('TR')
  await page.evaluate(() => { (window as any).__miviClient.searchDelay['慢搜索'] = 1000 })
  const search = page.getByRole('combobox', { name: '搜索 Apple Music' })
  await search.fill('慢搜索'); await search.press('Enter')
  await search.fill('后来的'); await search.press('Enter')
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-page', 'search')
  await expect(page.locator('.song-play strong')).toHaveText('歌曲 103')
  await page.waitForTimeout(1100)
  await expect(page.locator('.song-play strong')).toHaveText('歌曲 103')
})

test('closing lyrics restores keyboard focus and rapid transitions settle on the requested screen', async ({ page }) => {
  await clientFixture(page)
  const trigger = page.getByRole('button', { name: '全屏歌词', exact: true })
  await trigger.click()
  await page.waitForTimeout(160)
  const opacity = await page.locator('.client-lyrics-layer').evaluate(node => Number(getComputedStyle(node).opacity))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(25)
  expect(await page.locator('.client-lyrics-layer').evaluate(node => Number(getComputedStyle(node).opacity))).toBeLessThanOrEqual(opacity + .12)
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'closed')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  await page.keyboard.press('Escape')
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'closed')
})

test('reduced motion is respected and compact layout stays within the window', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 800, height: 580 })
  await clientFixture(page)
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  await page.locator('.client-lyrics-layer .reference-source-zone').hover()
  await page.getByRole('button', { name: '返回主界面', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'closed')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(800)
  await expect(page.locator('.client-playerbar')).toBeInViewport()
})

test('redesigned layout keeps official portrait posters, five covers and a three-zone floating player', async ({ page }) => {
  await page.setViewportSize({ width: 1724, height: 1124 })
  await clientFixture(page)
  await expect(page.locator('button.featured-poster')).toHaveCount(10)
  const side = (await page.locator('.music-sidebar').boundingBox())!, poster = (await page.locator('.featured-poster').first().boundingBox())!, bar = (await page.locator('.client-playerbar').boundingBox())!
  expect(Math.abs(side.width - 264)).toBeLessThan(2)
  expect(poster.x).toBeGreaterThan(side.width + 24)
  const featuredWidth = (await page.locator('.featured-grid').boundingBox())!.width, gap = await page.locator('.featured-grid').evaluate(node => parseFloat(getComputedStyle(node).columnGap)); expect(Math.abs(poster.width-(featuredWidth-gap*3)/4)).toBeLessThan(3)
  expect(Math.abs(poster.height/poster.width-4/3)).toBeLessThan(.02)
  expect(Math.abs(bar.height - 64)).toBeLessThan(2)
  expect(Math.abs(bar.x + bar.width / 2 - (side.width + 1724) / 2)).toBeLessThan(2)
  await expect(page.locator('.music-section').first().locator('.music-card')).toHaveCount(5)
  await expect(page.locator('.bar-art-button img')).toHaveAttribute('src', './artwork/placeholder.svg')
  await expect(page.locator('.home-intro')).toHaveCount(0)
})

test('the compact sidebar keeps the account reachable and search expands a collapsed sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 580 })
  await clientFixture(page)
  await expect(page.locator('.client-account')).toBeInViewport()
  await page.getByRole('button', { name: '收起或展开侧栏', exact: true }).click()
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('combobox', { name: '搜索 Apple Music' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: '搜索 Apple Music' })).toBeFocused()
  await page.locator('.client-account').click()
  await expect(page.getByRole('dialog', { name: '账户与设置' })).toBeVisible()
})

test('a grouped library album plays its songs instead of using a song ID as an album ID', async ({ page }) => {
  await clientFixture(page)
  await page.getByRole('button', { name: '专辑', exact: true }).click()
  await page.getByRole('button', { name: '打开 测试专辑', exact: true }).click()
  await expect(page.locator('.song-entry')).toHaveCount(3)
  await page.locator('.collection-intro .client-primary').click()
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.action === 'play').at(-1)?.payload.kind)).toBe('song')
  const calls = await page.evaluate(() => (window as any).__miviClient.calls)
  expect(calls.some((call: any) => call.payload?.path === '/v1/catalog/tr/albums/3/tracks')).toBe(false)
})

test('the floating volume control updates the playback service and closes with Escape', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  await page.getByLabel('音量设置', { exact: true }).click()
  const volume = page.getByRole('slider', { name: '音量', exact: true })
  await volume.fill('0.42')
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.calls.some((call: any) => call.action === 'command' && call.payload.operation === 'volume' && call.payload.value === .42))).toBe(true)
  await volume.press('Escape')
  await expect(volume).toBeHidden()
  await expect(page.getByLabel('音量设置', { exact: true })).toBeFocused()
})

test('home refresh reads current account recommendations instead of a fixed seasonal search', async ({ page }) => {
  await clientFixture(page)
  await expect(page.locator('.featured-poster').first()).toHaveAttribute('aria-label', /官方推荐 0-0/)
  await page.evaluate(() => { (window as any).__miviClient.recommendationRevision = 7 })
  await page.getByRole('button', { name: '刷新 Apple Music 推荐', exact: true }).click()
  await expect(page.locator('.featured-poster').first()).toHaveAttribute('aria-label', /官方推荐 7-0/)
  await expect(page.locator('.featured-album')).not.toHaveCount(0)
  await expect(page.locator('.featured-artist')).not.toHaveCount(0)
  await expect(page.locator('.featured-station')).not.toHaveCount(0)
  const calls = await page.evaluate(() => (window as any).__miviClient.calls)
  expect(calls.filter((call: any) => call.payload?.path === '/v1/me/recommendations').length).toBeGreaterThan(1)
  expect(calls.some((call: any) => call.payload?.path?.endsWith('/search') && /Christmas/.test(call.payload.options?.term || ''))).toBe(false)
})

test('rapid sidebar changes settle on the latest page with a staggered spring entrance and stable playback bar', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.client-playerbar').evaluate(node => { (node as any).__identity = 'preserved' })
  await page.getByRole('button', { name: '新发现', exact: true }).click()
  const entrance = await page.locator('.client-scroll').evaluate(node => {
    const card = node.querySelector('.music-card')!
    const frames = card.getAnimations().flatMap(animation => (animation.effect as KeyframeEffect).getKeyframes())
    return { filter: getComputedStyle(node).filter, transform: getComputedStyle(node).transform,
      opacity: frames.filter(f => f.opacity !== undefined).map(f => Number(f.opacity)),
      lift: frames.some(f => String(f.translate).includes('22px')) }
  })
  expect(entrance).toEqual({ filter: 'none', transform: 'none', opacity: [0, 1], lift: true })
  await page.getByRole('button', { name: '广播', exact: true }).click()
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-page', 'library')
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-phase', 'idle')
  await expect(page.locator('.song-entry')).toHaveCount(3)
  expect(await page.locator('.client-playerbar').evaluate(node => (node as any).__identity)).toBe('preserved')
})

test('lyrics expand from the miniature cover, lyric clicks do not scale, and the redesigned player exposes progress', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  await page.locator('.client-playerbar').hover()
  await expect(page.locator('.bar-progress')).toBeVisible()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await page.waitForTimeout(120)
  expect(await page.locator('.client-lyrics-layer .reference-artwork').evaluate(node =>
    node.getAnimations().some(animation => (animation.effect as KeyframeEffect).getKeyframes().some(frame => String(frame.transform).includes('scale'))))).toBe(true)
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const lyric = page.getByRole('button', { name: '第三句完整歌词', exact: true })
  await lyric.hover(); await page.mouse.down()
  expect(await lyric.evaluate(node => getComputedStyle(node).transform)).toBe('none')
  expect(await lyric.locator('.reference-line-text').evaluate(node => getComputedStyle(node).transform)).toBe('none')
  await page.mouse.up()
  await expect.poll(() => page.locator('.client-lyrics-layer').evaluate(node => node.getAnimations().length)).toBe(0)
})

test('the iPad cover opens from the playback bar with the macOS entrance timing', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-page', 'home')
  const trigger = page.getByRole('button', { name: '打开全屏歌词', exact: true })
  const scene = page.locator('.client-lyrics-layer')
  const captureEntrance = async (layout: 'macos' | 'ipad') => {
    await expect(scene.locator(`[data-layout=${layout}] .reference-artwork`)).toBeAttached()
    await trigger.evaluate(button => button.addEventListener('click', () => {
      const rect = button.querySelector('img')!.getBoundingClientRect()
      button.dataset.coverOrigin = JSON.stringify(rect.toJSON())
    }, { once: true }))
    await trigger.click()
    const snapshot = await scene.evaluate(node => {
      const cover = node.querySelector<HTMLElement>('.reference-artwork')!
      const miniature = JSON.parse(document.querySelector<HTMLElement>('.bar-art-button')!.dataset.coverOrigin!)
      const morph = cover.getAnimations().find(animation => animation.effect instanceof KeyframeEffect &&
        animation.effect.getKeyframes().some(frame => String(frame.transform).includes('scale')))!
      const timing = morph.effect!.getTiming()
      const current = morph.currentTime
      morph.pause()
      const frames = [0, .2, .5, .76, .9, 1].map(progress => {
        morph.currentTime = Number(timing.duration) * progress
        const rect = cover.getBoundingClientRect()
        return { x: rect.x, y: rect.y, width: rect.width }
      })
      morph.currentTime = current
      morph.play()
      const stagger = node.getAnimations({ subtree: true }).filter(animation =>
        animation.effect instanceof KeyframeEffect && animation.effect.target?.matches('.ipad-info, .ipad-controls, .ipad-panel > .reference-lyrics')
        && animation.effect.getKeyframes().some(frame => !!frame.translate)).length
      return { miniature, timing, reveal: node.getAnimations()[0].effect!.getTiming(), frames, stagger }
    })
    const { miniature } = snapshot
    expect(Math.abs(snapshot.frames[0].x - miniature.x)).toBeLessThan(1)
    expect(Math.abs(snapshot.frames[0].y - miniature.y)).toBeLessThan(1)
    expect(Math.abs(snapshot.frames[0].width - miniature.width)).toBeLessThan(1)
    for (let index = 1; index < snapshot.frames.length; index++) {
      expect(snapshot.frames[index].width).toBeGreaterThanOrEqual(snapshot.frames[index - 1].width)
    }
    expect(snapshot.stagger).toBe(0)
    await expect(scene).toHaveAttribute('data-phase', 'open')
    const settled = (await scene.locator('.reference-artwork').boundingBox())!
    expect(Math.abs(settled.width - snapshot.frames.at(-1)!.width)).toBeLessThan(1)
    await page.keyboard.press('Escape')
    await expect(scene).toHaveAttribute('data-phase', 'closed')
    await expect(trigger).toBeFocused()
    return { timing: snapshot.timing, reveal: snapshot.reveal }
  }

  const mac = await captureEntrance('macos')
  await page.locator('.client-account').click()
  await page.getByRole('radio', { name: 'iPad', exact: true }).click()
  await page.getByRole('button', { name: '关闭设置', exact: true }).click()
  expect(await captureEntrance('ipad')).toEqual(mac)
})

test('playlist view follows the reference layout and its queue action includes the actual tracks', async ({ page }) => {
  await page.setViewportSize({ width: 1724, height: 1124 })
  await page.addInitScript(() => localStorage.setItem('sequoia.client.detailArtwork', JSON.stringify({ playlist: false })))
  await clientFixture(page)
  await page.locator('.featured-poster').first().click()
  await expect(page.locator('.collection-page .song-entry')).toHaveCount(3)
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-phase', 'idle')
  const cover = (await page.locator('.collection-intro>.official-cover').boundingBox())!
  expect(Math.abs(cover.width - 300)).toBeLessThan(2)
  const song = page.locator('.collection-page .song-play').first()
  const before = (await song.boundingBox())!
  await song.hover(); await page.mouse.down()
  expect(await song.evaluate(node => getComputedStyle(node).transform)).toBe('none')
  const pressed = (await song.boundingBox())!
  expect(Math.abs(pressed.x - before.x)).toBeLessThan(.2)
  expect(Math.abs(pressed.width - before.width)).toBeLessThan(.2)
  await page.mouse.up()
  await expect(page.getByRole('button', { name: '随机播放歌单', exact: true })).toBeVisible()
  await page.getByLabel('歌单更多操作', { exact: true }).click()
  await page.getByRole('button', { name: '加入播放队列', exact: true }).click()
  await page.getByRole('button', { name: '播放队列', exact: true }).click()
  await expect(page.locator('.client-queue .queue-entry')).toHaveCount(3)
})

test('official motion covers play only while visible and respect reduced motion', async ({ page }) => {
  await clientFixture(page, { motion: true })
  const cover = page.locator('.featured-poster').first().locator('.official-cover')
  await expect(cover.locator('video')).toHaveCount(1)
  await expect.poll(() => cover.locator('video').evaluate((node: HTMLVideoElement) => node.currentTime)).toBeGreaterThan(0)
  await page.locator('.client-scroll').evaluate(node => { node.scrollTop = node.scrollHeight })
  await expect(cover).toHaveAttribute('data-motion', 'false')
  await expect(cover.locator('video')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.featured-poster video')).toHaveCount(0)
})

test('lyric clicks update the clock and highlight before a delayed seek acknowledgement', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  await page.evaluate(() => { (window as any).__miviClient.seekDelay = 1600 })
  await page.getByRole('button', { name: '第三句完整歌词', exact: true }).click()
  await expect(page.locator('.reference-line.active')).toHaveText('第三句完整歌词', { timeout: 300 })
  await page.waitForTimeout(1000)
  await expect(page.locator('.reference-line.active')).toHaveText('第三句完整歌词')
  expect(await page.locator('.reference-seek input').inputValue().then(Number)).toBeGreaterThanOrEqual(12)
})

test('a rejected optimistic lyric seek restores the real clock', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  await page.evaluate(() => { (window as any).__miviClient.seekDelay = 500; (window as any).__miviClient.seekError = true })
  await page.getByRole('button', { name: '第三句完整歌词', exact: true }).click()
  await expect(page.locator('.reference-line.active')).toHaveText('第三句完整歌词', { timeout: 300 })
  await expect(page.locator('.client-toast')).toContainText('跳转失败')
  expect(await page.locator('.reference-seek input').inputValue().then(Number)).toBeLessThan(12)
})

test('outer corners disappear when maximized or fullscreen and return in a normal window', async ({ page }) => {
  await clientFixture(page)
  const frame = page.locator('.music-client')
  await expect(frame).toHaveAttribute('data-edge-to-edge', 'true')
  expect(await frame.evaluate(node => getComputedStyle(node).borderRadius)).toBe('0px')
  await page.evaluate(() => { const s = (window as any).__miviClient; s.nativeWindowState = { maximized: false, fullscreen: false }; s.windowListeners.forEach((listener: any) => listener(s.nativeWindowState)) })
  await expect(frame).toHaveAttribute('data-edge-to-edge', 'false')
  expect(await frame.evaluate(node => parseFloat(getComputedStyle(node).borderRadius))).toBeGreaterThan(0)
  await page.evaluate(() => { const s = (window as any).__miviClient; s.nativeWindowState = { maximized: false, fullscreen: true }; s.windowListeners.forEach((listener: any) => listener(s.nativeWindowState)) })
  await expect(frame).toHaveAttribute('data-edge-to-edge', 'true')
  expect(await frame.evaluate(node => getComputedStyle(node).borderTopWidth)).toBe('0px')
})

test('the floating artwork preserves native landscape and portrait shapes with rounded clipping', async ({ page }) => {
  await page.route('https://shapes.mivi.test/**', route => {
    const [width, height] = new URL(route.request().url()).pathname.match(/\d+/g)!.map(Number)
    return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#315d78"/><rect width="30" height="100%" fill="#e9a677"/><rect x="${width - 30}" width="30" height="100%" fill="#72ba9b"/></svg>` })
  })
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  for (const [width, height] of [[1600,900], [800,1200], [2000,500]]) {
    const url = `https://shapes.mivi.test/${width}x${height}.svg`
    await page.evaluate(artwork => { (window as any).__miviClient.current.artwork = artwork }, url)
    await expect(page.locator('.bar-art-button img')).toHaveAttribute('src', url)
    await expect.poll(() => page.locator('.bar-art-button').evaluate(node => { const b = node.getBoundingClientRect(); return b.width / b.height })).toBeCloseTo(width / height, 2)
    await expect(page.locator('.bar-art-button img')).toHaveCSS('object-fit', 'contain')
    expect(await page.locator('.bar-art-button').evaluate(node => parseFloat(getComputedStyle(node).borderRadius))).toBeGreaterThan(0)
    const bounds = await page.locator('.bar-art-button').evaluate(node => { const a = node.getBoundingClientRect(), b = node.querySelector('img')!.getBoundingClientRect(); return { x: Math.abs(a.x-b.x), y: Math.abs(a.y-b.y), w: Math.abs(a.width-b.width), h: Math.abs(a.height-b.height), padding: getComputedStyle(node).padding } })
    expect(bounds.padding).toBe('0px')
    for (const value of [bounds.x,bounds.y,bounds.w,bounds.h]) expect(value).toBeLessThan(.1)
  }
})

test('fullscreen lyrics resolve official album motion independently of the cards and show a compact menu', async ({ page }) => {
  await clientFixture(page, { motion: true })
  await page.locator('.song-play').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  await expect.poll(() => page.locator('.reference-artwork video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(.2)
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.calls.some((call: any) => call.payload?.path === '/v1/catalog/tr/albums/motion-parent'))).toBe(true)
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '歌词选项', exact: true })).toBeVisible()
  await expect(page.locator('.client-lyrics-menu .popover-account')).toHaveCount(0)
  await expect(page.locator('.client-lyrics-menu .lyric-priority')).toHaveCount(0)
  await expect(page.getByRole('slider', { name: '歌词字号', exact: true })).toBeVisible()
})

test('artist portraits fill the complete circular mask without button gutters', async ({ page }) => {
  await clientFixture(page)
  await page.getByRole('combobox', { name: '搜索 Apple Music' }).fill('艺人')
  await page.getByRole('combobox', { name: '搜索 Apple Music' }).press('Enter')
  const art = page.locator('.client-scroll[data-page=search] .artist-card .music-art-button')
  await expect(art).toBeVisible()
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-phase','idle')
  const bounds = await art.evaluate(node => { const a=node.getBoundingClientRect(),b=node.querySelector('img')!.getBoundingClientRect();return{padding:getComputedStyle(node).padding,fit:getComputedStyle(node.querySelector('img')!).objectFit,mask:getComputedStyle(node).borderRadius,difference:Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y),Math.abs(a.width-b.width),Math.abs(a.height-b.height))} })
  expect(bounds.padding).toBe('0px'); expect(bounds.mask).toBe('50%'); expect(bounds.fit).toBe('cover'); expect(bounds.difference).toBeLessThan(.1)
})

test('library and playlists are restored locally before slow background synchronization and survive a failed refresh', async ({ page }) => {
  await clientFixture(page, { libraryCount: 205 })
  await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await expect(page.locator('.song-list')).toHaveAttribute('data-total', '205')
  await page.addInitScript(() => { (window as any).__miviClient.libraryDelay = 2500; (window as any).__miviClient.failLibrary = true })
  await page.reload()
  await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await expect(page.locator('.song-list')).toHaveAttribute('data-total', '205',{timeout:1200})
  await expect(page.locator('.sidebar-playlists')).toContainText('我的云端歌单')
  expect(await page.evaluate(() => (window as any).__miviClient.calls.some((call: any) => call.payload?.path?.startsWith('/v1/me/library/')))).toBe(false)
  await page.getByRole('button',{name:'同步资料库',exact:true}).click()
  await expect(page.locator('.client-toast')).toContainText('资料库同步失败',{timeout:5000})
  await expect(page.locator('.song-list')).toHaveAttribute('data-total', '205')
})

test('startup waits for account restoration and retains the cached library until explicit logout', async ({ page }) => {
  await clientFixture(page)
  await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await expect(page.locator('.song-entry')).toHaveCount(3)
  await page.addInitScript(() => { (window as any).__miviClient.restoring = true })
  await page.reload()
  await expect(page.locator('.startup-screen')).toBeVisible()
  await expect(page.locator('.client-shell')).toHaveAttribute('inert','')
  expect(await page.evaluate(async () => { const { readClientCache }=await import('/src/client/localCache.ts' as string); return !!await readClientCache('fixture-account-1','library') })).toBe(true)
  await page.evaluate(() => { (window as any).__miviClient.restoring = false })
  await expect(page.locator('.music-client')).toHaveAttribute('data-startup','ready')
  await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await expect(page.locator('.song-entry')).toHaveCount(3)
  await expect(page.locator('.client-account strong')).toHaveText('Apple Music')
  await page.getByRole('button',{name:'账户与设置',exact:true}).click()
  await page.getByRole('button',{name:'退出账户',exact:true}).click()
  await page.getByRole('button',{name:'关闭设置',exact:true}).click()
  await expect(page.locator('.song-entry')).toHaveCount(0)
  await expect.poll(() => page.evaluate(async () => { const { readClientCache }=await import('/src/client/localCache.ts' as string); return !!await readClientCache('fixture-account-1','library') })).toBe(false)
})

test('high frame rate is configurable from home settings and persists across restart', async ({ page }) => {
  await clientFixture(page)
  await expect(page.locator('.music-client')).toHaveAttribute('data-target-fps','120')
  await page.getByRole('button',{name:'账户与设置',exact:true}).click()
  await page.getByRole('checkbox',{name:'高帧率',exact:true}).uncheck()
  await expect(page.locator('.music-client')).toHaveAttribute('data-target-fps','60')
  await page.reload()
  await expect(page.locator('.music-client')).toHaveAttribute('data-target-fps','60')
  await page.getByRole('button',{name:'账户与设置',exact:true}).click()
  await page.getByRole('checkbox',{name:'高帧率',exact:true}).check()
  await expect(page.locator('.music-client')).toHaveAttribute('data-target-fps','120')
})

test('lyrics corner controls reveal on proximity and lyrics have no time tooltip', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  await page.getByRole('button',{name:'全屏歌词',exact:true}).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase','open')
  await page.mouse.move(1100,700)
  const tools=page.locator('.client-lyrics-layer .reference-source-tools')
  await expect(tools).toHaveCSS('opacity','0')
  await page.mouse.move(70,35)
  await expect(tools).toHaveCSS('opacity','1')
  await page.mouse.move(1100,700)
  await expect(tools).toHaveCSS('opacity','0')
  await expect(page.locator('.reference-line[title]')).toHaveCount(0)
})

test('mixed search follows official relevance for both artist and song queries', async ({ page }) => {
  await clientFixture(page)
  const input = page.getByRole('combobox', { name: '搜索 Apple Music' })
  await input.fill('艺人优先'); await input.press('Enter')
  await expect(page.locator('.search-top-card').first().locator('.search-top-open')).toHaveAttribute('aria-label', '最佳结果：打开 搜索到的艺人')
  await expect(page.locator('.search-top-card').first().locator('.official-cover')).toHaveCSS('border-radius', '50%')
  await input.fill('歌曲优先'); await input.press('Enter')
  await expect(page.locator('.search-top-card').first().locator('.search-top-open')).toHaveAttribute('aria-label', '最佳结果：播放 歌曲 102')
  const calls = await page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.payload?.path?.endsWith('/search')))
  expect(calls.every((call: any) => call.payload.options.with === 'topResults')).toBe(true)
  await page.locator('.search-top-card').first().click()
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 102')
  await page.getByRole('button', { name: '查看全部艺人', exact: true }).click()
  await expect(page.locator('.search-top-section')).toHaveCount(0)
  await expect(page.locator('.search-category-artists')).toBeVisible()
  await expect(page.locator('.search-category-songs')).toHaveCount(0)
})

test('nested library artist portraits decode correctly even when the song library is empty', async ({ page }) => {
  await clientFixture(page, { libraryCount: 0 })
  await page.getByRole('button', { name: '艺人', exact: true }).click()
  const image = page.locator('.client-scroll[data-page=artists] .artist-card img')
  await expect(image).toHaveAttribute('src', 'https://artwork.mivi.test/artist-303/640x640bb.jpg')
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true)
  await page.getByRole('button', { name: '打开 资料库艺人', exact: true }).click()
  await expect(page.locator('.artist-hero h1')).toHaveText('资料库艺人')
  await expect(page.locator('.artist-top-songs .song-entry')).toHaveCount(10)
  const paths = await page.evaluate(() => (window as any).__miviClient.calls.map((call: any) => call.payload?.path).filter(Boolean))
  expect(paths).toContain('/v1/catalog/tr/artists/303')
  expect(paths.some((path: string) => path.includes('/library/playlists/r.libraryArtist'))).toBe(false)
  await page.evaluate(async () => { const { collectionTracks } = await import('/src/client/catalog.ts' as string); await collectionTracks({ kind: 'artist', id: '303', libraryId: 'r.libraryArtist', catalogId: '303' }, 'tr') })
  expect(await page.evaluate(() => (window as any).__miviClient.calls.some((call: any) => call.payload?.path === '/v1/catalog/tr/artists/303/view/top-songs'))).toBe(true)
})

test('old locally cached placeholder portraits repair without resetting the account or library', async ({ page }) => {
  await clientFixture(page)
  await page.getByRole('button', { name: '艺人', exact: true }).click()
  await expect(page.locator('.client-scroll[data-page=artists] .artist-card img')).toHaveAttribute('src', /artist-303/)
  await page.evaluate(async () => {
    const { readClientCache, writeClientCache } = await import('/src/client/localCache.ts' as string)
    const cached = await readClientCache('fixture-account-1', 'library')
    cached.data.artists[0].artwork = './artwork/placeholder.svg'
    await writeClientCache('fixture-account-1', 'library', cached.data)
  })
  await page.addInitScript(() => { (window as any).__miviClient.libraryDelay = 2000; (window as any).__miviClient.failLibrary = true })
  await page.reload()
  await page.getByRole('button', { name: '艺人', exact: true }).click()
  const image = page.locator('.client-scroll[data-page=artists] .artist-card img')
  await expect(image).toHaveAttribute('src', /artist-303\/640x640bb.jpg/, { timeout: 1400 })
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0)
  expect(await page.evaluate(() => (window as any).__miviClient.calls.some((call: any) => call.action === 'disconnect'))).toBe(false)
})

test('white artist homepage shows official sections, pagination and working album and song controls', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.client.detailArtwork', JSON.stringify({ artist: false })))
  await clientFixture(page)
  await page.getByRole('button', { name: '艺人', exact: true }).click()
  await page.getByRole('button', { name: '打开 资料库艺人', exact: true }).click()
  await expect(page.locator('.artist-home')).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('.client-main')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  for (const title of ['最新发行', '热门歌曲', '专辑', '单曲与 EP', '艺人歌单', '现场专辑', '参与作品', '相似艺人']) await expect(page.locator('.artist-home').getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(page.locator('.artist-portrait')).toHaveCSS('border-radius', '50%')
  await expect.poll(() => page.locator('.artist-portrait img').evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0)
  await page.getByRole('button', { name: '载入更多单曲与 EP', exact: true }).click()
  await expect(page.locator('.artist-view-singles .music-card')).toHaveCount(2)
  await page.getByRole('button', { name: '载入更多热门歌曲', exact: true }).click()
  await expect(page.locator('.artist-top-songs .song-entry')).toHaveCount(12)
  await expect.poll(() => page.locator('.artist-top-songs .song-list').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  await page.getByRole('button', { name: '播放 资料库艺人 的热门歌曲', exact: true }).click()
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 101')
  await page.getByRole('button', { name: '打开最新发行 最新专辑', exact: true }).click()
  await expect(page.locator('.collection-intro h1')).toHaveText('最新专辑')
  await expect(page.locator('.client-main')).toHaveAttribute('data-artist-page', 'false')
})

test('late artist responses cannot replace another artist or a sidebar destination', async ({ page }) => {
  await clientFixture(page)
  await page.getByRole('button', { name: '艺人', exact: true }).click()
  await page.getByRole('button', { name: '打开 资料库艺人', exact: true }).click()
  await expect(page.locator('.artist-view-similar-artists')).toBeVisible()
  await page.evaluate(() => { (window as any).__miviClient.artistDelay['404'] = 1200 })
  await page.getByRole('button', { name: '打开 相似艺人', exact: true }).click()
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-page', 'library')
  await page.waitForTimeout(1300)
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-page', 'library')
  await expect(page.locator('.artist-home')).toHaveCount(0)
  await expect(page.locator('.client-error')).toHaveCount(0)
})

test('library playlist buttons preserve public and private identifiers and play songs from each list', async ({ page }) => {
  await clientFixture(page)
  await expect(page.locator('.sidebar-playlists')).toContainText('我的私人歌单')
  for (const [title, id, library] of [['我的云端歌单', 'pl.libraryOfficial', false], ['我的私人歌单', 'p.private', true]] as const) {
    await page.locator('.sidebar-playlists').getByRole('button', { name: title, exact: true }).click()
    await expect(page.locator('.collection-page .song-entry')).toHaveCount(3)
    await page.locator('.collection-start').click()
    await expect.poll(() => page.evaluate(({ id, library }) => (window as any).__miviClient.calls.some((call: any) => call.action === 'play' && call.payload.kind === 'playlist' && call.payload.id === id && call.payload.library === library), { id, library })).toBe(true)
    await page.locator('.collection-page .song-play').first().dblclick()
    await expect(page.locator('.bar-track strong')).toHaveText('歌曲 101')
  }
})

test('large libraries render only visible songs, retain the last song and avoid status-driven list renders', async ({ page }) => {
  await clientFixture(page, { libraryCount: 5000 })
  await expect(page.locator('.client-account small')).toContainText('TR')
  const requests = await page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.payload?.path?.startsWith('/v1/me/library/')).length)
  const started = Date.now()
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.song-list')).toHaveAttribute('data-total', '5000')
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-phase', 'idle')
  expect(Date.now()-started).toBeLessThan(2200)
  expect(await page.locator('.song-entry').count()).toBeLessThan(60)
  await page.locator('.client-scroll').evaluate(node => { node.scrollTop = node.scrollHeight })
  await expect(page.getByRole('button', { name: '播放 歌曲 5000', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '播放 歌曲 5000', exact: true }).dblclick()
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 5000')
  const rendered = await page.locator('.song-list').getAttribute('data-render-count')
  await page.waitForTimeout(1900)
  expect(await page.locator('.song-list').getAttribute('data-render-count')).toBe(rendered)
  expect(await page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.payload?.path?.startsWith('/v1/me/library/')).length)).toBe(requests)
})

test('large album grids stay windowed and preserve navigation after resizing', async ({ page }) => {
  await clientFixture(page, { libraryCount: 1000 })
  await page.evaluate(() => { (window as any).__miviClient.library.forEach((song: any,i: number) => { song.attributes.albumName = `专辑 ${i+1}` }) })
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await page.getByRole('button', { name: '同步资料库', exact: true }).click()
  await page.getByRole('button', { name: '专辑', exact: true }).click()
  await expect(page.locator('.windowed-grid')).toHaveAttribute('data-total', '1000')
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-phase', 'idle')
  expect(await page.locator('.music-card').count()).toBeLessThan(80)
  await page.setViewportSize({ width: 800, height: 580 })
  await page.locator('.client-scroll').evaluate(node => { node.scrollTop = node.scrollHeight })
  await expect(page.getByRole('button', { name: '打开 专辑 1000', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '打开 专辑 1000', exact: true }).click()
  await expect(page.locator('.collection-intro h1')).toHaveText('专辑 1000')
})

test('volume is a vertical glass capsule and reverses its exit animation continuously', async ({ page }) => {
  await clientFixture(page)
  const trigger = page.getByRole('button', { name: '音量设置', exact: true })
  await trigger.click()
  const capsule = page.getByRole('dialog', { name: '音量调节', exact: true }), slider = page.getByRole('slider', { name: '音量', exact: true })
  await expect(slider).toHaveAttribute('aria-orientation', 'vertical')
  await expect(slider).toHaveCSS('writing-mode', 'vertical-lr')
  await expect(capsule).toHaveCSS('border-radius', '999px')
  const bounds = (await capsule.boundingBox())!; expect(bounds.height).toBeGreaterThan(bounds.width*3)
  await slider.fill('0.25'); await slider.press('ArrowUp')
  await expect(slider).toHaveValue('0.26')
  await expect(slider).toHaveCSS('opacity', '0')
  await expect(page.locator('.volume-capsule .iphone-capsule-icon')).toHaveCount(1)
  await expect(page.locator('.volume-capsule .volume-glass-track')).toHaveCount(0)
  const target = (await slider.boundingBox())!
  await page.mouse.click(target.x+target.width/2,target.y+target.height*.25)
  expect(Number(await slider.inputValue())).toBeGreaterThan(.68)
  expect(Number(await slider.inputValue())).toBeLessThan(.82)
  await trigger.click(); await page.waitForTimeout(60)
  const opacity = await trigger.evaluate(node => { const before = Number(getComputedStyle(document.querySelector('.volume-capsule')!).opacity); (node as HTMLButtonElement).click(); return before })
  await page.waitForTimeout(25)
  expect(await page.locator('.volume-capsule').evaluate(node => Number(getComputedStyle(node).opacity))).toBeGreaterThanOrEqual(opacity-.1)
  await expect(capsule).toHaveCSS('opacity', '1')
  await page.getByRole('heading', { name: '主页', exact: true }).click()
  await expect(page.locator('.volume-capsule')).toHaveCount(0)
})

test('white lyric controls, settings, queue and context menus animate both opening and closing', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  const menu = page.getByRole('dialog', { name: '歌词选项', exact: true })
  await expect(menu).toHaveCSS('color', 'rgb(37, 39, 45)')
  await expect(menu).toHaveCSS('border-radius', '25px')
  await page.getByRole('slider', { name: '歌词字号', exact: true }).fill('44')
  await expect(page.getByRole('slider', { name: '歌词字号', exact: true })).toHaveValue('44')
  await expect(menu.locator('.iphone-capsule')).toHaveCount(2)
  await expect(menu.locator('.iphone-capsule').first()).toHaveCSS('height', '32px')
  await page.getByRole('button', { name: '关闭歌词选项', exact: true }).click()
  await expect(page.locator('.client-lyrics-menu')).toHaveAttribute('data-open', 'false')
  await expect(page.locator('.client-lyrics-menu')).toHaveCount(0)
  await page.locator('.reference-source-zone').hover(); await page.getByRole('button', { name: '返回主界面', exact: true }).click()
  await page.getByRole('button', { name: '账户与设置', exact: true }).click()
  await expect(page.locator('.client-settings')).toHaveCSS('border-radius', '27px')
  await page.getByRole('button', { name: '关闭设置', exact: true }).click()
  await expect(page.locator('.client-scrim')).toHaveAttribute('data-open', 'false')
  await expect(page.locator('.client-scrim')).toHaveCount(0)
  await page.getByRole('button', { name: '播放队列', exact: true }).click()
  await page.getByRole('button', { name: '关闭队列', exact: true }).click()
  await expect(page.locator('.client-queue')).toHaveAttribute('data-open', 'false')
  await expect(page.locator('.client-queue')).toHaveCount(0)
})

test('reduced motion closes popups immediately while keeping their controls functional', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await clientFixture(page)
  await page.getByRole('button', { name: '音量设置', exact: true }).click()
  const slider = page.getByRole('slider', { name: '音量', exact: true })
  await slider.fill('0.6')
  expect(await page.locator('.volume-capsule').evaluate(node => node.getAnimations().length)).toBe(0)
  await slider.press('Escape')
  await expect(page.locator('.volume-capsule')).toHaveCount(0)
})

test('the first connection caches library once and later startup, navigation and restoration use cache', async ({ page }) => {
  await clientFixture(page, { cached: false, libraryCount: 205 })
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await page.waitForTimeout(1100)
  const requests = () => page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.payload?.path?.startsWith('/v1/me/library/')))
  await expect(page.locator('.song-list')).toHaveAttribute('data-total','205')
  expect((await requests()).filter((call: any) => call.payload.path.endsWith('/songs')).map((call: any) => Number(call.payload.options.offset || 0))).toEqual([0,100,200])
  const count = (await requests()).length
  await page.evaluate(() => { (window as any).__miviClient.restoring = true })
  await page.waitForTimeout(1050)
  await page.evaluate(() => { (window as any).__miviClient.restoring = false })
  await page.getByRole('button', { name: '艺人', exact: true }).click()
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await page.waitForTimeout(1050)
  expect(await requests()).toHaveLength(count)
  await expect(page.locator('.song-list')).toHaveAttribute('data-total','205')
  await page.reload()
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.song-list')).toHaveAttribute('data-total','205')
  expect(await requests()).toHaveLength(0)
  await page.getByRole('button', { name: '同步资料库', exact: true }).click()
  await expect.poll(async () => (await requests()).length).toBe(count)
})

test('cached playlist covers decode locally while the network is slow', async ({ page }) => {
  await clientFixture(page)
  await page.getByRole('button', { name: '所有播放列表', exact: true }).click()
  await expect.poll(() => page.locator('.music-card img').first().getAttribute('src')).toMatch(/^blob:/)
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('mivi-playlist-artwork-fixture-account-1')).keys()).length)).toBeGreaterThan(0)
  await page.route('https://artwork.mivi.test/collection/**', async route => { await new Promise(resolve => setTimeout(resolve,3000)); await route.abort().catch(() => {}) })
  await page.reload()
  await page.getByRole('button', { name: '所有播放列表', exact: true }).click()
  await expect(page.locator('.music-card img').first()).toHaveAttribute('src',/^blob:/,{timeout:1500})
  await expect.poll(() => page.locator('.music-card img').first().evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0),{timeout:1500}).toBe(true)
})

test('sidebar width animates in both directions and popup closing has no visible final flash', async ({ page }) => {
  await clientFixture(page)
  const sidebar = page.locator('.music-sidebar'), toggle = page.locator('.sidebar-toolbar>button').last()
  const width = (await sidebar.boundingBox())!.width
  const middle=await toggle.evaluate(async node=>{
    (node as HTMLButtonElement).click();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    const root=document.querySelector('.music-client')!,animation=root.getAnimations().find(value=>(value as CSSTransition).transitionProperty==='--sidebar-width')
    if(!animation)throw Error('Sidebar transition missing');animation.pause();animation.currentTime=150;const value=document.querySelector('.music-sidebar')!.getBoundingClientRect().width;animation.finish();return value
  })
  expect(middle).toBeGreaterThan(90); expect(middle).toBeLessThan(width-2)
  await expect.poll(() => sidebar.boundingBox().then(box => box!.width)).toBeCloseTo(80,0)
  const opening=await toggle.evaluate(async node=>{
    (node as HTMLButtonElement).click();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    const animation=document.querySelector('.music-client')!.getAnimations().find(value=>(value as CSSTransition).transitionProperty==='--sidebar-width')
    if(!animation)throw Error('Sidebar reverse transition missing');animation.pause();animation.currentTime=150;const value=document.querySelector('.music-sidebar')!.getBoundingClientRect().width;animation.finish();return value
  })
  expect(opening).toBeGreaterThan(85)
  await expect.poll(() => sidebar.boundingBox().then(box => box!.width)).toBeCloseTo(width,0)
  await page.getByRole('button', { name: '音量设置', exact: true }).click()
  await expect(page.locator('.volume-capsule')).toHaveCSS('opacity','1')
  const tail = await page.evaluate(async () => {
    const panel = document.querySelector('.volume-capsule')!
    ;(document.querySelector('[aria-label="音量设置"]') as HTMLButtonElement).click()
    await new Promise(resolve => setTimeout(resolve,10))
    const animation = panel.getAnimations()[0]
    if (animation) await animation.finished
    return panel.isConnected ? Number(getComputedStyle(panel).opacity) : 0
  })
  expect(tail).toBeLessThan(.01)
})

test('lyric source selection falls back from missing Apple lyrics and reset controls work', async ({ page }) => {
  await clientFixture(page)
  await page.evaluate(() => { (window as any).__miviClient.appleLyricsUnavailable = true })
  await page.locator('.song-play').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.reference-line.active')).toContainText('来自QQ 音乐的完整歌词')
  await page.mouse.move(600,700)
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  await expect(page.locator('.client-current-source')).toContainText('QQ 音乐')
  await page.getByLabel('选择歌词来源', { exact: true }).click()
  await page.getByRole('radio', { name: '网易云音乐', exact: true }).click()
  await expect(page.locator('.reference-line.active')).toContainText('来自网易云音乐的完整歌词')
  await expect(page.locator('.client-current-source')).toContainText('网易云音乐')
  const nativeLookups = () => page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.asset === 'lyrics' && call.payload.lyricPriority[0] === 'netease').map((call: any) => ({ source: call.payload.playbackSource, catalogId: call.payload.query.catalogId })))
  expect((await nativeLookups()).at(-1)).toEqual({ source: 'Apple Music · MiviPlayer', catalogId: '101' })
  const previousLookups = (await nativeLookups()).length
  await page.getByRole('radio', { name: '网易云音乐', exact: true }).click()
  await expect.poll(async () => (await nativeLookups()).length).toBeGreaterThan(previousLookups)
  await expect(page.locator('.client-current-source')).toContainText('网易云音乐')
  await page.getByLabel('选择歌词来源', { exact: true }).click()
  await page.getByRole('slider', { name: '歌词字号', exact: true }).fill('46')
  await page.getByRole('button', { name: '重置歌词大小', exact: true }).click()
  await expect(page.getByRole('slider', { name: '歌词字号', exact: true })).toHaveValue('36')
  await page.getByRole('slider', { name: '歌词时间微调', exact: true }).fill('1.25')
  await page.getByRole('button', { name: '重置时间偏移', exact: true }).click()
  await expect(page.getByRole('slider', { name: '歌词时间微调', exact: true })).toHaveValue('0')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sequoia.preferences')!).lyricPriority[0])).toBe('netease')
  expect(await page.locator('.reference-seek-track').evaluate(node => node.getBoundingClientRect().height)).toBeLessThan(5)
})

test('artist and album links navigate to related catalog resources without changing playback', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.featured-poster').first().click()
  await page.locator('.song-play').first().dblclick()
  await page.locator('.song-entry').first().getByRole('button', { name: '打开艺人 测试艺人', exact: true }).click()
  await expect(page.locator('.artist-hero h1')).toHaveText('资料库艺人')
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 101')
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await page.locator('.song-entry').first().getByRole('button', { name: '打开专辑 测试专辑', exact: true }).click()
  await expect(page.locator('.collection-intro h1')).toHaveText('测试专辑')
  expect(await page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.action === 'play').length)).toBe(1)
})

test('the built-in lyrics menu can choose a provider recording without changing the playing song', async ({ page }) => {
  await clientFixture(page)
  await page.evaluate(() => {
    const fixture = (window as any).__miviClient
    const original = window.desktop!.mediaAssets!
    window.desktop!.mediaAssets = async (kind, payload: any) => {
      if (kind === 'search') {
        fixture.calls.push({ asset: kind, payload })
        return { candidates: [{ provider: 'qq', id: 'alternate', title: '歌曲 101', artist: '测试艺人', album: '歌词版本测试', duration: 210, artwork: '', score: 96, compatible: true }] }
      }
      if (kind === 'lyrics' && payload.preferCandidate && payload.candidate?.id === 'alternate') {
        fixture.calls.push({ asset: kind, payload })
        return { text: '[00:00]已切换到指定录音的歌词', format: 'lrc', provider: 'QQ 音乐', selectedVersion: true }
      }
      return original(kind, payload)
    }
  })
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '打开全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const options = page.getByRole('button', { name: '歌曲更多选项', exact: true })
  await options.click()
  await page.getByRole('button', { name: '选择歌曲版本…', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '选择歌曲对应版本', exact: true })
  await expect(picker.getByRole('button', { name: '关闭版本选择' })).toBeFocused()
  await picker.getByRole('button', { name: /歌词版本测试.*QQ 音乐/ }).click()
  await expect(picker).toBeHidden()
  await expect(page.locator('.reference-line.active')).toHaveText('已切换到指定录音的歌词')
  const calls = await page.evaluate(() => (window as any).__miviClient.calls)
  expect(calls.find((call: any) => call.asset === 'lyrics' && call.payload.preferCandidate)?.payload.query.catalogId).toBe('101')
  expect(calls.filter((call: any) => call.action === 'play')).toHaveLength(1)
  expect(calls.filter((call: any) => call.payload?.operation === 'seek')).toHaveLength(0)
  await options.click()
  await page.getByRole('button', { name: '选择歌曲版本…', exact: true }).click()
  await expect(picker).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(picker).toBeHidden()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
})

test('featured artwork is complete and selected collection and artist rows retain rounded stationary edges', async ({ page }) => {
  await clientFixture(page)
  const poster = page.locator('.featured-poster').first(), cover = poster.locator('.official-cover')
  await expect(cover.locator('img')).toHaveCSS('object-fit','contain')
  const art = (await cover.boundingBox())!, copy = (await poster.locator('.poster-copy').boundingBox())!
  expect(copy.y+copy.height).toBeLessThanOrEqual(art.y+art.height+1); expect(copy.y).toBeGreaterThan(art.y+art.height*.5)
  await poster.hover(); await expect(cover).toHaveCSS('transform','none')
  await poster.click(); await page.locator('.song-play').first().dblclick()
  await expect(page.locator('.collection-page .song-entry.current')).toHaveCSS('border-radius','12px')
  await page.getByRole('button', { name: '艺人', exact: true }).click()
  await page.getByRole('button', { name: '打开 资料库艺人', exact: true }).click()
  await page.locator('.artist-top-songs .song-play').first().dblclick()
  await expect(page.locator('.artist-top-songs .song-entry.current')).toHaveCSS('border-radius','16px')
  const row = page.locator('.artist-top-songs .song-play').first(); await row.hover(); await page.mouse.down()
  expect(await row.evaluate(node => getComputedStyle(node).transform)).toBe('none')
  await page.mouse.up()
})

test('single click never starts a list song while double click and Enter play it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await clientFixture(page)
  await page.locator('.featured-poster').first().click()
  const song = page.locator('.song-play').first()
  const row = page.locator('.collection-page .song-entry').first()
  await expect(row).toBeVisible()
  await row.scrollIntoViewIfNeeded()
  const unselected = await row.boundingBox()
  await song.click()
  await expect(page.locator('.collection-page .song-entry:focus-within')).toContainText('歌曲 101')
  await expect(row).toHaveCSS('outline-style', 'none')
  await expect(row).toHaveCSS('box-shadow', 'none')
  expect(await row.boundingBox()).toEqual(unselected)
  expect(await page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.action === 'play').length)).toBe(0)
  await song.dblclick(); await expect(page.locator('.bar-track strong')).toHaveText('歌曲 101')
  await page.keyboard.press('Tab')
  await page.locator('.song-title-main').nth(1).focus()
  await expect(page.locator('.collection-page .song-entry').nth(1)).toHaveCSS('outline-width', '2px')
  await page.keyboard.press('Enter')
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 102')
  await expect(page.locator('.song-table-heading')).toContainText('艺人')
  await expect(page.locator('.song-table-heading')).toContainText('专辑')
})

test('temporary disconnected status preserves cached library and the open playlist', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.sidebar-playlists').getByRole('button',{name:'我的云端歌单',exact:true}).click()
  await expect(page.locator('.collection-intro h1')).toHaveText('我的云端歌单')
  await page.evaluate(() => { const state=(window as any).__miviClient;state.keepCacheScope=true;state.connected=false })
  await page.waitForTimeout(1100)
  await expect(page.locator('.collection-intro h1')).toHaveText('我的云端歌单')
  await expect(page.locator('.sidebar-playlists')).toContainText('我的云端歌单')
  expect(await page.evaluate(async () => { const { readClientCache }=await import('/src/client/localCache.ts' as string); return !!await readClientCache('fixture-account-1','library') })).toBe(true)
})

test('artist links enter their destination immediately before a slow relation request returns', async ({ page }) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  await clientFixture(page)
  await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await page.evaluate(() => { (window as any).__miviClient.relationDelay = 1800 })
  await page.locator('.song-entry').first().locator('.song-artist-cell').click()
  await expect(page.locator('.artist-hero h1')).toHaveText('测试艺人',{timeout:600})
  await expect(page.locator('.artist-home')).toHaveAttribute('aria-busy','true')
  await expect(page.locator('.artist-hero h1')).toHaveText('资料库艺人')
})

test('playback acknowledgment without account metadata cannot erase a synchronized library during artist navigation', async ({ page }) => {
  await clientFixture(page,{libraryCount:205})
  await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await page.getByRole('button',{name:'同步资料库',exact:true}).click()
  await expect(page.locator('.song-list')).toHaveAttribute('data-total','205')
  await page.evaluate(()=>{(window as any).__miviClient.rawPlaybackSnapshots=true})
  await page.locator('.sidebar-playlists').getByRole('button',{name:'我的云端歌单',exact:true}).click()
  await page.locator('.song-play').first().dblclick()
  await page.locator('.song-entry').first().getByRole('button',{name:'打开艺人 测试艺人',exact:true}).click()
  await expect(page.locator('.artist-hero h1')).toHaveText('资料库艺人')
  await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await expect(page.locator('.song-list')).toHaveAttribute('data-total','205')
  const cached=await page.evaluate(async()=>{const {readClientCache}=await import('/src/client/localCache.ts' as string);return (await readClientCache('fixture-account-1','library'))?.data})
  expect(cached.songs).toHaveLength(205);expect(cached.playlists).toHaveLength(3)
  await page.reload();await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await expect(page.locator('.song-list')).toHaveAttribute('data-total','205')
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.some((call:any)=>call.payload?.path==='/v1/me/library/songs'))).toBe(false)
})

test('monochrome song stars write official favorites and failures restore the last confirmed state', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.sidebar-playlists').getByRole('button',{name:'我的云端歌单',exact:true}).click()
  const row=page.locator('.song-entry').first(),star=row.getByRole('button',{name:'收藏 歌曲 101',exact:true})
  await expect(star).toHaveCSS('color','rgb(174, 174, 174)')
  await expect(star.locator('svg')).toHaveAttribute('fill','none')
  await star.click()
  await expect(row.getByRole('button',{name:'取消收藏 歌曲 101',exact:true})).toHaveAttribute('aria-pressed','true')
  expect(await page.evaluate(()=>(window as any).__miviClient.favoriteIds)).toContain('101')
  expect(await page.getByRole('button',{name:'我喜欢的',exact:true}).count()).toBe(0)
  await page.locator('.sidebar-playlists').getByRole('button',{name:'Favourite Songs',exact:true}).click()
  await expect(page.locator('.collection-intro h1')).toHaveText('Favourite Songs')
  await expect(page.locator('.song-play strong')).toContainText(['歌曲 102','歌曲 101'])
  await page.locator('.song-entry').filter({hasText:'歌曲 101'}).getByRole('button',{name:'取消收藏 歌曲 101',exact:true}).click()
  await expect(page.locator('.song-play strong')).toHaveText(['歌曲 102'])
  await page.locator('.sidebar-playlists').getByRole('button',{name:'我的云端歌单',exact:true}).click()
  await page.evaluate(()=>{(window as any).__miviClient.favoriteError=true})
  await page.locator('.song-entry').first().getByRole('button',{name:'收藏 歌曲 101',exact:true}).click()
  await expect(page.locator('.client-toast')).toContainText('收藏更新失败')
  await expect(page.locator('.song-entry').first().getByRole('button',{name:'收藏 歌曲 101',exact:true})).toHaveAttribute('aria-pressed','false')
})

test('song menus append to editable account playlists without using the Favorites system playlist', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.sidebar-playlists').getByRole('button',{name:'我的云端歌单',exact:true}).click()
  await page.locator('.song-more summary').first().click()
  await page.getByRole('button',{name:'加入歌单…',exact:true}).click()
  const picker=page.getByRole('dialog',{name:'加入 Apple Music 歌单',exact:true})
  await expect(picker.getByRole('button',{name:'加入 Favourite Songs',exact:true})).toHaveCount(0)
  await picker.getByRole('button',{name:'加入 我的私人歌单',exact:true}).click()
  await expect(page.locator('.client-toast')).toContainText('已加入 我的私人歌单')
  expect(await page.evaluate(()=>(window as any).__miviClient.playlistAdds)).toEqual([{playlistId:'p.private',id:'101',library:false}])
  await expect(page.locator('.playlist-picker')).toHaveCount(0)
})

test('home hero follows official portrait recommendations and keeps square cards and personal mixes below', async ({ page }) => {
  await clientFixture(page)
  await page.evaluate(()=>{
    const original=window.desktop!.appleClient!
    window.desktop!.appleClient=async(action,payload:any)=>{
      if(action!=='catalog'||payload.path!=='/v1/me/recommendations')return original(action,payload)
      const revision=(window as any).__miviClient.recommendationRevision
      const resource=(id:string,type:string,name:string,personal=false)=>({id,type,attributes:{name,playlistType:personal?'personal-mix':'editorial',artwork:{url:'https://artwork.mivi.test/daily/{w}.jpg'},...(!personal && ['playlists','albums'].includes(type) ? {editorialVideo:{motionTallVideo3x4:{previewFrame:{url:'https://artwork.mivi.test/portrait/{w}x{h}.svg',width:300,height:400}}}} : {}),artistName:'Apple Music'}})
      return {ok:true,data:{data:[{id:'mixes',attributes:{kind:'music-recommendations',title:{stringForDisplay:'固定个人混音'}},relationships:{contents:{data:[resource('pl.fixed','playlists','固定混音',true)]}}},...['playlists','albums','artists','stations'].map((type,index)=>({id:'daily'+index,attributes:{kind:'music-recommendations',title:{stringForDisplay:'今日官方分组'+index}},relationships:{contents:{data:[resource(index===0?'pl.daily':'55'+index,type,'今日推荐 '+revision+'-'+type)]}}}))]}}
    }
  })
  await page.getByRole('button',{name:'刷新 Apple Music 推荐',exact:true}).click()
  await expect(page.locator('button.featured-poster')).toHaveCount(2)
  await expect(page.locator('.featured-poster').first()).toHaveAttribute('aria-label','打开 今日推荐 0-playlists')
  await expect(page.locator('.featured-station')).toHaveCount(0)
  await expect(page.locator('.music-section').filter({hasText:'今日官方分组3'})).toContainText('今日推荐 0-stations')
  await expect(page.locator('.featured-poster').filter({hasText:'固定混音'})).toHaveCount(0)
  await page.evaluate(()=>{(window as any).__miviClient.recommendationRevision=1})
  await page.getByRole('button',{name:'刷新 Apple Music 推荐',exact:true}).click()
  await expect(page.locator('.featured-poster').first()).toHaveAttribute('aria-label','打开 今日推荐 1-playlists')
})

test('official account profile artwork appears in sidebar and settings and survives restart', async ({page})=>{
  await page.addInitScript(()=>{(window as any).__fixtureProfileName='音乐账户'})
  await clientFixture(page,{cached:false})
  await expect(page.locator('.client-account strong')).toHaveText('音乐账户')
  await expect(page.locator('.account-avatar img')).toHaveAttribute('src','https://artwork.mivi.test/account/128x128.jpg')
  await expect.poll(()=>page.locator('.account-avatar img').evaluate((node:HTMLImageElement)=>node.naturalWidth>0)).toBe(true)
  await page.getByRole('button',{name:'账户与设置',exact:true}).click()
  await expect(page.locator('.settings-profile-photo')).toHaveAttribute('src','https://artwork.mivi.test/account/128x128.jpg')
  await page.reload()
  await expect(page.locator('.client-account strong')).toHaveText('音乐账户')
})

test('playlist first page is usable before slow later pages finish and a fresh revisit makes no track request',async({page})=>{
  await clientFixture(page)
  await page.evaluate(()=>{const state=(window as any).__miviClient;state.trackCount=150;state.trackDelay=180;state.trackLaterDelay=1800})
  await page.locator('.sidebar-playlists').getByRole('button',{name:'我的云端歌单',exact:true}).click()
  await expect(page.locator('.collection-page .song-list')).toHaveAttribute('data-total','100',{timeout:1300})
  await expect(page.getByRole('button',{name:'播放 歌曲 101',exact:true})).toBeVisible()
  await expect(page.locator('.collection-page .song-list')).toHaveAttribute('data-total','150')
  const requests=()=>page.evaluate(()=>(window as any).__miviClient.calls.filter((call:any)=>call.payload?.path==='/v1/me/library/playlists/p.library/tracks').length)
  const count=await requests()
  await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await page.locator('.sidebar-playlists').getByRole('button',{name:'我的云端歌单',exact:true}).click()
  await expect(page.locator('.collection-page .song-list')).toHaveAttribute('data-total','150',{timeout:900})
  expect(await requests()).toBe(count)
})

test('album and artist detail cache is shared, persisted and does not refetch fresh content',async({page})=>{
  await clientFixture(page)
  await page.evaluate(async()=>{
    const {loadCollection}=await import('/src/client/collectionCache.ts' as string)
    const media={id:'202',catalogId:'202',key:'album:202',kind:'album',title:'测试专辑',artist:'测试艺人',album:'',artwork:'',duration:0}
    await Promise.all([loadCollection('fixture-account-1',media,'tr'),loadCollection('fixture-account-1',media,'tr'),loadCollection('fixture-account-1',media,'tr')])
  })
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.filter((call:any)=>call.payload?.path==='/v1/catalog/tr/albums/202/tracks').length)).toBe(1)
  const options=await page.evaluate(()=>(window as any).__miviClient.calls.find((call:any)=>call.payload?.path==='/v1/catalog/tr/albums/202/tracks').payload.options)
  expect(options.include).toBeUndefined();expect(options.extend).toBe('artistUrl')
  await page.getByRole('button',{name:'艺人',exact:true}).click()
  await page.getByRole('button',{name:'打开 资料库艺人',exact:true}).click()
  await expect(page.locator('.artist-top-songs .song-entry')).toHaveCount(10)
  await expect(page.locator('.artist-home')).toHaveAttribute('aria-busy','false')
  await page.reload()
  await page.evaluate(()=>{(window as any).__miviClient.artistDelay['303']=2500})
  await page.getByRole('button',{name:'艺人',exact:true}).click()
  await page.getByRole('button',{name:'打开 资料库艺人',exact:true}).click()
  await expect(page.locator('.artist-top-songs .song-entry')).toHaveCount(10,{timeout:1000})
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.some((call:any)=>call.payload?.path==='/v1/catalog/tr/artists/303'&&call.payload.options.views))).toBe(false)
})

test('song selection resets its clock immediately and passes a bounded context before a delayed audio acknowledgment',async({page})=>{
  await clientFixture(page,{libraryCount:205})
  await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await page.locator('.song-play').first().dblclick()
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 1')
  await page.evaluate(()=>{(window as any).__miviClient.playDelay=1500})
  await page.locator('.song-play').nth(1).dblclick()
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 2',{timeout:500})
  expect(Number(await page.locator('.bar-progress input').inputValue())).toBeLessThan(.1)
  const request=await page.evaluate(()=>(window as any).__miviClient.calls.filter((call:any)=>call.action==='play').at(-1).payload)
  expect(request.context.length).toBeLessThanOrEqual(24);expect(request.context).toContain('2')
  await expect(page.locator('.bar-play .spin')).toBeVisible()
  await expect(page.locator('.bar-play .spin')).toHaveCount(0,{timeout:3000})
})

test('a failed latest selection restores the confirmed song clock and queue',async({page})=>{
  await clientFixture(page)
  await page.getByRole('button',{name:'歌曲',exact:true}).click()
  await page.locator('.song-play').first().dblclick()
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 1')
  await page.evaluate(()=>{const state=(window as any).__miviClient;state.playDelay=120;state.playError=true})
  await page.locator('.song-play').nth(1).dblclick()
  await expect(page.locator('.client-toast')).toContainText('播放失败')
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 1')
  await page.getByRole('button',{name:'播放队列',exact:true}).click()
  await expect(page.locator('.client-queue .queue-entry')).toHaveCount(3)
})

test('playlist hover prefetch is bounded to its first page and opening continues the remaining tracks',async({page})=>{
  await clientFixture(page)
  await page.evaluate(()=>{const state=(window as any).__miviClient;state.trackCount=250;state.trackDelay=80;state.trackLaterDelay=100})
  const playlist=page.locator('.sidebar-playlists').getByRole('button',{name:'我的云端歌单',exact:true})
  await playlist.hover()
  await expect.poll(()=>page.evaluate(()=>(window as any).__miviClient.calls.filter((call:any)=>call.payload?.path==='/v1/me/library/playlists/p.library/tracks').length)).toBe(1)
  await page.waitForTimeout(250)
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.some((call:any)=>call.payload?.path==='/v1/me/library/playlists/p.library/tracks'&&Number(call.payload.options.offset)>0))).toBe(false)
  await playlist.click()
  await expect(page.locator('.collection-page .song-list')).toHaveAttribute('data-total','250')
})

test('starting an album never searches lyrics for the album title before its real song arrives',async({page})=>{
  await clientFixture(page)
  await page.getByRole('button',{name:'新发现',exact:true}).click()
  await page.getByRole('button',{name:'打开 新的专辑',exact:true}).click()
  await expect(page.locator('.collection-start')).toBeEnabled()
  await page.evaluate(()=>{(window as any).__miviClient.playDelay=1100})
  await page.locator('.collection-start').click()
  await page.waitForTimeout(200)
  expect(await page.evaluate(()=>(window as any).__miviClient.calls.some((call:any)=>call.asset==='lyrics'&&call.payload.query.title==='新的专辑'))).toBe(false)
  await expect.poll(()=>page.evaluate(()=>(window as any).__miviClient.calls.some((call:any)=>call.asset==='lyrics'&&call.payload.query.title==='歌曲 901'))).toBe(true)
})

test('playlist thumbnails stay opaque and selected capsules hug their labels across visits', async ({ page }) => {
  await clientFixture(page)
  const home = page.getByRole('button', { name: '主页', exact: true })
  const playlist = page.locator('.sidebar-playlists button').first()
  for (const target of [home, playlist]) {
    await target.click()
    await expect(target).toHaveAttribute('aria-current', 'page')
    await expect.poll(() => target.evaluate(node => {
      const style = getComputedStyle(node)
      return parseFloat(style.borderTopLeftRadius) >= node.clientHeight / 2 &&
        node.clientWidth < node.parentElement!.clientWidth - 25 && style.boxShadow !== 'none'
    })).toBe(true)
    await expect(playlist.locator('.official-cover')).toHaveCSS('opacity', '1')
  }
  await page.getByRole('button', { name: '所有播放列表' }).click()
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-phase', 'idle')
  await expect(page.locator('.music-card').first()).toHaveCSS('opacity', '1')
  await expect(page.locator('.music-card .official-cover').first()).toHaveCSS('opacity', '1')
  await expect(page.locator('.client-page')).toHaveCSS('filter', 'none')
})

test('auto-hide keeps a working rail, reopens on hover, and never takes focus from search', async ({page}) => {
  await clientFixture(page)
  const toggle = page.getByRole('button', { name: '收起或展开侧栏' })
  const rail = page.locator('.music-sidebar')
  await page.getByRole('button', { name: '新发现', exact: true }).click()
  await page.mouse.move(700, 220)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(rail).toHaveCSS('width', '80px')
  const x = (await page.locator('.client-main').boundingBox())!.x
  await rail.hover()
  await expect(page.locator('.music-client')).toHaveAttribute('data-sidebar-floating', 'true')
  await expect(page.locator('.sidebar-playlists button').first()).toBeVisible()
  expect((await page.locator('.client-main').boundingBox())!.x).toBe(x)
  const search = page.getByRole('combobox', { name: '搜索 Apple Music' })
  await search.focus()
  await page.mouse.move(700, 240)
  await page.waitForTimeout(550)
  await expect(search).toBeFocused()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await page.locator('.client-topbar').click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Control+k')
  await expect(search).toBeFocused()
})

test('iPad layout reuses playback, karaoke and lyric seek, and persists across relaunch', async ({page}) => {
  await clientFixture(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('歌曲').click()
  await page.locator('.song-title-main').first().dblclick()
  await button('全屏歌词').click()
  await page.locator('.lyrics-karaoke-button').click()
  await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-active', 'true')
  const token = await page.evaluate(() => (window as any).__miviClient.karaoke.token)
  await button('歌曲更多选项').click()
  await page.getByRole('radio', {name:'iPad',exact:true}).click()
  await button('关闭歌词选项').click()
  await expect(page.locator('.ipad-player')).toHaveAttribute('data-vertical','false')
  await expect(page.locator('.amll-lyrics')).toHaveAttribute('data-highlight', 'false')
  await expect(page.locator('.reference-seek')).toHaveCount(1)
  await expect(page.locator('.lyrics-karaoke-button')).toHaveAttribute('aria-pressed','true')
  expect(await page.evaluate(() => (window as any).__miviClient.karaoke.token)).toBe(token)
  await button('第三句完整歌词').click()
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.calls.some((call:any) => call.payload?.operation === 'seek' && call.payload.value === 12))).toBe(true)
  await button('AirPlay 输出设备').click()
  await expect(page.getByRole('dialog',{name:'AirPlay 输出'})).toBeInViewport()
  await button('关闭 AirPlay').click()
  await button('随机播放').click()
  await expect(button('随机播放')).toHaveAttribute('aria-pressed','true')
  await button('循环模式：关闭').click()
  await expect(button('循环模式：列表循环')).toBeVisible()
  await button('关闭 K 歌，恢复原声').click()
  await page.reload()
  await button('全屏歌词').click()
  await expect(page.locator('.ipad-player')).toBeVisible()
  await button('歌曲更多选项').click()
  await page.getByRole('radio',{name:'macOS', exact:true}).click()
  await expect(page.locator('.reference-record')).toBeVisible()
  await expect(page.locator('.ipad-player')).toHaveCount(0)
})

test('iPad controls stay inside the window in both orientations with lyrics on and off', async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await clientFixture(page)
  await page.locator('.client-account').click()
  await page.getByRole('radio',{name:'iPad'}).click()
  await page.getByRole('button',{name:'关闭设置'}).click()
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button',{name:'全屏歌词',exact:true}).click()
  for (const [width,height] of [[800,580],[820,1050],[1366,768]]) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('.ipad-player')).toHaveAttribute('data-vertical', String(width < height))
    for (const name of ['隐藏歌词','显示歌词']) {
      await expect(page.locator('.ipad-tools')).toBeInViewport({ratio:1})
      await expect(page.locator('.ipad-info')).toBeInViewport({ratio:1})
      await expect(page.locator('.ipad-player .reference-artwork')).toBeInViewport({ratio:.99})
      await expect(page.locator('.reference-seek')).toHaveCount(1)
      await page.getByRole('button',{name,exact:true}).click()
    }
  }
  await page.getByRole('button',{name:'播放队列',exact:true}).click()
  await expect(page.locator('.client-queue')).toBeVisible()
})

test('iPad seek advances once per clock, holds a scrub preview and stops with playback', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad' })))
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const ipad = page.locator('.ipad-player')
  const seek = ipad.getByRole('slider', { name: '播放进度' })
  const samples = await seek.evaluate(async (input: HTMLInputElement) => {
    const snapshots: { time: number; width: number; height: number }[] = []
    const fill = input.parentElement!.querySelector('.ipad-slider-fill')!
    const start = performance.now()
    while (performance.now() - start < 250) {
      await new Promise(requestAnimationFrame)
      const { width, height } = fill.getBoundingClientRect()
      snapshots.push({ time: input.valueAsNumber, width, height })
    }
    return snapshots
  })
  expect(samples.at(-1)!.time - samples[0].time).toBeGreaterThan(.1)
  expect(samples.at(-1)!.time - samples[0].time).toBeLessThan(1.8)
  samples.slice(1).forEach((sample, index) => {
    expect(sample.width).toBeGreaterThanOrEqual(samples[index].width - .02)
    expect(sample.height).toBe(samples[index].height)
  })

  const bounds = (await seek.boundingBox())!
  const y = bounds.y + bounds.height / 2
  await page.mouse.move(bounds.x + bounds.width * .5, y)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * .7, y)
  await expect.poll(async () => Number(await seek.inputValue())).toBeCloseTo(147, 0)
  const numberOfSeeks = () => page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.payload?.operation === 'seek').length)
  await expect.poll(numberOfSeeks).toBe(0)
  await page.waitForTimeout(140)
  expect(Number(await seek.inputValue())).toBeCloseTo(147, 0)
  await page.mouse.up()
  await expect.poll(numberOfSeeks).toBe(1)
  await ipad.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(ipad).toHaveAttribute('data-playing', 'false')
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.playing)).toBe(false)
  const paused = await seek.inputValue()
  await page.waitForTimeout(240)
  expect(Number(await seek.inputValue())).toBeCloseTo(Number(paused), 0)
})

test('iPad volume stays under the pointer while playing and ignores playback data from volume acknowledgments', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad' })))
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const ipad = page.locator('.ipad-player')
  const volume = ipad.getByRole('slider', { name: '音量' })
  const seek = ipad.getByRole('slider', { name: '播放进度' })
  await page.evaluate(() => { (window as any).__miviClient.volumeSnapshotOffset = 20 })
  const commands = () => page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.payload?.operation === 'volume').map((call: any) => call.payload.value))
  const before = (await commands()).length
  const start = Number(await seek.inputValue())
  const bounds = (await volume.boundingBox())!
  const y = bounds.y + bounds.height / 2
  await page.mouse.move(bounds.x + bounds.width * .2, y)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * .75, y, { steps: 30 })
  await expect(volume).toHaveAttribute('aria-valuetext', '75%')
  await page.mouse.up()
  await expect.poll(async () => (await commands()).at(-1)).toBe(.75)
  expect((await commands()).length - before).toBeLessThan(19)
  expect(Number(await seek.inputValue()) - start).toBeLessThan(4)
  await volume.press('ArrowDown')
  await expect(volume).toHaveAttribute('aria-valuetext', '70%')
  await expect.poll(async () => (await commands()).at(-1)).toBe(.7)
})

test('iPad touch scrubbing cancels cleanly and seeks only once on release', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad' })))
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const seek = page.locator('.ipad-player').getByRole('slider', { name: '播放进度' })
  const bounds = (await seek.boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const gesture = async (end: 'touchEnd' | 'touchCancel', fraction: number) => {
    const point = (at: number) => [{ x: bounds.x + bounds.width * at, y: bounds.y + bounds.height / 2, id: 1 }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(.25) })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(fraction) })
    await cdp.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] })
  }
  const calls = () => page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.payload?.operation === 'seek').map((call: any) => call.payload.value))
  try {
    await gesture('touchCancel', .62)
    expect(await calls()).toEqual([])
    expect(Number(await seek.inputValue())).toBeLessThan(30)
    await gesture('touchEnd', .55)
    await expect.poll(calls).toHaveLength(1)
    expect((await calls())[0]).toBeCloseTo(115.5, 0)
  } finally {
    await cdp.detach()
  }
})

test('iPad pause scales artwork and its edge together and quick resume settles at full size', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad' })))
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const ipad = page.locator('.ipad-player')
  const cover = ipad.locator('.reference-artwork')
  const full = (await cover.boundingBox())!
  await ipad.getByRole('button', { name: '暂停', exact: true }).click()
  await expect.poll(async () => (await cover.boundingBox())!.width / full.width).toBeCloseTo(.75, 2)
  const paused = (await cover.boundingBox())!
  const image = (await cover.locator('img').boundingBox())!
  expect(image.width).toBeCloseTo(paused.width, 1)
  expect(image.x).toBeCloseTo(paused.x, 1)
  const resume = ipad.getByRole('button', { name: '播放', exact: true })
  await resume.click()
  await ipad.getByRole('button', { name: '暂停', exact: true }).click()
  await resume.click()
  await expect.poll(async () => (await cover.boundingBox())!.width / full.width).toBeCloseTo(1, 2)
})

test('iPad reference layout aligns the cover and seek, shares the volume material and docks tools at the right edge', async ({ page }) => {
  await page.setViewportSize({ width: 1472, height: 1020 })
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad' })))
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const ipad = page.locator('.ipad-player')
  const cover = (await ipad.locator('.reference-artwork').boundingBox())!
  const seek = (await ipad.getByRole('slider', { name: '播放进度' }).boundingBox())!
  const volume = (await ipad.getByRole('slider', { name: '音量' }).boundingBox())!
  const tools = (await ipad.locator('.ipad-tools').boundingBox())!
  const lyric = (await ipad.getByRole('button', { name: '第一句完整歌词', exact: true }).boundingBox())!
  expect(cover.width / 1472).toBeCloseTo(.29, 2)
  expect(cover.y / 1020).toBeCloseTo(.17, 2)
  expect(seek.x).toBeCloseTo(cover.x, 0)
  expect(seek.width).toBeCloseTo(cover.width, 0)
  expect(volume.y).toBeGreaterThan(seek.y)
  expect(tools.x + tools.width).toBeGreaterThan(1440)
  expect(tools.y).toBeGreaterThan(930)
  expect((lyric.y + lyric.height / 2) / 1020).toBeCloseTo(.38, 1)
  const materials = await ipad.locator('.ipad-slider-rail').evaluateAll(nodes => nodes.map(node => ({
    backed: getComputedStyle(node).backgroundColor,
    fill: getComputedStyle(node.firstElementChild!).backgroundColor,
  })))
  expect(materials).toHaveLength(2)
  expect(materials[0]).toEqual(materials[1])
  await expect(ipad.locator('.ipad-tools')).toHaveCSS('backdrop-filter', 'blur(14px) saturate(1.2)')
  await page.mouse.move(1090, 445)
  await page.mouse.wheel(0, 130)
  await expect(ipad.locator('.amll-lyric-player')).toHaveAttribute('data-browsing', '')
  await expect(ipad.getByRole('button', { name: '第二句完整歌词', exact: true })).toHaveCSS('filter', /^(none|blur\(0px\))$/)
})

test('three immersive artwork settings apply independently to artist, album and playlist details and persist', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await clientFixture(page)
  const main = page.locator('.client-main')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const hero = main.locator('.detail-hero')
  const settings = page.getByRole('group', { name: '沉浸式封面' })
  const toggle = async (label: string, enabled: boolean) => {
    await click('账户与设置')
    await expect(settings.getByRole('checkbox')).toHaveCount(3)
    await settings.getByRole('checkbox', { name: label, exact: true }).setChecked(enabled)
    await click('关闭设置')
  }
  await click('艺人')
  await click('打开 资料库艺人')
  await expect(main).toHaveAttribute('data-immersive', 'artist')
  await expect(hero.locator('.artist-start')).toHaveCSS('color', 'rgb(25, 25, 25)')
  await expect(hero.locator('h1')).toHaveText('资料库艺人')
  await toggle('歌手主页', false)
  await expect(main.locator('.artist-portrait')).toHaveCSS('border-radius', '50%')
  await expect(main).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await page.locator('.artist-latest button').click()
  await expect(main).toHaveAttribute('data-immersive', 'album')
  await expect(hero.locator('.collection-curator')).toBeVisible()
  await expect(main.locator('.detail-track-number').first()).toBeVisible()
  await toggle('专辑封面', false)
  await expect(main.locator('.reference-collection-header')).toBeVisible()
  await click('所有播放列表')
  await main.getByRole('button', { name: '我的云端歌单', exact: true }).click()
  await expect(main).toHaveAttribute('data-immersive', 'playlist')
  await expect(hero.locator('.detail-actions > button')).toHaveCount(3)
  await page.getByLabel('歌单更多操作', {exact:true}).click()
  await click('加入播放队列')
  await click('播放队列')
  await expect(page.locator('.queue-entry')).toHaveCount(3)
  await click('关闭队列')
  await toggle('歌单封面', false)
  await expect(hero).toHaveCount(0)
  await toggle('歌手主页', true)
  await expect(hero).toHaveCount(0)
  await page.reload()
  await click('账户与设置')
  await expect(settings.getByRole('checkbox',{name:'歌手主页'})).toBeChecked()
  await expect(settings.getByRole('checkbox',{name:'专辑封面'})).not.toBeChecked()
  await expect(settings.getByRole('checkbox',{name:'歌单封面'})).not.toBeChecked()
})

test('immersive details keep accessible tools and track actions on short and portrait screens', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  await clientFixture(page)
  await page.locator('.sidebar-playlists button').first().click()
  await expect(page.locator('.detail-hero')).toBeVisible()
  const row = page.locator('.collection-page .song-entry').first()
  for (const [width, height] of [[800,580],[520,820],[1440,940]]) {
    await page.setViewportSize({width,height})
    await expect(page.locator('.detail-actions')).toBeInViewport({ratio:1})
    await expect(page.locator('.detail-tools')).toBeInViewport({ratio:1})
    await expect.poll(() => page.locator('.client-scroll').evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThan(2)
    const bounds = (await row.boundingBox())!
    const favorite = (await row.locator('.song-favorite').boundingBox())!
    const more = (await row.locator('.song-more > summary').boundingBox())!
    expect(favorite.x - bounds.x).toBeGreaterThanOrEqual(10)
    expect(bounds.x + bounds.width - more.x - more.width).toBeCloseTo(favorite.x - bounds.x, 0)
    expect(favorite.y + favorite.height / 2).toBeCloseTo(more.y + more.height / 2, 0)
  }
  await page.locator('.song-title-main').first().dblclick()
  await expect(page.locator('.bar-track strong')).toHaveText('歌曲 101')
})

test('cached Apple line lyrics stay in place when word display changes or cover metadata arrives', async ({ page }) => {
  await clientFixture(page)
  await page.evaluate(async () => {
    const { storeMedia } = await import('/src/library.ts' as string)
    const original = window.desktop!.mediaAssets!
    const state = (window as any).__miviClient
    window.desktop!.mediaAssets = async (kind, request) => {
      if (kind !== 'cover') return original(kind, request)
      await new Promise<void>(resolve => { state.releaseCover = resolve })
      return { provider: 'Apple Music', text: '[00:00]封面请求里的歌词' }
    }
    await storeMedia({
      id: 'system:测试艺人|歌曲 101', lyricsCredit: 'Apple Music · 同步歌词', lyricPolicy: 'priority-v1:apple,amll,qq,netease,lrclib',
      lyricParserVersion: 4, lyricMatchVersion: 2, lyricCatalogId: '101',
      lyrics: [{ text: '只有整句的缓存', start: 0, end: 8 }], lyricText: '[00:00.00]只有整句的缓存',
    })
  })
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  const player = page.locator('.reference-player')
  const line = player.getByRole('button', { name: '只有整句的缓存', exact: true })
  await expect(line).toBeVisible()
  await player.getByRole('button', { name: '歌曲更多选项' }).click()
  const menu = page.getByRole('dialog', { name: '歌词选项' })
  await expect(menu.getByText('当前仅有逐句歌词')).toBeVisible()
  const toggle = menu.getByRole('checkbox', { name: '逐字歌词' })
  await toggle.uncheck()
  await toggle.check()
  await page.evaluate(() => (window as any).__miviClient.releaseCover())
  await expect(line).toBeVisible()
  expect(await page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.asset === 'lyrics'))).toHaveLength(0)
})

test('Space pauses with focus on a song or lyric and a held key does not toggle again', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  const transport = page.locator('.bar-play')
  await expect(transport).toHaveAttribute('aria-label', '暂停')
  await page.keyboard.down('Space')
  await expect(transport).toHaveAttribute('aria-label', '播放')
  await page.keyboard.down('Space')
  await expect(transport).toHaveAttribute('aria-label', '播放')
  await page.keyboard.up('Space')
  await page.keyboard.press('Space')
  await expect(transport).toHaveAttribute('aria-label', '暂停')

  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  const player = page.locator('.reference-player')
  const line = player.getByRole('button', { name: '第二句完整歌词', exact: true })
  await line.focus()
  await page.keyboard.press('Space')
  await expect(transport).toHaveAttribute('aria-label', '播放')
  const operations = await page.evaluate(() => (window as any).__miviClient.calls.map((call: any) => call.payload?.operation).filter(Boolean))
  expect(operations.filter((operation: string) => operation === 'pause')).toHaveLength(2)
  expect(operations).not.toContain('seek')
})

test('one word lyric switch works in macOS and iPad and preserves the old setting', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'macos', ipadHighlight: false }))
    document.addEventListener('DOMContentLoaded', () => {
      (window as any).__miviClient.lyricText = '[00:00.00]<00:00.00>光<00:00.26>影<00:01.80>移<00:02.06>动<00:03.60>\n[00:04.00]普通整句\n[00:08.00]下一行'
    })
  })
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const player = page.locator('.reference-player')
  const more = player.getByRole('button', { name: '歌曲更多选项' })
  await expect(player).toHaveAttribute('data-layout', 'macos')
  await expect(player.locator('.reference-scroll')).toBeVisible()
  await more.click()
  const menu = page.locator('.client-lyrics-menu[data-open=true]')
  const toggle = menu.getByRole('checkbox', { name: '逐字歌词' })
  await expect(toggle).not.toBeChecked()
  await toggle.check()
  const timed = player.getByRole('button', { name: '光影移动', exact: true })
  const plain = player.getByRole('button', { name: '普通整句', exact: true })
  await expect(timed).toHaveAttribute('data-word-timed', 'true')
  await expect(plain).toHaveAttribute('data-word-timed', 'false')
  await expect.poll(() => timed.evaluate(row => row.getAnimations({ subtree: true })
    .some(animation => animation.id.startsWith('fade-word-')))).toBe(true)
  await menu.getByRole('radio', { name: 'iPad' }).click()
  await expect(player).toHaveAttribute('data-layout', 'ipad')
  await expect(toggle).toBeChecked()
  await expect(timed).toHaveAttribute('data-word-timed', 'true')
  await toggle.uncheck()
  await expect(player.locator('.amll-lyrics')).toHaveAttribute('data-highlight', 'false')
  await menu.getByRole('radio', { name: 'macOS' }).click()
  await expect(player).toHaveAttribute('data-layout', 'macos')
  await expect(player.locator('.reference-scroll')).toBeVisible()
  await expect(toggle).not.toBeChecked()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('sequoia.preferences') || '{}').wordLyrics)).toBe(false)
})

test('iPad shows immediate playback intent, timed highlights and distance blur', async ({page}) => {
  await page.addInitScript(()=>{
    localStorage.setItem('sequoia.preferences',JSON.stringify({playerLayout:'ipad'}))
    document.addEventListener('DOMContentLoaded',()=>{
      const state=(window as any).__miviClient
      state.lyricText='<tt xmlns="http://www.w3.org/ns/ttml"><body><div>'+Array.from({length:11},(_,i)=>`<p begin="${i*4}s" end="${i*4+4}s"><span begin="${i*4}s" end="${i*4+1}s">测试</span><span begin="${i*4+1}s" end="${i*4+4}s">第${i}行</span></p>`).join('')+'</div></body></tt>'
      const original=window.desktop!.appleClient!
      window.desktop!.appleClient=async(action,payload:any)=>{
        if(payload?.operation==='pause') await new Promise(r=>setTimeout(r,900))
        return original(action,payload)
      }
    })
  })
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.locator('.bar-tools [aria-label="全屏歌词"]').click()
  await page.locator('.ipad-player [aria-label="暂停"]').click()
  await expect(page.locator('.ipad-player [aria-label="播放"]')).toBeVisible({timeout:400})
  const renderer = page.locator('.ipad-player .amll-lyric-player')
  await expect(renderer).toBeVisible()
  await expect.poll(() => renderer.evaluate(el => {
    const ids = el.getAnimations({ subtree: true }).map(animation => animation.id)
    return ids.some(id => id.startsWith('fade-word-')) && ids.some(id => id.includes('float'))
  })).toBe(true)
  await expect(page.locator('.ipad-info .reference-more')).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
  await page.waitForTimeout(1100)
  await page.getByRole('button',{name:'测试第4行'}).click()
  await page.waitForTimeout(1100)
  const blur = () => renderer.evaluate(node => Math.max(...Array.from(node.querySelectorAll('[role=button]'),
    el => parseFloat(getComputedStyle(el).filter.slice(5)) || 0)))
  await expect.poll(blur).toBeGreaterThan(0)
  expect(await blur()).toBeLessThanOrEqual(5)
  await page.locator('.ipad-info .reference-more').click()
  await page.getByRole('checkbox',{name:'逐字歌词'}).uncheck()
  await expect(page.locator('.amll-lyrics')).toHaveAttribute('data-highlight', 'false')
  await expect(renderer.locator('[role=button]')).toHaveCount(11)
  expect(await renderer.evaluate(node => node.getAnimations({ subtree: true }).some(animation => animation.id.startsWith('fade-word-')))).toBe(false)
  await page.keyboard.press('Escape')
  await renderer.hover({ position: { x: 70, y: 220 } })
  await page.mouse.wheel(0, 170)
  const follow = page.getByRole('button', { name: '回到当前歌词', exact: true })
  await expect(follow).toBeVisible()
  await follow.click()
  await expect(follow).toBeHidden()
})

test('iPad AMLL sweep follows short cues, held cues and rests while keeping the press and seek springs', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad' }))
    document.addEventListener('DOMContentLoaded', () => {
      const state = (window as any).__miviClient
      state.lyricText = '<tt xmlns="http://www.w3.org/ns/ttml"><body><div>'
        + '<p begin="0s" end="4s"><span begin="0s" dur="180ms">光</span><span begin=".18s" end="1.6s">影</span><span begin="2s" dur="180ms">移</span><span begin="2.18s">动</span></p>'
        + '<p begin="4s" end="9s"><span begin="4s" end="9s">第二行测试文字</span></p>'
        + '<p begin="9s" end="15s"><span begin="9s" end="15s">第三行测试文字</span></p>'
        + '</div></body></tt>'
    })
  })
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const ipad = page.locator('.ipad-player')
  const first = ipad.getByRole('button', { name: '光影移动', exact: true })
  const second = ipad.getByRole('button', { name: '第二行测试文字', exact: true })
  const rhythm = await first.evaluate(row => {
    const masks = row.getAnimations({ subtree: true }).flatMap(animation => {
      if (!animation.id.startsWith('fade-word-') || !(animation.effect instanceof KeyframeEffect)) return []
      const frames = animation.effect.getKeyframes()
      const duration = Number(animation.effect.getTiming().duration)
      return [(ms: number) => {
        const offset = ms / duration
        const before = frames.findLast(frame => frame.computedOffset <= offset)
        const after = frames.find(frame => frame.computedOffset > offset)
        if (!before || !after) return Number.NaN
        const progress = (offset - before.computedOffset) / (after.computedOffset - before.computedOffset)
        const left = parseFloat(String(before.maskPosition)), right = parseFloat(String(after.maskPosition))
        return left + (right - left) * progress
      }]
    })
    const distance = (start: number, end: number) => Math.max(...masks.map(position => Math.abs(position(end) - position(start))))
    const float = row.getAnimations({ subtree: true }).find(animation =>
      animation.id === 'float-word' && animation.effect instanceof KeyframeEffect && animation.effect.target?.textContent === '移')
    return {
      first: distance(70, 110), held: distance(700, 740), rest: distance(1610, 1990),
      afterRest: distance(2040, 2080), floatDelay: float?.effect?.getTiming().delay,
    }
  })
  expect(rhythm.held).toBeGreaterThan(.1)
  expect(rhythm.first).toBeGreaterThan(rhythm.held * 3)
  expect(rhythm.rest).toBeLessThan(.01)
  expect(rhythm.afterRest).toBeGreaterThan(rhythm.held * 3)
  expect(rhythm.floatDelay).toBe(2000)

  const scale = () => second.locator('.FmKaba_lyricLine').evaluate(node => Number(getComputedStyle(node).scale))
  await ipad.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(ipad).toHaveAttribute('data-playing', 'false')
  expect(await scale()).toBe(1)
  const rect = (await second.boundingBox())!
  await page.mouse.move(rect.x + rect.width / 3, rect.y + rect.height / 2)
  await page.mouse.down()
  await expect.poll(scale).toBeLessThan(.98)
  await second.evaluate(row => {
    row.addEventListener('pointerup', () => {
      const text = row.querySelector('.FmKaba_lyricLine')!
      const next = row.parentElement!.querySelector('[aria-label="第三行测试文字"]')!
      const samples: { y: number; nextY: number; scale: number }[] = []
      const start = performance.now()
      const sample = (now: number) => {
        samples.push({ y: row.getBoundingClientRect().y, nextY: next.getBoundingClientRect().y, scale: Number(getComputedStyle(text).scale) })
        if (now - start < 1100) requestAnimationFrame(sample)
        else (window as any).__ipadLyricReleaseSamples = samples
      }
      sample(start)
    }, { once: true })
  })
  await page.mouse.up()
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.payload?.operation === 'seek').map((call: any) => call.payload.value))).toEqual([4])
  const samples = await page.waitForFunction(() => (window as any).__ipadLyricReleaseSamples).then(handle => handle.jsonValue()) as { y: number; nextY: number; scale: number }[]
  expect(Math.max(...samples.map(sample => sample.scale))).toBeGreaterThan(1)
  expect(samples[0].y - samples.at(-1)!.y).toBeGreaterThan(15)
  const initialSpacing = samples[0].nextY - samples[0].y
  expect(Math.max(...samples.map(sample => Math.abs(sample.nextY - sample.y - initialSpacing)))).toBeGreaterThan(2)
  expect(Math.min(...samples.map(sample => sample.y))).toBeLessThan(samples.at(-1)!.y - .2)
  expect(await scale()).toBe(1)
})

test('iPad native mask follows enhanced LRC cues and leaves untimed rows as whole lines', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad' }))
    document.addEventListener('DOMContentLoaded', () => {
      (window as any).__miviClient.lyricText = '[00:00.00]<00:00.00>光<00:00.21>影<00:01.85>移<00:02.08>动<00:03.20>\n[00:04.00]Light flows over quiet water\n[00:08.00]The morning grows clear'
    })
  })
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const ipad = page.locator('.ipad-player')
  const timed = ipad.getByRole('button', { name: '光影移动', exact: true })
  await expect.poll(() => timed.evaluate(row => row.getAnimations({ subtree: true }).flatMap(animation => {
    if (!['float-word', 'emphasize-word-float'].includes(animation.id) || !(animation.effect instanceof KeyframeEffect)) return []
    return [Number(animation.effect.getTiming().delay)]
  }).sort((a, b) => a - b).filter((delay, index, delays) => delay !== delays[index - 1]))).toEqual([0, 210, 1850, 2080])
  const plain = ipad.getByRole('button', { name: 'Light flows over quiet water', exact: true })
  await expect(plain).toHaveAttribute('data-word-timed', 'false')
  await plain.click()
  const plainWord = plain.locator('[data-amll-role=main] .FmKaba_emphasizeWrapper > span').first()
  await expect(plainWord).toHaveCSS('mask-image', 'none')
  await expect(plainWord).toHaveCSS('transform', 'none')
})

test('iPad native mask keeps running through a playback status correction', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad' }))
    document.addEventListener('DOMContentLoaded', () => {
      const state = (window as any).__miviClient
      state.lyricText = '[00:00.00]<00:00.00>Light <00:01.30>flows <00:02.70>over <00:03.90>quiet <00:05.80>water<00:09.00>\n[00:16.00]The morning grows clear'
      const original = window.desktop!.appleClient!
      let started = 0
      window.desktop!.appleClient = async (action, payload) => {
        const result = await original(action, payload)
        if (action === 'play') started = performance.now()
        if ((action === 'status' || action === 'play') && started && result?.data?.playing) {
          result.data.position = (performance.now() - started) / 1000 + (state.lyricClockSkew || 0)
          if (action === 'status' && state.lyricClockSkew) state.lyricClockCorrectionSeen = true
        }
        return result
      }
    })
  })
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  const line = page.getByRole('button', { name: 'Light flows over quiet water', exact: true })
  await expect.poll(() => line.evaluate(row => row.getAnimations({ subtree: true })
    .some(animation => animation.id.startsWith('fade-word-') && animation.playState === 'running'))).toBe(true)
  const recorded = await line.evaluate(async row => {
    const mask = row.getAnimations({ subtree: true }).find(animation => animation.id.startsWith('fade-word-'))!
    const state = (window as any).__miviClient
    state.lyricClockSkew = .25
    const frames: { wall: number; time: number }[] = []
    const started = performance.now()
    while (performance.now() - started < 1800) {
      await new Promise(requestAnimationFrame)
      frames.push({ wall: performance.now(), time: Number(mask.currentTime) })
    }
    return { correctionSeen: state.lyricClockCorrectionSeen, frames }
  })
  expect(recorded.correctionSeen).toBe(true)
  const jumps = recorded.frames.slice(1).map((sample, index) => {
    const previous = recorded.frames[index]
    return Math.abs((sample.time - previous.time) - (sample.wall - previous.wall))
  })
  expect(recorded.frames.at(-1)!.time - recorded.frames[0].time).toBeGreaterThan(1200)
  expect(Math.max(...jumps)).toBeLessThan(90)
})

test('iPad Romanization sits below the microphone and below timed and plain lyrics', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad', motion: false }))
    document.addEventListener('DOMContentLoaded', () => {
      (window as any).__miviClient.lyricText = '<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p begin="0s" end="120s"><span begin="0s" end="60s">明天</span><span begin="60s" end="120s">會落雨</span></p></div></body></tt>'
      const original = window.desktop!.appleClient!
      window.desktop!.appleClient = async (action, payload) => {
        const response = await original(action, payload)
        if (response.data?.item) response.data.item.genre = 'Cantopop/HK-Pop'
        return response
      }
    })
  })
  await page.setViewportSize({ width: 800, height: 580 })
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.locator('.bar-tools [aria-label="全屏歌词"]').click()
  const toggle = page.getByRole('button', { name: '罗马音标注' })
  const mic = page.locator('.reference-karaoke-slot')
  await expect(toggle).toBeInViewport({ ratio: 1 })
  const micBox = (await mic.boundingBox())!
  const toggleBox = (await toggle.boundingBox())!
  expect(toggleBox.y).toBeGreaterThan(micBox.y + micBox.height)
  expect(toggleBox.width).toBe(toggleBox.height)
  await toggle.click()
  await page.mouse.move(10, 100)
  const sharedGlass = await page.locator('.lyric-glass-control').evaluateAll(elements => elements.map(element => {
    const style = getComputedStyle(element)
    const reflection = getComputedStyle(element, '::before')
    const rim = getComputedStyle(element, '::after')
    return { background: style.backgroundColor, filter: style.backdropFilter, border: style.border, radius: style.borderRadius, shadow: style.boxShadow, reflectionOpacity: reflection.opacity, rimShadow: rim.boxShadow }
  }))
  expect(sharedGlass).toHaveLength(2)
  expect(sharedGlass[0]).toEqual(sharedGlass[1])
  expect(sharedGlass[1].background).toBe('rgba(0, 0, 0, 0)')
  const reading = page.locator('[data-amll-role=romanization]').filter({ hasText: 'ming4 tin1 wui5 lok6 jyu5' })
  await expect(reading).toBeVisible()
  const hierarchy = await reading.evaluate(node => {
    const original = node.parentElement!.querySelector('[data-amll-role=main]')!
    return { smaller: parseFloat(getComputedStyle(node).fontSize) < parseFloat(getComputedStyle(original).fontSize), dimmer: Number(getComputedStyle(node).opacity) < Number(getComputedStyle(original).opacity) }
  })
  expect(hierarchy).toEqual({ smaller: true, dimmer: true })
  await page.locator('.ipad-info .reference-more').click()
  await page.getByRole('checkbox', { name: '逐字歌词' }).uncheck()
  await expect(page.locator('.amll-lyrics')).toHaveAttribute('data-highlight', 'false')
  await expect(reading).toHaveText('ming4 tin1 wui5 lok6 jyu5')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 520, height: 820 })
  await expect(toggle).toBeInViewport({ ratio: 1 })
})

test('iPad romanization is subdued on blurred upcoming lines and brightens when they start', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad', romanizeLyrics: true }))
    document.addEventListener('DOMContentLoaded', () => {
      const sentences = ['봄바람', '작은 별빛', '따뜻한 아침', '푸른 하늘', '저녁 산책', '조용한 길']
      ;(window as any).__miviClient.lyricText = '<tt xmlns="http://www.w3.org/ns/ttml"><body><div>'
        + sentences.map((text, index) => `<p begin="${index * 12}s" end="${(index + 1) * 12}s">${text}</p>`).join('')
        + '</div></body></tt>'
    })
  })
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  const player = page.locator('.ipad-player')
  await player.getByRole('button', { name: '暂停', exact: true }).click()
  await page.mouse.move(10, 100)
  const first = player.getByRole('button', { name: '봄바람', exact: true })
  const upcoming = player.getByRole('button', { name: '따뜻한 아침', exact: true })
  const reading = (row: typeof first) => row.locator('[data-amll-role=romanization]')
  const opacity = (row: typeof first) => reading(row).evaluate(node => Number(getComputedStyle(node).opacity))
  const blur = (row: typeof first) => row.evaluate(node => parseFloat(getComputedStyle(node).filter.slice(5)) || 0)
  await expect(reading(first)).toHaveText('bombaram')
  await expect.poll(() => opacity(first)).toBeGreaterThan(.45)
  await expect.poll(() => blur(upcoming)).toBeGreaterThan(0)
  await expect.poll(() => opacity(upcoming)).toBeLessThan(.2)
  await upcoming.click()
  await page.mouse.move(10, 100)
  await expect.poll(() => opacity(upcoming)).toBeGreaterThan(.45)
  await expect.poll(() => blur(upcoming)).toBe(0)
})

test('playlist jacket enters with the page and blurs as it scrolls over the tinted background', async ({page})=>{
  await page.setViewportSize({width:1180,height:640})
  await clientFixture(page)
  await page.evaluate(() => {
    const animate = Element.prototype.animate
    Element.prototype.animate = function (frames, options) {
      if (this.matches('.detail-image > .official-cover') && Array.isArray(frames) &&
          frames.some(frame => String(frame.translate).includes('22px'))) {
        this.setAttribute('data-tested-rise', 'true')
      }
      return animate.call(this, frames, options)
    }
  })
  await page.locator('.sidebar-playlists button').first().click()
  const image=page.locator('.detail-image')
  const cover=image.locator('.official-cover')
  await expect(cover).toHaveAttribute('data-tested-rise', 'true')
  await expect(image.locator('.artwork-background')).toHaveAttribute('data-style','mesh')
  await expect(page.locator('.client-scroll')).toHaveAttribute('data-phase','idle')
  const rect=(await cover.boundingBox())!
  expect(Math.abs(rect.width-rect.height)).toBeLessThan(1)
  await expect(cover).toHaveCSS('mask-image','none')
  await expect(page.locator('.music-client')).toHaveAttribute('data-record','playlist')
  await expect(page.locator('.music-sidebar')).not.toHaveCSS('background-image','none')
  await page.locator('.client-scroll').evaluate(node=>{node.scrollTop=160})
  await expect(image).toHaveCSS('filter','none')
  await expect.poll(() => cover.evaluate(node => parseFloat(getComputedStyle(node).filter.slice(5)))).toBeGreaterThan(1)
  await page.locator('.client-scroll').evaluate(node=>{node.scrollTop=0})
  await expect(cover).toHaveCSS('filter','blur(0px)')
  await page.getByRole('button',{name:'主页',exact:true}).click()
  await expect(page.locator('.music-sidebar')).toHaveCSS('background-image','none')
})

test('the sidebar follows the active artist portrait in both detail layouts', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await clientFixture(page)
  await page.route('https://artwork.mivi.test/artist-*/**', route => {
    const color = route.request().url().includes('artist-404') ? '#a7324e' : '#2473dc'
    return route.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${color}"/></svg>` })
  })
  const root = page.locator('.music-client')
  const main = page.locator('.client-main')
  const sidebar = page.locator('.music-sidebar')
  const tint = () => sidebar.evaluate(node => getComputedStyle(node).backgroundImage)
  await page.getByRole('button', { name: '艺人', exact: true }).click()
  await page.getByRole('button', { name: '打开 资料库艺人', exact: true }).click()
  await expect(root).toHaveAttribute('data-record', 'artist')
  await expect.poll(() => root.evaluate(node => getComputedStyle(node).getPropertyValue('--cover-tone').trim())).toBe('rgb(36, 115, 220)')
  const blue = await tint()
  expect(blue).not.toBe('none')
  await main.getByRole('button', { name: '打开 相似艺人', exact: true }).click()
  await expect(main.getByRole('heading', { name: '相似艺人', exact: true }).first()).toBeVisible()
  await expect.poll(() => root.evaluate(node => getComputedStyle(node).getPropertyValue('--cover-tone').trim())).toBe('rgb(167, 50, 78)')
  expect(await tint()).not.toBe(blue)
  await page.getByRole('button', { name: '账户与设置', exact: true }).click()
  await page.getByRole('checkbox', { name: '歌手主页', exact: true }).uncheck()
  await page.getByRole('button', { name: '关闭设置' }).click()
  await expect(root).toHaveAttribute('data-sidebar-tone', 'light')
  await expect(main).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(sidebar).not.toHaveCSS('background-image', 'none')
  await page.getByRole('button', { name: '主页', exact: true }).click()
  await expect(sidebar).toHaveCSS('background-image', 'none')
})

test('a late uploaded playlist cover and its tone replace the previous cover together', async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const original = window.desktop!.appleClient!
      window.desktop!.appleClient = async (action, payload: any) => {
        if (action === 'catalog' && payload.path === '/v1/me/library/playlists/p.library') {
          return { ok: true, data: { data: [{ id: 'p.library', type: 'library-playlists', attributes: { artwork: { url: 'https://uploads.mivi.test/custom/{w}.jpg', bgColor: '142a7a' } } }] } }
        }
        const reply = await original(action, payload)
        if (action === 'catalog' && payload.path === '/v1/me/library/playlists') {
          const source = reply.data?.data?.find((record: any) => record.id === 'p.library')
          if (source) source.attributes.artwork = { url: 'https://uploads.mivi.test/list/{w}.jpg', bgColor: 'd45f38' }
        }
        return reply
      }
    })
  })
  let finish!: () => void, revisionRequested = false
  const waitForUpload = new Promise<void>(resolve => { finish = resolve })
  const swatch = (color: string) => ({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${color}"/></svg>` })
  await page.route('https://uploads.mivi.test/list/**', route => route.fulfill(swatch('#d45f38')))
  await page.route('https://uploads.mivi.test/custom/**', async route => {
    revisionRequested = true
    await waitForUpload
    await route.fulfill(swatch('#315ac7'))
  })
  await clientFixture(page, { motion: true })
  const root = page.locator('.music-client')
  const tone = () => root.evaluate(node => getComputedStyle(node).getPropertyValue('--cover-tone').trim())
  await page.locator('.sidebar-playlists').getByRole('button', { name: '我的云端歌单', exact: true }).click()
  const image = page.locator('.detail-image > .official-cover img')
  const pixel = () => image.evaluate(img => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img as HTMLImageElement, 0, 0, 1, 1)
    return Array.from(ctx.getImageData(0, 0, 1, 1).data)
  })
  try {
    await expect.poll(() => revisionRequested).toBe(true)
    await expect(image).toHaveAttribute('src', /^blob:/)
    await expect.poll(pixel).toEqual([212, 95, 56, 255])
    await expect.poll(tone).toBe('rgb(212, 95, 56)')
    const previous = await image.getAttribute('src')
    await expect(page.locator('.client-scroll')).toHaveAttribute('data-phase', 'idle')
    await expect(image).toHaveAttribute('src', previous!)
    await expect(page.locator('.detail-image > .official-cover video')).toHaveCount(0)
  } finally { finish() }
  await expect.poll(pixel).toEqual([49, 90, 199, 255])
  await expect.poll(tone).toBe('rgb(49, 90, 199)')
  await expect(page.locator('.detail-image .artwork-background')).toHaveAttribute('data-artwork-ready', 'true')
  await expect(page.locator('.detail-image > .official-cover video')).toHaveCount(0)
})

test('web home resolves ordered resources from the signed-in response map', async ({page}) => {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
    const original = window.desktop!.appleClient!
    window.desktop!.appleClient = async (action, payload: any) => {
      if (action !== 'catalog' || payload.path !== '/v1/me/recommendations') return original(action, payload)
      const query = payload.options
      if (query.name !== 'listen-now' || query.platform !== 'web' || query['format[resources]'] !== 'map') throw Error('Expected web home')
      const row = { id: 'web-hero', type: 'albums' }
      const group = { id: 'web-section', type: 'personal-recommendation' }
      return { ok: true, data: { data: [group], resources: { albums: {
        [row.id]: { ...row, attributes: {
          name: '最新的网页推荐', artwork: { url: 'https://artwork.mivi.test/cover/{w}.jpg' },
          editorialVideo: { motionTallVideo3x4: { previewFrame: { width: 300, height: 400, url: 'https://artwork.mivi.test/portrait/web.svg' } } },
        } },
      }, [group.type]: {
        [group.id]: { ...group, attributes: { title: { stringForDisplay: '网页首页' } }, relationships: { contents: { data: [row] } } },
      } } } }
    }
    }, { once: true })
  })
  await clientFixture(page)
  await expect(page.locator('.featured-poster').first()).toHaveAttribute('aria-label', '打开 最新的网页推荐')
})

test('compact sidebar dismisses on an outside click and can reopen', async ({page}) => {
  await page.setViewportSize({ width: 890, height: 710 })
  await clientFixture(page)
  const toggle = page.getByRole('button', {name:'收起或展开侧栏'})
  await expect(toggle).toHaveAttribute('aria-expanded','false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded','true')
  await page.locator('.client-main').click({ position: { x: 370, y: 70 } })
  await expect(toggle).toHaveAttribute('aria-expanded','false')
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('combobox',{name:'搜索 Apple Music'})).toBeFocused()
  await page.locator('.client-main').click({ position: { x: 370, y: 104 } })
  await expect(toggle).toHaveAttribute('aria-expanded','false')
})

test('playlist artwork with no CORS reaches the AMLL sampler through the image bridge', async ({page}) => {
  const cover = 'https://store-033.blobstore.apple.com/no-cors.jpg'
  await page.route(cover, route => route.fulfill({contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="rgb(20,160,110)"/></svg>'}))
  await page.addInitScript(cover => {
    document.addEventListener('DOMContentLoaded', () => {
    const original = window.desktop!.appleClient!
    window.desktop!.appleClient = async (action, payload: any) => {
      const result = await original(action, payload)
      if (payload?.path === '/v1/me/library/playlists') {
        for (const item of result.data.data) item.attributes.artwork.url = cover
      }
      return result
    }
    window.desktop!.playlistArtwork = async source => source === cover ? {
      type:'image/svg+xml',
      bytes:new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="rgb(20,160,110)"/></svg>')
    } : undefined
    }, { once: true })
  }, cover)
  await clientFixture(page)
  await page.locator('.sidebar-playlists button').first().click()
  await expect(page.locator('.detail-image img').first()).toHaveAttribute('src', /^blob:/)
  await expect.poll(() => page.locator('.client-main').evaluate(node => getComputedStyle(node).getPropertyValue('--cover-tone').trim())).toBe('rgb(20 160 110)')
  await expect(page.locator('.detail-image .artwork-background')).toHaveAttribute('data-renderer', /^amll-|^canvas$/)
})

test('track skips preserve iPad cover size and blend the decoded cover while lyrics are pending', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad', fluid: false })))
  await clientFixture(page)
  await page.route(/https:\/\/artwork\.mivi\.test\/10[12]\//, route => route.fulfill({
    contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="' + (route.request().url().includes('/101/') ? '#d32d19' : '#134bdd') + '"/></svg>',
  }))
  await page.evaluate(() => {
    const state = (window as any).__miviClient, original = window.desktop!.mediaAssets!
    window.desktop!.mediaAssets = async (kind, payload) => {
      if (kind !== 'lyrics' || payload.query?.catalogId !== '102') return original(kind, payload)
      await new Promise<void>(resolve => { state.releaseNextLyrics = resolve })
      return { provider: 'Apple Music', format: 'ttml', text: '<tt><body><p>静态歌词第一行</p><p>静态歌词第二行</p></body></tt>' }
    }
  })
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  const player = page.locator('.reference-player'), cover = player.locator('.reference-artwork')
  await expect(player.locator('.ipad-player')).toHaveAttribute('data-playing', 'true')
  await expect(player.locator('.artwork-background')).toHaveAttribute('data-artwork-ready', 'true')
  await expect(cover.locator('img').last()).toHaveAttribute('src', /\/101\//)
  await page.evaluate(() => { ((window as any).__miviClient).playDelay = 900 })
  await player.getByRole('button', { name: '下一首' }).click()
  const faded = await page.waitForFunction(() => {
    const layers = [...document.querySelectorAll('.reference-artwork .playback-artwork-layer')]
    const incoming = layers.at(-1)
    if (!incoming?.querySelector('img')?.getAttribute('src')?.includes('/102/')) return false
    const opacity = Number(getComputedStyle(incoming).opacity)
    if (layers.length < 2 || opacity <= 0 || opacity >= 1) return false
    return { opacity, underneath: layers.at(-2)?.querySelector('img')?.getAttribute('src') }
  }, null, { polling: 'raf' })
  expect((await faded.jsonValue()).underneath).toContain('/101/')
  await expect(player.locator('.ipad-player')).toHaveAttribute('data-playing', 'true')
  await expect(cover.locator('img')).toHaveCount(1)
  await expect(player.getByText('正在查找歌词…')).toBeVisible()
  await page.evaluate(() => (window as any).__miviClient.releaseNextLyrics())
  await expect(player.locator('.untimed-lyrics')).toContainText('静态歌词第二行')
  await expect(player.locator('.ipad-player')).toHaveAttribute('data-playing', 'true')
})


test('iPad lyric clicks hold the target and cover through a delayed seek and stale buffered samples', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad' })))
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  const player = page.locator('.ipad-player')
  const target = player.getByRole('button', { name: '第三句完整歌词' })
  await expect(target).toBeVisible()
  await page.evaluate(() => {
    const original = window.desktop!.appleClient!, state = (window as any).__miviClient
    const stale = (result: any) => ({ ...result, data: { ...result.data, position: 1, playing: false, buffering: true } })
    window.desktop!.appleClient = async (action, payload: any) => {
      if (action === 'command' && payload.operation === 'seek') {
        state.staleSeek = true
        const result = await original(action, payload)
        return stale(result)
      }
      const result = await original(action, payload)
      return action === 'status' && state.staleSeek ? stale(result) : result
    }
    state.seekDelay = 1300
  })
  await target.click()
  await expect(target.locator('[data-amll-role=line].FmKaba_active')).toBeVisible({ timeout: 250 })
  await expect(player).toHaveAttribute('data-playing', 'true')
  await page.waitForTimeout(1600)
  await expect(target.locator('[data-amll-role=line].FmKaba_active')).toBeVisible()
  await expect(player).toHaveAttribute('data-playing', 'true')
  expect(Number(await player.getByRole('slider', { name: '播放进度' }).inputValue())).toBeCloseTo(12, 0)
  await expect(player.locator('.reference-artwork')).toHaveCSS('scale', 'none')
  await page.evaluate(() => { const state = (window as any).__miviClient; state.position = 12; state.staleSeek = false })
  await expect.poll(async () => Number(await player.getByRole('slider', { name: '播放进度' }).inputValue())).toBeGreaterThan(12.1)
  const commands = await page.evaluate(() => (window as any).__miviClient.calls.filter((call: any) => call.action === 'command').map((call: any) => call.payload.operation))
  expect(commands.filter((operation: string) => ['play', 'pause', 'seek'].includes(operation))).toEqual(['seek'])
})

test('a quick lyric response and a late old-track poll only mount the new iPad lyrics once', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad' })))
  await clientFixture(page)
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.ipad-player .amll-lyrics-engine > *')).toHaveCount(1)
  await page.evaluate(() => {
    const original = window.desktop!.appleClient!, state = (window as any).__miviClient
    const originalAssets = window.desktop!.mediaAssets!
    state.oldPoll = false
    state.lyricEngines = new Set()
    const panel = document.querySelector('.ipad-panel')!
    new MutationObserver(() => {
      const engine = panel.querySelector('.amll-lyrics-engine > *')
      if (engine?.querySelector('[aria-label="下一首开头"]')) state.lyricEngines.add(engine)
    }).observe(panel, { childList: true, subtree: true })
    window.desktop!.mediaAssets = async (kind, request) => {
      if (kind === 'lyrics' && request.query?.catalogId === '102') {
        state.nextLyricsResolved = true
        return { provider: 'Apple Music', text: '[00:00]下一首开头\n[00:15]下一首后段' }
      }
      return originalAssets(kind, request)
    }
    window.desktop!.appleClient = async (action, payload) => {
      if (action === 'status' && !state.oldPoll) {
        state.oldPoll = true
        const old = await original(action, payload)
        await new Promise<void>(resolve => { state.releaseOldPoll = resolve })
        return old
      }
      if (action === 'play' && payload.id === '102') {
        await new Promise<void>(resolve => { state.releaseNextPlayback = resolve })
      }
      return original(action, payload)
    }
  })
  await expect.poll(() => page.evaluate(() => Boolean((window as any).__miviClient.releaseOldPoll))).toBe(true)
  await page.locator('.ipad-player').getByRole('button', { name: '下一首' }).click()
  await expect.poll(() => page.evaluate(() => Boolean((window as any).__miviClient.nextLyricsResolved))).toBe(true)
  const first = page.getByRole('button', { name: '下一首开头', exact: true })
  await expect(first.locator('[data-amll-role=line].FmKaba_active')).toBeVisible()
  await page.evaluate(() => {
    const state = (window as any).__miviClient
    state.releaseNextPlayback()
    state.releaseOldPoll()
  })
  await page.waitForTimeout(250)
  await expect(first.locator('[data-amll-role=line].FmKaba_active')).toBeVisible()
  expect(await page.evaluate(() => (window as any).__miviClient.lyricEngines.size)).toBe(1)
})

test('a cached line-only Apple lyric is upgraded to native word timing for the same song', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ playerLayout: 'ipad', wordLyrics: true })))
  await clientFixture(page)
  await page.evaluate(async () => {
    const { LYRIC_PARSER_VERSION, storeMedia } = await import('/src/library.ts' as string)
    await storeMedia({
      id: 'system:\u6d4b\u8bd5\u827a\u4eba|\u6b4c\u66f2 101',
      lyrics: [{ text: 'Morning light', start: 0, end: 100 }],
      lyricText: '<tt><body><p begin="0s" end="100s">Morning light</p></body></tt>',
      lyricsCredit: 'Apple Music',
      lyricCatalogId: '101',
      lyricParserVersion: LYRIC_PARSER_VERSION,
    })
    const state = (window as any).__miviClient
    const original = window.desktop!.mediaAssets!
    const pending = new Promise<void>(resolve => { state.releaseWordLookup = resolve })
    window.desktop!.mediaAssets = async (kind, payload: any) => {
      if (kind !== 'lyrics') return original(kind, payload)
      state.wordLookup = { requested: payload.preferWordTiming, catalogId: payload.query.catalogId }
      await pending
      return {
        provider: 'Apple Music',
        format: 'ttml',
        appleStatus: 'ready',
        text: '<tt><body><p begin="0s" end="100s"><span begin="0s" end="30s">Morning</span> <span begin="45s" end="100s">light</span></p></body></tt>',
      }
    }
  })
  await page.getByRole('button', { name: '\u64ad\u653e \u6b4c\u66f2 101', exact: true }).dblclick()
  await page.getByRole('button', { name: '\u5168\u5c4f\u6b4c\u8bcd', exact: true }).click()
  await expect(page.locator('.amll-lyrics')).toHaveAttribute('data-highlight', 'false')
  await expect.poll(() => page.evaluate(() => (window as any).__miviClient.wordLookup)).toEqual({ requested: true, catalogId: '101' })
  await page.evaluate(() => (window as any).__miviClient.releaseWordLookup())
  await expect(page.locator('.amll-lyrics')).toHaveAttribute('data-highlight', 'true')
  await expect(page.getByRole('button', { name: 'Morning light', exact: true })).toBeVisible()
})
