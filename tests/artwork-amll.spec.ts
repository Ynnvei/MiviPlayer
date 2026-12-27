import { test, expect } from '@playwright/test'
import { clientFixture } from './client-fixture'

test('both AMLL styles blend cover changes while fluid motion is paused', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind: string, options?: any) {
      return (get as any).call(this, kind, kind.includes('webgl') ? { ...options, preserveDrawingBuffer: true } : options)
    } as any
  })
  await page.goto('/')
  await page.evaluate(async () => {
    const { createAmlFlow } = await import('/src/artworkAmlFlow.ts' as string)
    const cover = document.createElement('canvas'); cover.width = cover.height = 128
    const ctx = cover.getContext('2d')!
    ;['#c7193b', '#12aeae', '#edc39c', '#181b31'].forEach((color, i) => { ctx.fillStyle = color; ctx.fillRect(i % 2 * 64, Math.floor(i / 2) * 64, 64, 64) })
    const fixtures = ['mesh', 'pixi'].map(style => {
      const host = document.createElement('div'); host.className = 'artwork-background'; host.style.cssText = 'position:fixed;inset:0;width:640px;height:360px;z-index:9999'
      document.body.append(host)
      const flow = createAmlFlow(host, style, true, 60); flow.artwork(cover.toDataURL()); return { host, flow }
    })
    ;(window as any).__amll = { fixtures, sample: () => fixtures.map(({ host }) => {
      const c = document.createElement('canvas'); c.width = 80; c.height = 45
      const ctx = c.getContext('2d')!; ctx.drawImage(host.querySelector('canvas')!, 0, 0, 80, 45)
      return [...ctx.getImageData(0, 0, 80, 45).data]
    }) }
  })
  await expect.poll(() => page.evaluate(() => (window as any).__amll.fixtures.every((f: any) => f.host.dataset.renderer?.startsWith('amll')))).toBe(true)
  await page.waitForTimeout(2800)
  const first = await page.evaluate(() => (window as any).__amll.sample())
  expect(first[0]).not.toEqual(first[1])
  for (const pixels of first) expect(new Set(pixels).size).toBeGreaterThan(30)
  await page.waitForTimeout(500)
  const second = await page.evaluate(() => (window as any).__amll.sample())
  expect(second[0]).not.toEqual(first[0]); expect(second[1]).not.toEqual(first[1])
  await page.evaluate(() => (window as any).__amll.fixtures.forEach((f: any) => f.flow.moving(false)))
  await page.waitForTimeout(100)
  const paused = await page.evaluate(() => (window as any).__amll.sample())
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => (window as any).__amll.sample())).toEqual(paused)
  await page.evaluate(() => {
    const cover = document.createElement('canvas'); cover.width = cover.height = 128
    const ctx = cover.getContext('2d')!
    ;['#214cd9', '#3345a7', '#0d1b4a', '#5e7fea'].forEach((color, i) => { ctx.fillStyle = color; ctx.fillRect(i % 2 * 64, Math.floor(i / 2) * 64, 64, 64) })
    ;(window as any).__amll.fixtures.forEach((f: any) => f.flow.artwork(cover.toDataURL()))
  })
  const sample = () => page.evaluate(() => (window as any).__amll.sample()) as Promise<number[][]>
  const distance = (a: number[], b: number[]) => a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0)
  await page.waitForTimeout(950)
  const blending = await sample()
  await expect.poll(async () => {
    const frames = await sample()
    return frames.every((pixels, index) => distance(pixels, blending[index]) > 5000)
  }).toBe(true)
  for (const [index, pixels] of blending.entries()) expect(distance(pixels, paused[index])).toBeGreaterThan(5000)
  await page.waitForTimeout(2300)
  const settled = await sample()
  await page.waitForTimeout(150)
  expect(await sample()).toEqual(settled)
  await page.evaluate(() => (window as any).__amll.fixtures.forEach((f: any) => { f.flow.dispose(); f.host.remove() }))
  expect(errors).toEqual([])
})

test('client three-dot menu switches styles and persists the choice after restart', async ({ page }) => {
  await clientFixture(page)
  await page.locator('.song-play').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  const choices = page.getByRole('radiogroup', { name: '背景样式' })
  await expect(choices.getByRole('radio', { name: '网格流体' })).toHaveAttribute('aria-checked', 'true')
  await choices.getByRole('radio', { name: '旋转流体' }).click()
  await expect(page.locator('.artwork-background')).toHaveAttribute('data-renderer', 'amll-pixi')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sequoia.preferences')!).backgroundStyle)).toBe('pixi')
  await page.reload()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.artwork-background')).toHaveAttribute('data-renderer', 'amll-pixi')
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  await expect(choices.getByRole('radio', { name: '旋转流体' })).toHaveAttribute('aria-checked', 'true')
  await choices.getByRole('radio', { name: '网格流体' }).click()
  await expect(page.locator('.artwork-background')).toHaveAttribute('data-renderer', 'amll-mesh')
})

test('companion menu uses the same persisted style preference', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ backgroundStyle: 'pixi', fontSize: 39 })))
  await page.goto('/?mode=companion')
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  const choices = page.getByRole('radiogroup', { name: '背景样式' })
  await expect(choices.getByRole('radio', { name: '旋转流体' })).toHaveAttribute('aria-checked', 'true')
  await choices.getByRole('radio', { name: '网格流体' }).click()
  await expect(page.locator('.artwork-background')).toHaveAttribute('data-renderer', 'amll-mesh')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sequoia.preferences')!).fontSize)).toBe(39)
})

test('unavailable WebGL retains a visible Canvas background and releases it on disposal', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    const { createAmlFlow } = await import('/src/artworkAmlFlow.ts' as string)
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind: string, options?: unknown) {
      if (this.closest('[data-force-canvas]') && /webgl/.test(kind)) return null
      return (get as any).call(this, kind, options)
    } as any
    const host = document.createElement('div'); host.dataset.forceCanvas = 'true'; host.style.cssText = 'position:fixed;width:640px;height:360px;inset:0;z-index:9999'; document.body.append(host)
    const c = document.createElement('canvas'); c.width = c.height = 32; const ctx = c.getContext('2d')!; ctx.fillStyle = '#ce254b'; ctx.fillRect(0, 0, 32, 32)
    const flow = createAmlFlow(host, 'mesh', false, 60); flow.artwork(c.toDataURL())
    ;(window as any).__fallback = { host, flow }
  })
  await expect(page.locator('[data-force-canvas]')).toHaveAttribute('data-renderer', 'canvas')
  await page.waitForTimeout(150)
  const result = await page.evaluate(() => {
    const { host, flow } = (window as any).__fallback
    const source = host.querySelector('canvas.artwork-background-fallback') || host.querySelector('canvas')
    const c = document.createElement('canvas'); c.width = c.height = 8; const ctx = c.getContext('2d')!; ctx.drawImage(source, 0, 0, 8, 8)
    const pixels = [...ctx.getImageData(0, 0, 8, 8).data]; flow.dispose()
    return { pixels, canvases: host.querySelectorAll('canvas').length }
  })
  expect(result.pixels.some((v, i) => i % 4 < 3 && v > 30)).toBe(true)
  expect(result.canvases).toBe(0)
})

test('late covers cannot overwrite a newer cover or revive a disposed renderer', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message))
  await page.route('**/amll-delayed.svg', async route => { await new Promise(resolve => setTimeout(resolve, 350)); await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="red" d="M0 0h32v32H0z"/></svg>' }) })
  await page.goto('/')
  await page.evaluate(async () => {
    const { createAmlFlow } = await import('/src/artworkAmlFlow.ts' as string)
    const c = document.createElement('canvas'); c.width = c.height = 32; const ctx = c.getContext('2d')!; ctx.fillStyle = '#1444dc'; ctx.fillRect(0, 0, 32, 32)
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;width:640px;height:360px;inset:0'; document.body.append(host)
    const flow = createAmlFlow(host, 'pixi', false, 60)
    flow.artwork('/amll-delayed.svg'); flow.artwork(c.toDataURL()); flow.dispose()
    ;(window as any).__disposedHost = host
  })
  await page.waitForTimeout(650)
  expect(await page.evaluate(() => (window as any).__disposedHost.querySelectorAll('canvas').length)).toBe(0)
  expect(errors).toEqual([])
})

test('AMLL scheduling respects 60/120 limits and suspends rendering while hidden', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    const { createAmlFlow } = await import('/src/artworkAmlFlow.ts' as string)
    const host = document.createElement('div'); host.className = 'artwork-background'; host.style.cssText = 'position:fixed;width:640px;height:360px;inset:0'; document.body.append(host)
    const c = document.createElement('canvas'); c.width = c.height = 32; const ctx = c.getContext('2d')!; ctx.fillStyle = '#4065c8'; ctx.fillRect(0, 0, 32, 32)
    const flow = createAmlFlow(host, 'mesh', false, 60); flow.artwork(c.toDataURL())
    ;(window as any).__schedule = { host, flow }
  })
  await expect.poll(() => page.evaluate(() => (window as any).__schedule.host.dataset.renderer)).toBe('amll-mesh')
  await page.waitForTimeout(150)
  const result = await page.evaluate(() => {
    const { host, flow } = (window as any).__schedule, gl = host.querySelector('canvas').getContext('webgl')
    const draw = gl.drawElements.bind(gl); let draws = 0
    gl.drawElements = (...args: any[]) => { draws++; draw(...args) }
    const raf = requestAnimationFrame, cancel = cancelAnimationFrame, queue = new Map<number, FrameRequestCallback>(); let id = 0, hidden = false
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    window.requestAnimationFrame = callback => { queue.set(++id, callback); return id }
    window.cancelAnimationFrame = key => { queue.delete(key) }
    try {
      let now = performance.now() + 100
      const counts = [60, 120].map(rate => {
        flow.moving(false); flow.frameRate(rate); flow.moving(true); draws = 0
        for (let i = 0; i < 120; i++) { const pending = [...queue.values()]; queue.clear(); pending.forEach(callback => callback(now + i * 1000 / 120)) }
        now += 2000
        return draws
      })
      hidden = true; document.dispatchEvent(new Event('visibilitychange'))
      const pendingWhileHidden = queue.size
      hidden = false; document.dispatchEvent(new Event('visibilitychange'))
      const pendingAfterResume = queue.size
      flow.dispose(); host.remove()
      return { counts, pendingWhileHidden, pendingAfterResume, pendingAfterDispose: queue.size }
    } finally { window.requestAnimationFrame = raf; window.cancelAnimationFrame = cancel; delete (document as any).hidden }
  })
  expect(result.counts[0]).toBeGreaterThanOrEqual(59); expect(result.counts[0]).toBeLessThanOrEqual(62)
  expect(result.counts[1]).toBeGreaterThanOrEqual(118); expect(result.counts[1]).toBeLessThanOrEqual(121)
  expect(result.pendingWhileHidden).toBe(0)
  // The mounted player's static background also refreshes on visibility change.
  // Disposing this fixture must remove its own callback, leaving the player's.
  expect(result.pendingAfterResume).toBeGreaterThanOrEqual(1)
  expect(result.pendingAfterDispose).toBe(result.pendingAfterResume - 1)
})
