import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import { clientFixture } from './client-fixture'

test('idle playback clocks and the closed lyric scene avoid continuous rendering work', async ({ page }) => {
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window)
    const state = { enabled: false, apple: 0, karaoke: 0 }
    ;(window as any).__idleFrameRequests = state
    window.requestAnimationFrame = callback => {
      if (state.enabled) {
        const source = new Error().stack || ''
        if (source.includes('/useAppleClient.ts:')) state.apple++
        if (source.includes('/useKaraoke.ts:')) state.karaoke++
      }
      return raf(callback)
    }
  })
  await clientFixture(page)
  const layer = page.locator('.client-lyrics-layer')
  const backdrop = layer.locator('.artwork-background')
  const coldBackdropCount = await backdrop.count()
  const frames = await page.evaluate(async () => {
    const state = (window as any).__idleFrameRequests
    state.enabled = true
    await new Promise(resolve => setTimeout(resolve, 600))
    state.enabled = false
    return { apple: state.apple, karaoke: state.karaoke }
  })
  console.log(JSON.stringify({ coldBackdropCount, frames, intervalMs: 600 }))
  if (process.env.MIVI_PROFILE_BASELINE === '1') return
  expect(coldBackdropCount).toBe(0)
  expect(frames).toEqual({ apple: 0, karaoke: 0 })
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(layer).toHaveAttribute('data-phase', 'open')
  await expect(backdrop).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(layer).toHaveAttribute('data-phase', 'closed')
  await expect(backdrop).toHaveCount(0)
})

test('playback clocks and AI diagnostics keep work out of the surrounding interface', async ({ page }) => {
  test.setTimeout(60000)
  await page.addInitScript(() => { (window as any).__uiRenders = { ClientApp: 0, CompanionLyrics: 0 } })
  for (const component of ['ClientApp', 'CompanionLyrics']) {
    await page.route(`**/src/${component === 'ClientApp' ? 'client/' : ''}${component}.tsx`, async route => {
      const response = await route.fetch()
      const source = await response.text()
      const pattern = new RegExp(`function ${component}\\([^)]*\\)\\s*\\{`)
      expect(source).toMatch(pattern)
      await route.fulfill({ response, body: source.replace(pattern, `$& window.__uiRenders.${component}++;`) })
    })
  }
  await clientFixture(page, { libraryCount: 10000 })
  await page.evaluate(() => {
    const state = (window as any).__miviClient
    state.lyricText = Array.from({ length: 240 }, (_, index) => `[${Math.floor(index * 8 / 60).toString().padStart(2, '0')}:${(index * 8 % 60).toString().padStart(2, '0')}.00]第 ${index + 1} 句完整测试歌词，保留整句的显示与点击。`).join('\n')
  })
  await page.getByRole('button', { name: '歌曲', exact: true }).click()
  await page.locator('.song-title-main').first().dblclick()
  await page.getByRole('button', { name: '全屏歌词', exact: true }).click()
  await expect(page.locator('.reference-line')).toHaveCount(240)
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'open')
  await page.locator('.lyrics-karaoke-button').click()
  await expect(page.locator('.lyrics-karaoke')).toHaveAttribute('data-busy', 'false')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const collect = async () => {
    const metrics = await cdp.send('Performance.getMetrics')
    return Object.fromEntries(metrics.metrics.map((metric: any) => [metric.name, metric.value]))
  }
  const before = await collect()
  const result = await page.evaluate(async () => {
    const state = (window as any).__miviClient, renders = (window as any).__uiRenders
    const start = { ...renders }, frames: number[] = [], longTasks: number[] = []
    const observer = new PerformanceObserver(list => { for (const entry of list.getEntries()) longTasks.push(entry.duration) })
    observer.observe({ type: 'longtask' })
    let frame = 0, previous = performance.now()
    const tick = (now: number) => { frames.push(now - previous); previous = now; frame = requestAnimationFrame(tick) }
    frame = requestAnimationFrame(tick)
    // Match the live model's roughly seven packets/diagnostic updates per second.
    const updates = setInterval(() => { state.karaoke.processingMs++; state.karaokeListeners.forEach((listener: any) => listener({ ...state.karaoke })) }, 140)
    await new Promise(resolve => setTimeout(resolve, 2100))
    clearInterval(updates); cancelAnimationFrame(frame); observer.disconnect()
    frames.sort((a, b) => a - b)
    return { renders: { ClientApp: renders.ClientApp - start.ClientApp, CompanionLyrics: renders.CompanionLyrics - start.CompanionLyrics }, frames: frames.length, p95FrameMs: frames[Math.floor(frames.length * .95)], longTasks, lyricNodes: document.querySelectorAll('.reference-line').length }
  })
  const after = await collect()
  const cpu = Object.fromEntries(['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'LayoutCount', 'RecalcStyleCount'].map(name => [name, after[name] - before[name]]))
  const report = { mode: 'development-browser-diagnostic', version: JSON.parse(fs.readFileSync('package.json', 'utf8')).version, ...result, cpu, hardwareFrameRateClaim: false }
  const baseline = process.env.MIVI_PROFILE_BASELINE === '1'
  fs.writeFileSync(`docs/verification/performance-${baseline ? 'before' : 'after'}.json`, JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
  if (!baseline) {
    expect(result.renders.ClientApp).toBeLessThanOrEqual(4)
    expect(result.renders.CompanionLyrics).toBeLessThanOrEqual(6)
  }
  await page.keyboard.press('Escape')
  await expect(page.locator('.client-lyrics-layer')).toHaveAttribute('data-phase', 'closed')
  await expect(page.locator('.song-list')).toHaveAttribute('data-total', '10000')
  expect(await page.locator('.song-entry').count()).toBeLessThan(50)
})
