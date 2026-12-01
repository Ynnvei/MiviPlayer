import { test, expect, type Page } from '@playwright/test'
import path from 'node:path'

async function openMenu(page: Page) { await page.getByRole('button', { name: '更多选项', exact: true }).click() }
test('desktop home renders without runtime errors and navigation works', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '主页', exact: true })).toBeVisible()
  await expect(page.locator('.album-card')).toHaveCount(6)
  await page.getByRole('button', { name: '专辑', exact: true }).click()
  await expect(page.locator('.album-card')).toHaveCount(9)
  await page.getByRole('button', { name: '后退', exact: true }).click()
  await expect(page.getByRole('heading', { name: '主页', exact: true })).toBeVisible()
  await page.locator('.content').evaluate(el => el.getAnimations().forEach(a => a.finish()))
  await page.screenshot({ path: 'screenshots/home.png', fullPage: true })
  expect(errors).toEqual([])
})
test('audio advances, lyrics seek and keyboard can pause playback', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '播放晚风来信', exact: true }).click()
  await expect(page.getByRole('region', { name: '正在播放与歌词' })).toBeVisible()
  await expect.poll(async () => Number(await page.locator('.immersive-seek input').inputValue())).toBeGreaterThan(.5)
  await page.getByRole('button', { name: '有些光，不必追寻 Some light asks for nothing', exact: true }).click()
  await expect.poll(async () => Number(await page.locator('.immersive-seek input').inputValue())).toBeGreaterThanOrEqual(15)
  await expect(page.locator('.lyric-line.active')).toContainText('有些光')
  await page.mouse.move(20, 20)
  await page.waitForTimeout(1000)
  await page.screenshot({ path: 'screenshots/lyrics.png' })
  await page.keyboard.press('Space')
  await expect(page.locator('.immersive').getByRole('button', { name: '播放', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: '正在播放与歌词' })).toHaveCount(0)
})
test('single-track loop restarts actual audio, including after EQ processing', async ({ page }) => {
  await page.goto('/')
  await openMenu(page); await page.getByRole('menuitem', { name: /均衡器/ }).click()
  await page.getByRole('switch', { name: '均衡器开关' }).click()
  await page.getByRole('button', { name: '关闭对话框', exact: true }).click()
  await page.getByRole('button', { name: '播放晚风来信', exact: true }).click()
  await page.locator('.immersive').getByRole('button', { name: '循环模式：关闭', exact: true }).click()
  await page.locator('.immersive').getByRole('button', { name: '循环模式：列表循环', exact: true }).click()
  await page.locator('.immersive-seek input').evaluate((el: HTMLInputElement) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(el, 79.7); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect.poll(async () => +await page.locator('.immersive-seek input').inputValue(), { timeout: 5000 }).toBeLessThan(3)
  await expect.poll(async () => +await page.locator('.immersive-seek input').inputValue()).toBeGreaterThan(.5)
  await expect(page.locator('.record-caption h1')).toHaveText('晚风来信')
  await expect.poll(async () => page.locator('video').evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(.2)
})
test('settings persist, official account configuration is explicit', async ({ page }) => {
  await page.goto('/'); await openMenu(page)
  await page.getByRole('menuitem', { name: /设置/ }).click()
  await page.getByRole('button', { name: '深色', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('switch', { name: '流体背景', exact: true }).click()
  await page.getByRole('button', { name: 'Apple 账户', exact: true }).click()
  await expect(page.getByRole('button', { name: '通过 Apple 官方页面登录' })).toBeEnabled()
  await page.getByText('高级：使用自己的 MusicKit 应用', { exact: true }).click()
  await expect(page.getByLabel('Apple Music Developer Token')).toBeVisible()
  await page.screenshot({ path: 'screenshots/settings.png' })
  await page.getByRole('button', { name: '关闭对话框', exact: true }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})
test('desktop official sign-in works without a developer token and waits for authorization', async ({ page }) => {
  await page.addInitScript(() => {
    const fixture = { authorized: false, open: false, calls: [] as string[] }
    ;(window as any).__appleFixture = fixture
    window.desktop = { isDesktop: true, control: async () => {}, external: () => {}, appleSession: async (action: string, payload: any) => {
      fixture.calls.push(action)
      if (action === 'open') { fixture.open = true; return { opened: true } }
      if (action === 'status' && fixture.calls.filter(c => c === 'status').length === 1) return { open: true, error: 'not-ready' }
      if (action === 'status' || action === 'authorize') return { open: fixture.open, configured: true, authorized: fixture.authorized, loginPending: !fixture.authorized, storefrontId: 'cn' }
      if (action === 'api' && payload.path === '/v1/me/storefront') return { data: { data: [{ id: 'cn' }] } }
      if (action === 'api' && payload.path === '/v1/me/library/songs') return { data: { data: [{ id: 'i.test', type: 'library-songs', attributes: { name: '账户中的歌曲', artistName: '资料库艺人', albumName: '账户专辑', playParams: { catalogId: '123' }, durationInMillis: 180000 } }] } }
      if (action === 'api') return { data: { data: [], results: {} } }
      return {}
    } }
  })
  await page.goto('/'); await page.locator('.sidebar-account').click()
  await page.getByRole('button', { name: '通过 Apple 官方页面登录', exact: true }).click()
  await expect(page.getByRole('button', { name: '请在 Apple 官方窗口完成登录…', exact: true })).toBeDisabled()
  await expect(page.getByText('已连接 Apple Music', { exact: true })).toHaveCount(0)
  await page.evaluate(() => { (window as any).__appleFixture.authorized = true })
  await expect(page.getByText('已连接 Apple Music', { exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as any).__appleFixture.calls)).toContain('api')
  await page.getByRole('button', { name: '关闭对话框', exact: true }).click()
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.row-track').filter({ hasText: '账户中的歌曲' })).toBeVisible()
})
test('closing the official login window restores sign-in without a false connected status', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as any).__officialOpen = true
    window.desktop = { isDesktop: true, control: async () => {}, external: () => {}, appleSession: async (action: string) => action === 'open' ? { opened: true } : { open: (window as any).__officialOpen, configured: true, authorized: false, loginPending: true } }
  })
  await page.goto('/'); await page.locator('.sidebar-account').click()
  await page.getByRole('button', { name: '通过 Apple 官方页面登录', exact: true }).click()
  await page.evaluate(() => { (window as any).__officialOpen = false })
  await expect(page.getByRole('button', { name: '通过 Apple 官方页面登录', exact: true })).toBeEnabled()
  await expect(page.getByText('已连接 Apple Music', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('已关闭 Apple 官方登录窗口')
})
test('verification success callback can finish after the website account sheet closes', async ({ page }) => {
  await page.addInitScript(() => {
    const fixture = { authorized: false, pending: true, statusCalls: 0, authorizeCalls: 0 }
    ;(window as any).__verification = fixture
    window.desktop = { isDesktop: true, control: async () => {}, external: () => {}, appleSession: async (action: string) => {
      if (action === 'open') return { opened: true }
      if (action === 'authorize') fixture.authorizeCalls++
      if (action === 'status') fixture.statusCalls++
      if (action === 'api') return { data: { data: [] } }
      return { open: true, configured: true, authorized: fixture.authorized, loginPending: fixture.pending, storefrontId: 'cn' }
    } }
  })
  await page.goto('/'); await page.locator('.sidebar-account').click()
  await page.getByRole('button', { name: '通过 Apple 官方页面登录', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__verification.authorizeCalls)).toBe(1)
  const calls = await page.evaluate(() => { const f = (window as any).__verification; f.pending = false; return f.statusCalls })
  await expect.poll(() => page.evaluate(() => (window as any).__verification.statusCalls)).toBeGreaterThan(calls + 1)
  await expect(page.getByRole('button', { name: '请在 Apple 官方窗口完成登录…', exact: true })).toBeDisabled()
  await expect(page.getByText('Apple 登录未完成，可重新点击登录。', { exact: true })).toHaveCount(0)
  await page.evaluate(() => { (window as any).__verification.authorized = true })
  await expect(page.getByText('已连接 Apple Music', { exact: true })).toBeVisible()
})
test('imported audio and timed lyrics survive reload; lyric seek works', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file][accept^="audio/"]').setInputFiles(path.resolve('public/audio/afterglow.wav'))
  await expect(page.getByRole('heading', { name: '本地音乐', exact: true })).toBeVisible()
  await expect(page.locator('.song-row')).toHaveCount(1)
  await page.getByRole('button', { name: '播放 afterglow', exact: true }).click()
  await expect(page.locator('.toolbar-track strong')).toHaveText('afterglow')
  await page.locator('.song-row').getByRole('button', { name: 'afterglow 更多选项' }).click()
  await page.getByRole('menuitem', { name: '导入同步歌词…' }).click()
  await page.locator('input[type=file][accept^=".lrc"]').setInputFiles({ name: 'demo.lrc', mimeType: 'text/plain', buffer: Buffer.from('[00:00.00]第一句\n[00:05.00]第二句\n[00:10.00]第三句') })
  await expect(page.locator('.lyric-line')).toHaveCount(3)
  await page.locator('.lyric-line').filter({ hasText: '第三句' }).click()
  await expect.poll(async () => Number(await page.locator('.immersive-seek input').inputValue())).toBeGreaterThanOrEqual(10)
  await page.reload()
  await page.getByRole('button', { name: '本地音乐', exact: true }).click()
  await expect(page.locator('.song-row')).toHaveCount(1)
  await page.getByRole('button', { name: '播放 afterglow', exact: true }).click()
  await page.getByRole('button', { name: '显示歌词', exact: true }).click()
  await expect(page.locator('.lyric-line')).toHaveCount(3)
})
test('playlists, favorites, queue and sleep timer perform real state changes', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '新建播放列表', exact: true }).first().click()
  await page.getByLabel('名称', { exact: true }).fill('测试收藏')
  await page.getByRole('button', { name: '创建', exact: true }).click()
  await expect(page.getByRole('heading', { name: '测试收藏', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await page.locator('.song-row').first().getByRole('button', { name: '晚风来信 更多选项' }).click()
  // The first three playlists are available in the context menu.
  await page.getByRole('menuitem', { name: '添加到「测试收藏」' }).click()
  await page.getByRole('button', { name: '测试收藏', exact: true }).click()
  await expect(page.locator('.song-row')).toHaveCount(1)
  await page.getByRole('button', { name: '待播清单', exact: true }).click()
  await expect(page.getByRole('complementary', { name: '待播清单' })).toBeVisible()
  await page.getByRole('button', { name: '清空', exact: true }).click()
  await expect(page.getByText('还没有待播歌曲')).toBeVisible()
  await page.getByRole('button', { name: '关闭待播清单', exact: true }).click()
  await openMenu(page); await page.getByRole('menuitem', { name: /睡眠定时/ }).click()
  await page.getByRole('button', { name: '15 分钟', exact: true }).click()
  await expect(page.locator('.sleep-indicator')).toContainText('15 分钟')
  await page.reload()
  await page.getByRole('button', { name: '测试收藏', exact: true }).click()
  await expect(page.locator('.song-row')).toHaveCount(1)
})
test('online search maps Apple preview results and handles failures', async ({ page }) => {
  await page.route('https://itunes.apple.com/search?**', route => route.fulfill({ json: { results: [{ trackId: 123, trackName: 'Search Result', artistName: 'Test Artist', collectionName: 'Test Album', artworkUrl100: 'http://127.0.0.1:5173/artwork/afterglow.svg', previewUrl: 'http://127.0.0.1:5173/audio/afterglow.wav', trackTimeMillis: 180000, releaseDate: '2026-01-01' }] } }))
  await page.goto('/'); await page.getByRole('textbox', { name: '搜索音乐', exact: true }).fill('Test')
  await page.getByRole('button', { name: '搜索在线目录', exact: true }).click()
  await expect(page.locator('.row-track').filter({ hasText: 'Search Result' })).toBeVisible()
  await page.locator('.row-track').filter({ hasText: 'Search Result' }).click()
  await expect(page.locator('.toolbar-track strong')).toHaveText('Search Result')
  await page.route('https://itunes.apple.com/search?**', route => route.abort())
  await page.getByRole('button', { name: '搜索在线目录', exact: true }).click()
  await expect(page.getByText('音乐目录暂时无法连接。请检查网络后重试，本地搜索仍然可用。')).toBeVisible()
})
test('authorized Apple assets parse TTML, read album motion video, and tolerate missing permissions', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    // Exercise our connector with controlled MusicKit responses; no account credentials are used.
    const { loadAppleAssets } = await import('/src/musickit.ts')
    const requested: string[] = []
    const instance = { isAuthorized: true, storefrontId: 'cn', api: { music: async (url: string) => {
      requested.push(url)
      if (url === '/v1/me/storefront') return { data: { data: [{ id: 'cn' }] } }
      if (url.endsWith('/lyrics')) return { data: { data: [{ attributes: { ttml: '<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p begin="10s" end="14s"><span begin="10s" end="11s">晚</span><span begin="11s" end="12s">风</span></p></div></body></tt>' } }] } }
      if (url.includes('/albums/')) return { data: { data: [{ attributes: { editorialVideo: { motionSquareVideo1x1: { video: 'https://example.org/cover.m3u8' } } } }] } }
      return { data: { data: [{ relationships: { albums: { data: [{ id: '456' }] } } }] } }
    } } }
    const track = { id: 'apple:123', source: 'apple', duration: 180 }
    const patch = await loadAppleAssets(instance, track)
    instance.api.music = async () => { throw new Error('403 Forbidden') }
    const missing = await loadAppleAssets(instance, track)
    return { line: patch.lyrics?.[0], video: patch.video, requested, missing }
  })
  expect(result.line).toEqual({ text: '晚风', start: 10, end: 14 })
  expect(result.video).toBe('https://example.org/cover.m3u8')
  expect(result.requested).toContain('/v1/catalog/cn/songs/123/lyrics')
  expect(result.missing.lyricsError).toContain('403 Forbidden')
  expect(result.missing.video).toBeUndefined()
})
