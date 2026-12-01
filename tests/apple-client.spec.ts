import { test, expect, type Page } from '@playwright/test'
import pageOperation from '../electron/apple-page.cjs'

async function account(page: Page, count = 205) {
  await page.addInitScript(({ count }) => {
    const song = (id: number) => ({ id: `i.${id}`, type: 'library-songs', attributes: { name: `云端歌曲 ${id}`, artistName: '资料库艺人', albumName: `专辑 ${id}`, durationInMillis: 210000, playParams: { catalogId: String(id) } } })
    const state = { songs: Array.from({ length: count }, (_, i) => song(i + 1)), lists: [{ id: 'p.first', type: 'library-playlists', attributes: { name: '土耳其云端歌单', canEdit: true } }], calls: [] as any[], fail: false, time: 0, playing: false, selected: '' }
    ;(window as any).__client = state
    window.desktop = { isDesktop: true, control: async () => {}, external: () => {}, appleSession: async (action: string, payload: any) => {
      state.calls.push({ action, ...payload })
      const status = () => ({ open: true, configured: true, authorized: true, storefrontId: 'cn', subscription: true, engine: 'edge', drm: true, time: state.time, duration: 210, playbackState: state.playing ? 2 : 3, playbackMode: 'full' })
      if (action === 'open' || action === 'hide') return {}
      if (action === 'status') { if (state.playing) state.time += .5; return status() }
      if (action === 'control') {
        if (payload.operation === 'queue') { state.selected = payload.value; state.time = 0; await new Promise(r => setTimeout(r, 150)) }
        if (payload.operation === 'play') state.playing = true
        if (payload.operation === 'pause') state.playing = false
        if (payload.operation === 'seek') state.time = payload.value
        return status()
      }
      if (action !== 'api') return {}
      if (payload.path === '/v1/me/storefront') return { data: { data: [{ id: 'tr' }] } }
      if (payload.request?.fetchOptions?.method === 'POST') {
        if (payload.path === '/v1/me/library/playlists') { const body = JSON.parse(payload.request.fetchOptions.body); const created = { id: 'p.created', attributes: { name: body.attributes.name, canEdit: true } }; state.lists.push(created as any); return { data: { data: [created] } } }
        if (payload.path === '/v1/me/library') { state.songs.push(song(Number(payload.options['ids[songs]']))); return { data: { data: [] } } }
        return { data: { data: [] } }
      }
      if (payload.path === '/v1/me/library/songs') {
        if (state.fail) return { error: 'request-failed' }
        const offset = Number(payload.options?.offset || 0)
        return { data: { data: state.songs.slice(offset, offset + 100), next: offset + 100 < state.songs.length ? `/v1/me/library/songs?offset=${offset + 100}` : undefined } }
      }
      if (payload.path === '/v1/me/library/playlists') return { data: { data: state.lists } }
      if (payload.path === '/v1/me/library/playlists/p.first/tracks') return { data: { data: state.songs.slice(0, 3) } }
      if (payload.path === '/v1/catalog/tr/search') return { data: { results: { songs: { data: [{ id: '999', type: 'songs', attributes: { name: 'Türkiye Search', artistName: 'Tarkan', albumName: 'Türkiye Album', durationInMillis: 210000, previews: [{ url: 'https://example.org/preview.m4a' }] } }] } } } }
      return { data: { data: [], results: {} } }
    } }
  }, { count })
  await page.goto('/')
  await expect(page.locator('.account-strip')).toContainText('土耳其')
  await expect(page.locator('.account-strip')).toContainText('上次同步')
}

test('restores login and syncs all library pages and cloud playlists', async ({ page }) => {
  await account(page)
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.song-row')).toHaveCount(205)
  const calls = await page.evaluate(() => (window as any).__client.calls)
  expect(calls.filter((c: any) => c.path === '/v1/me/library/songs').map((c: any) => Number(c.options.offset || 0))).toEqual([0, 100, 200])
  expect(calls.some((c: any) => c.action === 'authorize')).toBe(false)
  await page.getByRole('button', { name: '土耳其云端歌单', exact: true }).first().click()
  await expect(page.locator('.song-row')).toHaveCount(3)
})
test('Turkey search uses the account catalog and queues before full playback', async ({ page }) => {
  await account(page, 2)
  let previewCalls = 0
  await page.route('https://itunes.apple.com/**', route => { previewCalls++; return route.abort() })
  await page.getByRole('textbox', { name: '搜索音乐', exact: true }).fill('Tarkan')
  await page.getByRole('button', { name: '搜索在线目录', exact: true }).click()
  await expect(page.locator('.row-track').filter({ hasText: 'Türkiye Search' })).toBeVisible()
  await expect(page.locator('.song-row').filter({ hasText: 'Türkiye Search' })).toContainText('3:30')
  await page.locator('.row-track').filter({ hasText: 'Türkiye Search' }).click()
  await expect(page.locator('.toolbar-track strong')).toHaveText('Türkiye Search')
  await expect.poll(async () => +await page.locator('.toolbar-progress input').inputValue()).toBeGreaterThan(0)
  const calls = await page.evaluate(() => (window as any).__client.calls)
  expect(calls.some((c: any) => c.path === '/v1/catalog/tr/search')).toBe(true)
  const queue = calls.findIndex((c: any) => c.operation === 'queue')
  const play = calls.findIndex((c: any) => c.operation === 'play')
  expect(queue).toBeGreaterThanOrEqual(0); expect(play).toBeGreaterThan(queue)
  expect(calls[queue].value).toBe('999'); expect(calls[queue].expectedDuration).toBe(210)
  expect(previewCalls).toBe(0)
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.song-row')).toHaveCount(2)
})
test('sync failure preserves the existing library', async ({ page }) => {
  await account(page, 3)
  await page.evaluate(() => { (window as any).__client.fail = true })
  await page.locator('.account-strip').getByRole('button', { name: '同步资料库', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('请求未成功')
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.song-row')).toHaveCount(3)
})
test('creates a cloud playlist and sends an explicit add-track operation', async ({ page }) => {
  await account(page, 2)
  await page.getByRole('button', { name: '新建播放列表', exact: true }).first().click()
  await page.getByLabel('名称', { exact: true }).fill('我的 Apple 歌单')
  await page.getByRole('button', { name: '创建', exact: true }).click()
  await expect(page.getByRole('heading', { name: '我的 Apple 歌单', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await page.getByRole('button', { name: '云端歌曲 1 更多选项', exact: true }).click()
  await page.getByRole('menuitem', { name: '添加到「我的 Apple 歌单」', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('已添加到 Apple Music 播放列表')
  const calls = await page.evaluate(() => (window as any).__client.calls)
  const operation = calls.find((c: any) => c.path === '/v1/me/library/playlists/p.created/tracks')
  expect(JSON.parse(operation.request.fetchOptions.body)).toEqual({ data: [{ id: '1', type: 'songs' }] })
})
test('adds a catalog result to the cloud library and refreshes the library', async ({ page }) => {
  await account(page, 2)
  await page.getByRole('textbox', { name: '搜索音乐', exact: true }).fill('Tarkan')
  await page.getByRole('button', { name: '搜索在线目录', exact: true }).click()
  await page.getByRole('button', { name: 'Türkiye Search 更多选项', exact: true }).click()
  await page.getByRole('menuitem', { name: '添加到 Apple Music 资料库', exact: true }).click()
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.song-row')).toHaveCount(3)
  const call = await page.evaluate(() => (window as any).__client.calls.find((c: any) => c.path === '/v1/me/library'))
  expect(call.options['ids[songs]']).toBe('999')
  expect(call.request.fetchOptions.method).toBe('POST')
})
test('a changed cloud library removes stale entries during sync', async ({ page }) => {
  await account(page, 3)
  await page.evaluate(() => { (window as any).__client.songs.shift() })
  await page.locator('.account-strip').getByRole('button', { name: '同步资料库', exact: true }).click()
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await expect(page.locator('.song-row')).toHaveCount(2)
  await expect(page.locator('.row-track').filter({ hasText: '云端歌曲 1' })).toHaveCount(0)
})
test('network settings refresh system routes without modifying the account storefront', async ({ page }) => {
  await account(page, 2)
  await page.evaluate(() => {
    const bridge = window.desktop!.appleSession!
    window.desktop!.appleSession = async (action: string, payload: any) => {
      if (action === 'network') { (window as any).__networkRefresh = !!payload.refresh; return { routes: [{ name: '账户与歌词接口', route: 'PROXY 127.0.0.1:7890' }], engine: '系统代理' } }
      return bridge(action, payload)
    }
  })
  await page.locator('.sidebar-account').click()
  await page.getByRole('button', { name: '网络', exact: true }).click()
  await expect(page.getByText('PROXY 127.0.0.1:7890', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '刷新系统代理', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__networkRefresh)).toBe(true)
  await expect(page.locator('.account-strip')).toContainText('土耳其')
})
test('the playback bridge refuses a 30-second SDK preview for a full catalog song', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const sdk = { isAuthorized: true, hasMusicSubscription: true, currentPlaybackDuration: 30, nowPlayingItem: { isPreview: false }, setQueue: async () => {}, play: async () => {}, pause: () => { (window as any).__didPause = true } }
    window.MusicKit = { getInstance: () => sdk } as any
  })
  await page.evaluate(pageOperation, { kind: 'control', operation: 'queue', value: '999', expectedDuration: 210 })
  const result = await page.evaluate(pageOperation, { kind: 'control', operation: 'play' })
  expect(result.error).toBe('preview-only')
  expect(await page.evaluate(() => (window as any).__didPause)).toBe(true)
})
