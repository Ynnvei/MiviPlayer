import { test, expect, type Page } from '@playwright/test'
async function setup(page: Page) {
  await page.addInitScript(() => {
    const state = { position: 6, status: 'Playing', artwork: '', canSeek: true, rejectSeek: false, nativeWindow: { maximized: !!(window as any).__nativeMaximized, fullscreen: !!(window as any).__nativeFullscreen }, calls: [] as any[] }
    ;(window as any).__mediaFixture = state
    window.desktop = { isDesktop: true, control: async (action: string) => { state.calls.push({ kind: 'window', action }); if (action === 'fullscreen') state.nativeWindow.fullscreen = true; if (action === 'windowed') state.nativeWindow.fullscreen = false }, external: () => {}, windowState: async () => ({ ...state.nativeWindow }), mediaSession: async (action: string, payload: any) => {
      state.calls.push({ action, ...payload })
      if (action === 'control') { if (payload.operation === 'seek') { if (state.rejectSeek) return { ok: false }; state.position = payload.value } if (payload.operation === 'pause') state.status = 'Paused'; if (payload.operation === 'play') state.status = 'Playing'; return { ok: true } }
      return { current: 'Spotify.exe', sessions: [{ id: 'Spotify.exe', title: 'Fixture Song', artist: 'Fixture Artist', album: 'Fixture Album', position: state.position, duration: 180, status: state.status, canSeek: state.canSeek, shuffle: false, repeat: 'None', artwork: state.artwork, artworkWidth: state.artwork ? 1200 : 0, artworkHeight: state.artwork ? 1200 : 0 }, { id: 'AppleInc.AppleMusicWin!App', title: 'Apple Song', artist: 'Artist', duration: 200, position: 0, status: 'Paused' }, { id: 'MSEdge', title: 'Browser Song', artist: 'Artist', duration: 240, position: 0, status: 'Paused' }] }
    } }
  })
  await page.route('https://lrclib.net/api/**', route => route.fulfill({ json: { syncedLyrics: '[00:00.00]第一句歌词\n[00:05.00]第二句歌词\n[00:12.00]第三句歌词' } }))
  await page.goto('/')
}
test('opens directly in lyrics, selects real media sources, and never requests an Apple account', async ({ page }) => {
  let appleCalls = 0; await page.route(/https:\/\/.*apple\.com\/.*/, route => { appleCalls++; return route.abort() })
  await setup(page)
  await expect(page.getByRole('region', { name: '正在播放与歌词' })).toBeVisible()
  await expect(page.locator('.sidebar')).toHaveCount(0)
  await expect(page.locator('.reference-track-info h1')).toHaveText('Fixture Song')
  await expect(page.locator('.lyric-line.active')).toContainText('第二句歌词')
  await page.locator('.reference-source-zone').hover()
  await page.getByRole('button', { name: '选择系统播放源', exact: true }).click()
  await expect(page.locator('.source-picker')).toContainText('Spotify')
  await expect(page.locator('.source-picker')).toContainText('Apple Music')
  await expect(page.locator('.source-picker')).toContainText('Microsoft Edge')
  await expect(page.locator('.source-picker')).not.toContainText('演示动画')
  await page.locator('.source-picker').getByRole('button', { name: /Apple Music/ }).click()
  await expect(page.locator('.reference-track-info h1')).toHaveText('Apple Song')
  expect(appleCalls).toBe(0)
})
test('a retired demo preference returns to a real source without loading demo media', async ({ page }) => {
  let demoRequests = 0
  await page.route('**/audio/afterglow.wav', route => { demoRequests++; return route.abort() })
  await page.addInitScript(() => localStorage.setItem('sequoia.lyrics.source', JSON.stringify('__demo__')))
  await setup(page)
  await expect(page.locator('.reference-track-info h1')).toHaveText('Fixture Song')
  await expect(page.locator('.lyric-line.active')).toContainText('第二句歌词')
  await page.locator('.reference-source-zone').hover()
  await page.getByRole('button', { name: '选择系统播放源', exact: true }).click()
  await expect(page.locator('.source-picker')).not.toContainText('演示动画')
  expect(demoRequests).toBe(0)
  expect(await page.evaluate(() => localStorage.getItem('sequoia.lyrics.source'))).toBe(JSON.stringify('Spotify.exe'))
})

test('controls the selected source and clicks lyrics to seek its timeline', async ({ page }) => {
  await setup(page)
  await expect(page.locator('.lyric-line')).toHaveCount(3)
  await page.getByRole('button', { name: '第三句歌词', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__mediaFixture.calls.some((c: any) => c.operation === 'seek' && c.value === 12 && c.source === 'Spotify.exe'))).toBe(true)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeVisible()
})

test('lyrics still submit a seek when the source advertises canSeek=false but accepts commands', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => { (window as any).__mediaFixture.canSeek = false })
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: '第三句歌词', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__mediaFixture.calls.some((c: any) => c.operation === 'seek' && c.value === 12))).toBe(true)
  await expect(page.locator('.reference-line.active')).toHaveText('第三句歌词')
})
test('local lyrics are restored without downloading them again', async ({ page }) => {
  await setup(page)
  await expect(page.locator('.lyric-line')).toHaveCount(3)
  await page.locator('input[type=file][accept^=".lrc"]').setInputFiles({ name: 'song.lrc', mimeType: 'text/plain', buffer: Buffer.from('[00:00.00]本地第一句\n[00:05.00]本地第二句') })
  await expect(page.locator('.lyric-line')).toHaveCount(2)
  await page.route('https://lrclib.net/api/**', route => route.abort())
  await page.reload()
  await expect(page.locator('.lyric-line.active')).toContainText('本地第二句')
})

async function setupScheduledAssets(page: Page) {
  await page.addInitScript(() => {
    const state = { title: 'First Song', resolved: false }
    ;(window as any).__assetFixture = state
    window.desktop = { isDesktop: true, control: async () => {}, external: () => {},
      mediaSession: async () => ({ current: 'Spotify', sessions: [{ id: 'Spotify', title: state.title, artist: 'Artist', album: '', position: 6, duration: 180, status: 'Playing', canSeek: true }] }),
      mediaAssets: async (kind: string, payload: any) => {
        if (kind === 'cancel') return {}
        if (kind === 'cover') return { artwork: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=', provider: 'Cover fixture' }
        if (payload.query.title === 'First Song') { await new Promise(resolve => setTimeout(resolve, 1800)); state.resolved = true; return { text: '[00:00]过时的第一首歌词', provider: 'Late lyrics', format: 'lrc' } }
        return { text: '[00:00]当前第二首歌词', provider: 'Current lyrics', format: 'lrc' }
      },
    }
  })
  await page.goto('/')
}

test('cover resolves independently and a late previous song cannot replace current lyrics', async ({ page }) => {
  await setupScheduledAssets(page)
  await expect(page.locator('.reference-artwork img')).toHaveAttribute('src', /^blob:/)
  await expect(page.locator('.lyric-line')).toHaveCount(0)
  await page.evaluate(() => { (window as any).__assetFixture.title = 'Second Song' })
  await expect(page.locator('.lyric-line.active')).toHaveText('当前第二首歌词')
  await expect.poll(() => page.evaluate(() => (window as any).__assetFixture.resolved)).toBe(true)
  await expect(page.locator('.lyric-line.active')).toHaveText('当前第二首歌词')
})

test('an in-flight automatic lookup does not overwrite manually imported lyrics', async ({ page }) => {
  await setupScheduledAssets(page)
  await page.locator('input[type=file][accept^=".lrc"]').setInputFiles({ name: 'manual.lrc', mimeType: 'text/plain', buffer: Buffer.from('[00:00]手动选择的歌词') })
  await expect(page.locator('.lyric-line.active')).toHaveText('手动选择的歌词')
  await expect.poll(() => page.evaluate(() => (window as any).__assetFixture.resolved)).toBe(true)
  await expect(page.locator('.lyric-line.active')).toHaveText('手动选择的歌词')
})

test('TTML displays only the original sentence without annotations or text subdivisions', async ({ page }) => {
  await setup(page)
  const ttml = '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"><body><div><p begin="0s" end="12s"><span begin="0s" end="5s">Hello</span> <span begin="5s" end="12s">world</span><span ttm:role="x-translation" xml:lang="zh">你好世界</span></p><p begin="0s" end="12s" ttm:role="x-translation">独立附注</p></div><div ttm:role="x-translation"><p begin="0s" end="12s">分组附注</p></div></body></tt>'
  await page.locator('input[type=file][accept^=".lrc"]').setInputFiles({ name: 'song.ttml', mimeType: 'application/xml', buffer: Buffer.from(ttml) })
  await expect(page.locator('.lyric-line')).toHaveCount(1)
  await expect(page.locator('.reference-line-text')).toHaveText('Hello world')
  await expect(page.locator('.reference-lyrics')).not.toContainText('你好世界')
  await expect(page.locator('.reference-lyrics')).not.toContainText('附注')
  await expect(page.locator('.reference-line-text > *')).toHaveCount(0)
  await expect(page.locator('.reference-line-text')).toHaveCSS('background-image', 'none')
  const sentenceColor = await page.locator('.reference-line-text').evaluate(element => getComputedStyle(element).color)
  expect(sentenceColor).not.toBe('rgba(0, 0, 0, 0)')
  await page.evaluate(() => { (window as any).__mediaFixture.position = 8 })
  await page.waitForTimeout(750)
  await expect(page.locator('.reference-line-text')).toHaveText('Hello world')
  await expect(page.locator('.reference-line-text > *')).toHaveCount(0)
  await expect(page.locator('.reference-line-text')).toHaveCSS('color', sentenceColor)
})

test('song authors replace provider attribution and survive a local lyric reload', async ({ page }) => {
  await setup(page)
  await expect(page.locator('.reference-credit-text')).toHaveCSS('opacity', '1')
  const raw = '[ar:Fixture Artist]\n[by:Uploader is not the songwriter]\n[00:00.00]作词：词作者甲\n[00:00.50]作曲：曲作者乙\n[00:01.00]编曲：编曲丙\n[00:05.00]真正的歌词'
  await page.locator('input[type=file][accept^=".lrc"]').setInputFiles({ name: 'credits.lrc', mimeType: 'text/plain', buffer: Buffer.from(raw) })
  await expect(page.locator('.reference-credit-text')).toHaveAttribute('data-visible', 'false')
  await expect(page.locator('.reference-credit')).toHaveText('作词：词作者甲\n作曲：曲作者乙\n编曲：编曲丙')
  expect(await page.locator('.reference-credit-text').evaluate(el => Number(getComputedStyle(el).opacity))).toBeLessThan(1)
  await expect(page.locator('.reference-credit-text')).toHaveCSS('opacity', '1')
  await expect(page.locator('.reference-credit')).not.toContainText('Uploader')
  await page.reload()
  await expect(page.locator('.reference-credit')).toHaveText('作词：词作者甲\n作曲：曲作者乙\n编曲：编曲丙')
  const parsed = await page.evaluate(async () => {
    const { readSongCredits } = await import('/src/songCredits.ts' as string)
    return { metadata: readSongCredits('', 'Composer Name'), uploader: readSongCredits('[by:Uploader]\n[00:00]Only lyrics'), oldCache: readSongCredits('[au:Author Name]\n[00:00]Lyric') }
  })
  expect(parsed).toEqual({ metadata: ['作曲：Composer Name'], uploader: [], oldCache: ['词曲：Author Name'] })
})

test('window controls reveal only near the corner and still exit native fullscreen', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__nativeFullscreen = true })
  await setup(page)
  await page.mouse.move(700, 600)
  await expect(page.locator('.reference-window-tools')).toHaveCSS('opacity', '0')
  await page.mouse.move(1410, 90)
  await expect(page.locator('.reference-window-tools')).toHaveCSS('opacity', '1')
  await page.getByRole('button', { name: '退出全屏', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__mediaFixture.calls.some((call: any) => call.kind === 'window' && call.action === 'windowed'))).toBe(true)
  await expect(page.getByRole('button', { name: '进入全屏', exact: true })).toBeVisible()
  await page.mouse.move(700, 600)
  await expect(page.locator('.reference-window-tools')).toHaveCSS('opacity', '0')
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: '进入全屏', exact: true }).focus()
  await expect(page.locator('.reference-window-tools')).toHaveCSS('opacity', '1')
  await page.keyboard.press('Space')
  await expect(page.getByRole('button', { name: '退出全屏', exact: true })).toHaveCount(1)
  expect(await page.evaluate(() => (window as any).__mediaFixture.calls.some((call: any) => call.operation === 'pause'))).toBe(false)
})

test('authorized official motion artwork is preferred while source playback stays external', async ({ page }) => {
  await page.addInitScript(() => {
    window.desktop = { isDesktop: true, external: () => {}, control: async () => {},
      appleResources: async () => ({ open: true, authorized: true, storefrontId: 'tr', generation: 1 }),
      mediaSession: async () => ({ current: 'AppleMusic', sessions: [{ id: 'AppleMusic', title: 'Official fixture', artist: 'Artist', duration: 180, position: 6, status: 'Playing' }] }),
      mediaAssets: async kind => kind === 'cover' ? { video: './artwork/afterglow.webm', provider: 'Apple Music', appleStatus: 'ready' } : kind === 'lyrics' ? { text: '<tt xmlns="http://www.w3.org/ns/ttml"><head><metadata><songwriters><songwriter>Writer A &amp; Writer B</songwriter></songwriters></metadata></head><body><p begin="0s" end="20s">官方歌词测试</p></body></tt>', format: 'ttml', provider: 'Apple Music' } : {},
    }
  })
  await page.goto('/')
  await expect(page.locator('.reference-artwork video')).toBeVisible()
  await expect.poll(() => page.locator('.reference-artwork video').evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(.1)
  await expect(page.locator('.lyric-line.active')).toHaveText('官方歌词测试')
  await expect(page.locator('.reference-credit')).toHaveText('词曲：Writer A & Writer B')
  await expect(page.locator('.reference-credit')).toHaveCSS('font-size', '11px')
  await expect(page.locator('.sidebar')).toHaveCount(0)
})

test('a ready high resolution source cover displays directly without downloading a replacement', async ({ page }) => {
  await page.addInitScript(() => {
    const calls: string[] = []; (window as any).__directCoverCalls = calls
    window.desktop = { isDesktop: true, control: async () => {}, external: () => {},
      mediaSession: async () => ({ current: 'AppleMusic', sessions: [{ id: 'AppleMusic', title: 'Direct cover', artist: 'Artist', duration: 180, position: 6, status: 'Playing', artwork: './artwork/afterglow.svg', artworkWidth: 1200, artworkHeight: 1200 }] }),
      mediaAssets: async kind => { calls.push(kind); return kind === 'lyrics' ? { text: '[00:00]系统封面测试', provider: 'Fixture' } : {} },
    }
  })
  await page.goto('/')
  await expect(page.locator('.lyric-line.active')).toHaveText('系统封面测试')
  await expect(page.locator('.reference-artwork img')).toHaveAttribute('src', './artwork/afterglow.svg')
  expect(await page.evaluate(() => (window as any).__directCoverCalls.includes('cover'))).toBe(false)
})

test('portrait and landscape covers keep their full proportions and controls stay on screen', async ({ page }) => {
  await setup(page)
  for (const viewport of [{ width: 1440, height: 940 }, { width: 800, height: 580 }]) {
    await page.setViewportSize(viewport)
    for (const [width, height] of [[1600, 900], [800, 1200], [1200, 1200], [2000, 500]]) {
      const artwork = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#315d78"/><rect width="60" height="100%" fill="#e9a677"/><rect x="${width - 60}" width="60" height="100%" fill="#72ba9b"/></svg>`)
      await page.evaluate(value => { (window as any).__mediaFixture.artwork = value }, artwork)
      await expect(page.locator('.reference-artwork img')).toHaveAttribute('src', artwork)
      await expect.poll(() => page.locator('.reference-artwork').evaluate(el => { const box = el.getBoundingClientRect(); return box.width / box.height })).toBeCloseTo(width / height, 2)
      await expect(page.locator('.reference-artwork img')).toHaveCSS('object-fit', 'contain')
      const boxes = await page.evaluate(() => {
        const cover = document.querySelector('.reference-artwork')!.getBoundingClientRect()
        const bottom = document.querySelector('.reference-bottom')!.getBoundingClientRect()
        return { top: cover.top, bottom: cover.bottom, controlsTop: bottom.top, controlsBottom: bottom.bottom, right: cover.right, lyricsLeft: document.querySelector('.reference-lyrics')!.getBoundingClientRect().left }
      })
      expect(boxes.top).toBeGreaterThan(60)
      expect(boxes.controlsTop).toBeGreaterThan(boxes.bottom)
      expect(boxes.controlsBottom).toBeLessThan(viewport.height)
      expect(boxes.right).toBeLessThan(boxes.lyricsLeft)
    }
  }
})

test('player text and artwork cannot be selected while timeline controls still work', async ({ page }) => {
  await setup(page)
  await expect(page.locator('.lyric-line')).toHaveCount(3)
  await page.locator('.reference-player').click({ position: { x: 20, y: 450 } })
  await page.keyboard.press('Control+A')
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('')
  await expect(page.locator('.reference-artwork img')).toHaveCSS('-webkit-user-drag', 'none')
  const slider = page.getByRole('slider', { name: '播放进度', exact: true })
  await slider.focus(); await page.keyboard.press('ArrowRight')
  await expect.poll(() => page.evaluate(() => (window as any).__mediaFixture.calls.some((call: any) => call.operation === 'seek'))).toBe(true)
})

test('Spotify upgrades to official Apple lyrics and motion even with a high resolution native cover', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sequoia.preferences', JSON.stringify({ lyricSource: 'qq', lyricPreferenceVersion: 1 }))
    window.desktop = { isDesktop: true, external: () => {}, control: async () => {},
      appleResources: async () => ({ authorized: true, generation: 1 }),
      mediaSession: async () => ({ current: 'Spotify', sessions: [{ id: 'Spotify', title: 'Global Apple priority', artist: 'Artist', duration: 180, position: 6, status: 'Playing', artwork: './artwork/night.svg', artworkWidth: 2000 }] }),
      mediaAssets: async kind => {
        if (kind === 'lyrics') { await new Promise(resolve => setTimeout(resolve, 700)); return { text: '[00:00]迟到的备用歌词', provider: 'QQ 音乐' } }
        if (kind === 'cover') {
          const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200" fill="#ac314c"/></svg>'
          return { artwork: 'data:image/svg+xml;base64,' + btoa(svg), width: 800, height: 1200, video: './artwork/afterglow.webm', provider: 'Apple Music', text: '<tt><body><p begin="0s" end="20s">优先的官方歌词</p></body></tt>', format: 'ttml' }
        }
        return {}
      },
    }
  })
  await page.goto('/')
  await expect(page.locator('.lyric-line.active')).toHaveText('优先的官方歌词')
  await expect(page.locator('.reference-artwork video')).toHaveAttribute('poster', /^blob:/)
  await expect.poll(() => page.locator('.reference-artwork video').evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(.1)
  await page.waitForTimeout(800)
  await expect(page.locator('.lyric-line.active')).toHaveText('优先的官方歌词')
})

test('idle keeps the timeline and replaces transport controls with song details; movement restores them', async ({ page }) => {
  await setup(page)
  await page.clock.install()
  await page.mouse.move(800, 700)
  await page.clock.runFor(3500)
  await expect(page.locator('.reference-player')).toHaveAttribute('data-controls', 'idle')
  await expect(page.locator('.reference-controls')).toHaveCSS('opacity', '0')
  await expect(page.locator('.reference-track-info')).toHaveCSS('opacity', '1')
  await expect(page.locator('.reference-seek-thumb')).toHaveCSS('opacity', '0')
  await expect(page.getByRole('slider', { name: '播放进度', exact: true })).toBeVisible()
  await expect(page.locator('.reference-times')).toBeVisible()
  await page.mouse.move(810, 700)
  await page.clock.runFor(400)
  await expect(page.locator('.reference-player')).toHaveAttribute('data-controls', 'active')
  await expect(page.locator('.reference-controls')).toHaveCSS('opacity', '1')
  await expect(page.locator('.reference-track-info')).toHaveCSS('opacity', '0')
})

test('scrubbing previews the timeline and submits a single selected-source seek on release', async ({ page }) => {
  await setup(page)
  const slider = page.getByRole('slider', { name: '播放进度', exact: true })
  const bounds = (await slider.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width * .25, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * .72, bounds.y + bounds.height / 2, { steps: 8 })
  await expect(page.locator('.reference-seek')).toHaveAttribute('data-scrubbing', 'true')
  expect(await page.evaluate(() => (window as any).__mediaFixture.calls.filter((c: any) => c.operation === 'seek').length)).toBe(0)
  await page.mouse.up()
  await expect(page.locator('.reference-seek')).toHaveAttribute('data-scrubbing', 'false')
  const seeks = await page.evaluate(() => (window as any).__mediaFixture.calls.filter((c: any) => c.operation === 'seek'))
  expect(seeks).toHaveLength(1)
  expect(seeks[0].source).toBe('Spotify.exe')
  expect(seeks[0].value).toBeGreaterThan(125)
  expect(seeks[0].value).toBeLessThan(135)
})

test('a lyric change settles on the singing anchor and manual browsing resumes automatically', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => { (window as any).__mediaFixture.position = 12 })
  await expect(page.locator('.reference-line.active')).toHaveText('第三句歌词')
  await expect.poll(() => page.locator('.reference-line.active').evaluate(line => {
    const box = line.getBoundingClientRect(), style = getComputedStyle(line)
    return Math.abs(box.top + parseFloat(style.paddingTop) + parseFloat(style.lineHeight) / 2 - innerHeight / 2)
  })).toBeLessThan(2)
  await expect(page.locator('.reference-line.past').first()).toHaveCSS('opacity', '0')
  await page.clock.install()
  await page.locator('.reference-scroll').hover()
  await page.mouse.wheel(0, -200)
  await expect(page.locator('.reference-scroll')).toHaveAttribute('data-follow', 'false')
  await expect(page.getByRole('button', { name: '回到当前歌词', exact: true })).toBeVisible()
  await page.clock.runFor(5700)
  await expect(page.locator('.reference-scroll')).toHaveAttribute('data-follow', 'true')
})

test('a monochrome cover stays monochrome while the field moves, and disabling flow freezes it', async ({ page }) => {
  await setup(page)
  const artwork = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#050505"/><rect width="100" height="300" fill="#e0e0e0"/><rect x="100" width="100" height="300" fill="#808080"/></svg>')
  await page.evaluate(artwork => { (window as any).__mediaFixture.artwork = artwork }, artwork)
  await expect(page.locator('.reference-artwork img')).toHaveAttribute('src', artwork)
  await page.waitForTimeout(1500)
  const pixels = () => page.evaluate(() => {
    const source = document.querySelector<HTMLCanvasElement>('.artwork-background-fallback') || document.querySelector<HTMLCanvasElement>('.artwork-background canvas')!
    const copy = document.createElement('canvas'); copy.width = 64; copy.height = 36
    const ctx = copy.getContext('2d')!; ctx.drawImage(source, 0, 0, 64, 36)
    return [...ctx.getImageData(0, 0, 64, 36).data]
  })
  const before = await pixels()
  for (let i = 0; i < before.length; i += 4) expect(Math.max(before[i], before[i + 1], before[i + 2]) - Math.min(before[i], before[i + 1], before[i + 2])).toBeLessThanOrEqual(1)
  await page.waitForTimeout(1200)
  const after = await pixels()
  expect(after.reduce((sum, value, i) => sum + Math.abs(value - before[i]), 0) / after.length).toBeGreaterThan(2)
  await page.mouse.move(600, 700)
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  await page.getByRole('checkbox', { name: '流体背景', exact: true }).uncheck()
  await page.waitForTimeout(150)
  const still = await pixels()
  await page.waitForTimeout(300)
  expect(await pixels()).toEqual(still)
})

test('cover tones retain deep shadows and bright highlights without a grey threshold jump', async ({ page }) => {
  await setup(page)
  const result = await page.evaluate(async () => {
    const { sampleArtwork } = await import('/src/artworkPalette.ts' as string)
    const { foldMotion, paintArtworkField } = await import('/src/artworkField.ts' as string)
    const solid = (grey: number) => {
      const pixels = new Uint8ClampedArray(Array.from({ length: 16 }, () => [grey, grey, grey, 255]).flat())
      const palette = sampleArtwork(pixels)!
      const index = palette.weights.indexOf(Math.max(...palette.weights))
      return palette.colors[index][0]
    }
    const tones = [6, 24, 96, 176, 182, 184, 186, 200, 248].map(solid)
    const pixels = new Uint8ClampedArray(Array.from({ length: 120 }, (_, i) => { const grey = i < 60 ? 6 : i < 90 ? 96 : 248; return [grey, grey, grey, 255] }).flat())
    const palette = sampleArtwork(pixels)!
    const order = [1, 0, 4, 3, 2, 5]
    const packed = new Float32Array(order.flatMap(i => [...palette.colors[i], palette.weights[i]]))
    const image = new ImageData(160, 90)
    paintArtworkField(image, 16 / 9, foldMotion(6), packed, packed, 1)
    const levels = Array.from({ length: image.width * image.height }, (_, i) => image.data[i * 4] / 255).sort((a, b) => a - b)
    return { tones, low: levels[Math.floor(levels.length * .1)], high: levels[Math.floor(levels.length * .9)], brightCover: solid(248) }
  })
  expect(result.tones[0]).toBeLessThan(.005)
  expect(result.tones[1]).toBeLessThan(.025)
  for (let i = 1; i < result.tones.length; i++) expect(result.tones[i]).toBeGreaterThan(result.tones[i - 1])
  expect(result.low).toBeLessThan(.04)
  expect(result.high - result.low).toBeGreaterThan(.5)
  expect(result.brightCover).toBeGreaterThan(.68)
})

test('refreshing a cover retains the current flow geometry', async ({ page }) => {
  await setup(page)
  await page.clock.install()
  await page.evaluate(async () => {
    const { createArtworkFlow } = await import('/src/artworkFlow.ts' as string)
    const container = document.createElement('div'); container.style.cssText = 'position:fixed;width:640px;height:360px;inset:0'
    const canvas = document.createElement('canvas'); container.append(canvas); document.body.append(container)
    const palette = { colors: [[.03,.03,.03],[.8,.1,.1],[.1,.5,.15],[.7,.65,.6],[.25,.2,.15],[.12,.12,.12]], weights: [.5,.2,.1,.1,.05,.05] }
    const flow = createArtworkFlow(canvas, true); flow.palette(palette)
    ;(window as any).__geometryFixture = { flow, palette, container, sample: () => { const source = container.querySelector<HTMLCanvasElement>('.artwork-background-fallback') || canvas; const copy = document.createElement('canvas'); copy.width=64; copy.height=36; const ctx=copy.getContext('2d')!; ctx.drawImage(source,0,0,64,36); return [...ctx.getImageData(0,0,64,36).data] } }
  })
  await page.clock.runFor(8000)
  await page.evaluate(() => (window as any).__geometryFixture.flow.moving(false))
  await page.clock.runFor(100)
  const before = await page.evaluate(() => (window as any).__geometryFixture.sample())
  await page.evaluate(() => { const fixture = (window as any).__geometryFixture; fixture.flow.palette(fixture.palette) })
  await page.clock.runFor(100)
  const after = await page.evaluate(() => (window as any).__geometryFixture.sample())
  expect(after).toEqual(before)
  await page.evaluate(() => { const fixture = (window as any).__geometryFixture; fixture.flow.dispose(); fixture.container.remove() })
})

test('the background keeps an S-shaped fold and its bends return instead of orbiting', async ({ page }) => {
  await setup(page)
  const samples = await page.evaluate(async () => {
    const { foldMotion, foldPoint } = await import('/src/artworkField.ts' as string)
    // Follow the centre of the folded sheet. A rendered colour centroid also
    // moves when tonal contrast changes, even if the trajectory is unchanged.
    return Array.from({ length: 9 }, (_, index) => {
      const state = foldMotion(index * 8)
      return [.25, .5, .75].map(y => {
        let distance = Infinity, centre = 0
        for (let col = 0; col < 160; col++) {
          const x = (col + .5) / 160
          const across = Math.abs(foldPoint(x, 1 - y, 16 / 9, state)[0])
          if (across < distance) { distance = across; centre = x }
        }
        return centre
      })
    })
  })
  for (const [upper, center, lower] of samples) {
    expect(upper).toBeGreaterThan(center + .10)
    expect(lower).toBeLessThan(center - .10)
    expect(upper - lower).toBeGreaterThan(.25)
  }
  const directions = samples.slice(1).map((value, i) => Math.sign(value[0] - samples[i][0]))
  expect(directions.slice(1).filter((value, i) => value !== directions[i]).length).toBeGreaterThanOrEqual(2)
})

test('Canvas fallback renders the same folded field as WebGL and freezes without jumping', async ({ page }) => {
  await setup(page)
  await page.clock.install()
  await page.evaluate(async () => {
    const { createArtworkFlow } = await import('/src/artworkFlow.ts' as string)
    const { sampleArtwork } = await import('/src/artworkPalette.ts' as string)
    const pixels = new Uint8ClampedArray(Array.from({ length: 72 * 72 }, (_, i) => { const x = i % 72, y = Math.floor(i / 72); return [15 + x * 3, 20 + y * 2, 180 - x, 255] }).flat())
    const palette = sampleArtwork(pixels)!
    const fixtures = [false, true].map(fallback => {
      const container = document.createElement('div'); container.style.cssText = 'position:fixed;width:640px;height:360px;inset:0'
      const canvas = document.createElement('canvas'); container.append(canvas); document.body.append(container)
      if (fallback) Object.defineProperty(canvas, 'getContext', { value: function(type: string, options?: unknown) { return type === 'webgl' ? null : HTMLCanvasElement.prototype.getContext.call(this, type as any, options as any) } })
      const engine = createArtworkFlow(canvas, false); engine.palette(palette)
      return { container, engine, canvas }
    })
    ;(window as any).__fallbackFixture = { fixtures, sample: () => fixtures.map(({ container, canvas }) => {
      const source = container.querySelector<HTMLCanvasElement>('.artwork-background-fallback') || canvas
      const copy = document.createElement('canvas'); copy.width = 96; copy.height = 54
      const ctx = copy.getContext('2d')!; ctx.drawImage(source, 0, 0, 96, 54); return [...ctx.getImageData(0, 0, 96, 54).data]
    }) }
  })
  await page.clock.runFor(100)
  const compare = () => page.evaluate(() => {
    const [gpu, cpu] = (window as any).__fallbackFixture.sample() as number[][]
    return gpu.reduce((sum, value, i) => sum + Math.abs(value - cpu[i]), 0) / gpu.length
  })
  expect(await compare()).toBeLessThan(2)
  await page.evaluate(() => (window as any).__fallbackFixture.fixtures.forEach((value: any) => value.engine.moving(true)))
  await page.clock.runFor(1200)
  expect(await compare()).toBeLessThan(2)
  await page.evaluate(() => (window as any).__fallbackFixture.fixtures.forEach((value: any) => value.engine.moving(false)))
  await page.clock.runFor(100)
  const before = await page.evaluate(() => (window as any).__fallbackFixture.sample())
  await page.clock.runFor(500)
  expect(await page.evaluate(() => (window as any).__fallbackFixture.sample())).toEqual(before)
  await page.evaluate(() => (window as any).__fallbackFixture.fixtures.forEach((value: any) => { value.engine.dispose(); value.container.remove() }))
})

test('background edge padding does not magnify the visible colour field', async ({ page }) => {
  await setup(page)
  await page.clock.install()
  await page.evaluate(async () => {
    const { createArtworkFlow } = await import('/src/artworkFlow.ts' as string)
    const { sampleArtwork } = await import('/src/artworkPalette.ts' as string)
    const pixels = new Uint8ClampedArray(Array.from({ length: 72 * 72 }, (_, i) => [20 + i % 72 * 3, 20 + Math.floor(i / 72) * 2, 180 - i % 72, 255]).flat())
    const palette = sampleArtwork(pixels)!
    const fixtures = [0, 40, 80].map(padding => {
      const stage = document.createElement('div'); stage.style.cssText = 'position:fixed;inset:0 auto auto 0;width:640px;height:360px;isolation:isolate'
      const field = document.createElement('div'); field.className = 'artwork-background'; field.style.inset = `${-padding}px`
      const canvas = document.createElement('canvas'); field.append(canvas); stage.append(field); document.body.append(stage)
      const flow = createArtworkFlow(canvas, false); flow.palette(palette)
      return { stage, field, canvas, flow, padding }
    })
    ;(window as any).__paddingFixture = fixtures
  })
  await page.clock.runFor(100)
  const difference = await page.evaluate(() => {
    const frames = (window as any).__paddingFixture.map(({ canvas, field, padding }: any) => {
      const sample = document.createElement('canvas'); sample.width = 96; sample.height = 54
      const ctx = sample.getContext('2d')!
      const bounds = field.getBoundingClientRect()
      ctx.drawImage(canvas, padding / bounds.width * canvas.width, padding / bounds.height * canvas.height, 640 / bounds.width * canvas.width, 360 / bounds.height * canvas.height, 0, 0, 96, 54)
      return ctx.getImageData(0, 0, 96, 54).data
    })
    return frames.slice(1).map((frame: Uint8ClampedArray) => frame.reduce((sum, value, index) => sum + Math.abs(value - frames[0][index]), 0) / frame.length)
  })
  for (const value of difference) expect(value).toBeLessThan(2)
  await page.evaluate(() => (window as any).__paddingFixture.forEach(({ flow, stage }: any) => { flow.dispose(); stage.remove() }))
})

test('background retains the cover colour arrangement beyond its average swatches', async ({ page }) => {
  await setup(page)
  const difference = await page.evaluate(async () => {
    const { sampleArtwork } = await import('/src/artworkPalette.ts' as string)
    const { paintArtworkField, foldMotion } = await import('/src/artworkField.ts' as string)
    const images = [false, true].map(horizontal => {
      const pixels = new Uint8ClampedArray(Array.from({ length: 72 * 72 }, (_, i) => ((horizontal ? Math.floor(i / 72) : i % 72) < 36 ? [180, 95, 65, 255] : [55, 105, 175, 255])).flat())
      const palette = sampleArtwork(pixels)!
      const packed = new Float32Array([1, 0, 4, 3, 2, 5].flatMap(i => [...palette.colors[i], palette.weights[i]]))
      const image = new ImageData(96, 54)
      paintArtworkField(image, 16 / 9, foldMotion(6), packed, packed, 1, palette.surface, palette.surface)
      return image.data
    })
    return images[0].reduce((sum, value, i) => sum + Math.abs(value - images[1][i]), 0) / images[0].length
  })
  expect(difference).toBeGreaterThan(3)
})

test('small red and green accents survive a nearly black cover throughout the returning flow', async ({ page }) => {
  await setup(page)
  const frames = await page.evaluate(async () => {
    const { sampleArtwork } = await import('/src/artworkPalette.ts' as string)
    const { paintArtworkField, foldMotion } = await import('/src/artworkField.ts' as string)
    const pixels = new Uint8ClampedArray(Array.from({ length: 72 * 72 }, (_, i) => {
      const x = i % 72, y = Math.floor(i / 72)
      return x >= 15 && x < 23 && y >= 18 && y < 26 ? [187, 38, 59, 255]
        : x >= 50 && x < 58 && y >= 44 && y < 52 ? [41, 167, 97, 255] : [7, 7, 9, 255]
    }).flat())
    const palette = sampleArtwork(pixels)!
    const packed = new Float32Array([1, 0, 4, 3, 2, 5].flatMap(i => [...palette.colors[i], palette.weights[i]]))
    return [0, 6, 12, 24, 80].map(time => {
      const image = new ImageData(160, 90)
      paintArtworkField(image, 16 / 9, foldMotion(time), packed, packed, 1, palette.surface)
      let chromatic = 0, dark = 0, red = 0, green = 0
      for (let i = 0; i < image.data.length; i += 4) {
        const [r, g, b] = image.data.slice(i, i + 3)
        if (Math.max(r, g, b) - Math.min(r, g, b) > 30) chromatic++
        if (Math.max(r, g, b) < 20) dark++
        if (r - Math.max(g, b) > 30) red++
        if (g - Math.max(r, b) > 30) green++
      }
      const n = image.width * image.height
      return { chromatic: chromatic / n, dark: dark / n, red: red / n, green: green / n }
    })
  })
  for (const frame of frames) {
    expect(frame.chromatic).toBeGreaterThan(.08)
    expect(frame.dark).toBeGreaterThan(.4)
  }
  expect(Math.max(...frames.map(frame => frame.red))).toBeGreaterThan(.1)
  expect(Math.max(...frames.map(frame => frame.green))).toBeGreaterThan(.05)
})

test('a white artwork border does not wash out coloured photography while a white-only cover stays bright', async ({ page }) => {
  await setup(page)
  const result = await page.evaluate(async () => {
    const { sampleArtwork } = await import('/src/artworkPalette.ts' as string)
    const { paintArtworkField, foldMotion } = await import('/src/artworkField.ts' as string)
    const pixels = new Uint8ClampedArray(Array.from({ length: 72 * 72 }, (_, i) => {
      const y = Math.floor(i / 72), x = i % 72
      return y < 14 || y >= 58 ? [250, 250, 250, 255] : x < 36 ? [180, 110, 150, 255] : [35, 22, 46, 255]
    }).flat())
    const palette = sampleArtwork(pixels)!
    const neutral = palette.colors.reduce((sum: number, color: number[], index: number) => sum + (Math.max(...color) > .2 && Math.max(...color) - Math.min(...color) < .02 ? palette.weights[index] : 0), 0)
    const packed = new Float32Array([1, 0, 4, 3, 2, 5].flatMap(i => [...palette.colors[i], palette.weights[i]]))
    const image = new ImageData(160, 116)
    paintArtworkField(image, 1216 / 888, foldMotion(6), packed, packed, 1, palette.surface)
    let coloured = 0
    for (let i = 0; i < image.data.length; i += 4) if (Math.max(...image.data.slice(i, i + 3)) - Math.min(...image.data.slice(i, i + 3)) > 25) coloured++
    const white = sampleArtwork(new Uint8ClampedArray(Array.from({ length: 72 * 72 }, () => [250, 250, 250, 255]).flat()))!
    return { neutral, coloured: coloured / (image.width * image.height), white: Math.max(...white.colors.map((color: number[]) => color[0])) }
  })
  expect(result.neutral).toBeLessThan(.2)
  expect(result.coloured).toBeGreaterThan(.45)
  expect(result.white).toBeGreaterThan(.68)
})

test('a small warm accent cannot replace the dominant dark blue background', async ({ page }) => {
  await setup(page)
  const frames = await page.evaluate(async () => {
    const { sampleArtwork } = await import('/src/artworkPalette.ts' as string)
    const { paintArtworkField, foldMotion } = await import('/src/artworkField.ts' as string)
    const pixels = new Uint8ClampedArray(Array.from({ length: 72 * 72 }, (_, i) => {
      const x = i % 72, y = Math.floor(i / 72)
      return x >= 32 && x < 40 && y >= 54 && y < 62 ? [236, 172, 63, 255] : x < 40 ? [28, 30, 50, 255] : [53, 65, 112, 255]
    }).flat())
    const palette = sampleArtwork(pixels)!, packed = new Float32Array([1, 0, 4, 3, 2, 5].flatMap(i => [...palette.colors[i], palette.weights[i]]))
    return [0, 6, 12, 24].map(time => {
      const image = new ImageData(160, 116)
      paintArtworkField(image, 1216 / 888, foldMotion(time), packed, packed, 1, palette.surface)
      let blue = 0, warm = 0
      for (let i = 0; i < image.data.length; i += 4) {
        const [r, g, b] = image.data.slice(i, i + 3)
        if (b - Math.max(r, g) > 20) blue++
        if (r - b > 30 && g > b) warm++
      }
      return { blue: blue / (image.width * image.height), warm: warm / (image.width * image.height) }
    })
  })
  for (const frame of frames) { expect(frame.blue).toBeGreaterThan(.3); expect(frame.warm).toBeLessThan(.3) }
})

test('a later Apple cover response cannot replace lyrics from the user-preferred provider', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sequoia.preferences', JSON.stringify({ lyricPriority: ['netease', 'apple', 'amll', 'qq', 'lrclib'] }))
    window.desktop = { isDesktop: true, external: () => {}, control: async () => {},
      appleResources: async () => ({ authorized: true, generation: 1 }),
      mediaSession: async () => ({ current: 'Spotify', sessions: [{ id: 'Spotify', title: 'Custom order fixture', artist: 'Artist', duration: 180, position: 6, status: 'Playing' }] }),
      mediaAssets: async kind => {
        if (kind === 'lyrics') return { text: '[00:00]自选网易云歌词', provider: '网易云音乐' }
        if (kind === 'cover') { await new Promise(resolve => setTimeout(resolve, 600)); return { text: '[00:00]稍后返回的官方歌词', provider: 'Apple Music' } }
        return {}
      },
    }
  })
  await page.goto('/')
  await expect(page.locator('.lyric-line.active')).toHaveText('自选网易云歌词')
  await page.waitForTimeout(900)
  await expect(page.locator('.lyric-line.active')).toHaveText('自选网易云歌词')
})

test('leading provider headers become intro space while real lyrics retain their timestamps', async ({ page }) => {
  await page.addInitScript(() => {
    window.desktop = { isDesktop: true, external: () => {}, control: async () => {},
      mediaSession: async () => ({ current: 'Spotify', sessions: [{ id: 'Spotify', title: '静静的生活', artist: 'Huang Stanley / Cheer Chen', duration: 180, position: 1, status: 'Playing' }] }),
      mediaAssets: async kind => kind === 'lyrics' ? { text: '[00:00]静静的生活 - 黄立行 (Huang Stanley)/陈绮贞 (Cheer Chen)\n[00:01]作词：作者甲\n[00:02]作曲：作者乙\n[00:12]旋转以后静静坐着\n[00:20]静静的生活', provider: 'QQ 音乐', format: 'lrc' } : {},
    }
  })
  await page.goto('/')
  await expect(page.locator('.reference-prelude.active')).toBeVisible()
  await expect(page.locator('.reference-line')).toHaveCount(2)
  await expect(page.locator('.reference-line').first()).toHaveText('旋转以后静静坐着')
  await expect(page.locator('.reference-line').first()).toHaveAttribute('title', '跳转到 0:12')
  await expect(page.locator('.reference-credit')).toContainText('作词：作者甲')
  await page.reload()
  await expect(page.locator('.reference-line')).toHaveCount(2)
  await expect(page.locator('.reference-prelude.active')).toBeVisible()
})

test('intro dots, wrapped lines, resizing and reopening lyrics keep the same singing position', async ({ page }) => {
  await setup(page)
  const wrapped = '這是一句很長很長需要換行的歌詞 用來確認換行後第一行依然停留在相同的位置'
  await page.locator('input[type=file][accept^=".lrc"]').setInputFiles({ name: 'layout.lrc', mimeType: 'text/plain', buffer: Buffer.from(`[00:10]第一句\n[00:15]${wrapped}\n[00:25]最後一句`) })
  await expect(page.locator('.reference-prelude.active')).toBeVisible()
  const aligned = () => page.evaluate(() => {
    const line = document.querySelector<HTMLElement>('.reference-line.active') || document.querySelector<HTMLElement>('.reference-prelude.active')!
    const style = getComputedStyle(line), height = parseFloat(style.lineHeight)
    const center = Number.isFinite(height) ? parseFloat(style.paddingTop) + height / 2 : line.offsetHeight / 2
    return Math.abs(line.getBoundingClientRect().top + center - innerHeight / 2)
  })
  await expect.poll(aligned).toBeLessThan(2)
  await page.evaluate(() => { (window as any).__mediaFixture.position = 16 })
  await expect(page.locator('.reference-line.active')).toHaveText(wrapped)
  await expect.poll(aligned).toBeLessThan(2)
  await page.setViewportSize({ width: 1100, height: 680 })
  await expect.poll(aligned).toBeLessThan(2)
  await page.mouse.move(550, 550)
  await page.getByRole('button', { name: '隐藏歌词', exact: true }).click()
  await expect(page.locator('.reference-lyrics')).toHaveCount(0)
  await page.getByRole('button', { name: '显示歌词', exact: true }).click()
  await expect.poll(aligned).toBeLessThan(2)
})

test('TTML uses only paragraph boundaries and ignores nested timing for complete sentences', async ({ page }) => {
  await setup(page)
  const result = await page.evaluate(async () => {
    const { parseLyrics } = await import('/src/library.ts' as string)
    const ttml = '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Word"><body><div begin="20s" end="40s"><p begin="20s" end="23s"><span begin="20s" end="21s">Apple</span> <span begin="21s" end="23s">words</span></p><p begin="30s" end="35s">Second line</p></div><div begin="90s" end="100s"><p begin="90s" end="95s">Final verse</p></div></body></tt>'
    const official = parseLyrics(ttml, 120, 'song')
    const imported = parseLyrics(ttml, 120)
    const standard = parseLyrics('<tt xmlns="http://www.w3.org/ns/ttml"><body><div begin="20s"><p begin="5s" end="10s"><span begin="1s" end="2s">Relative</span></p></div></body></tt>', 120, 'relative')
    const changed = parseLyrics(ttml.replace('begin="21s" end="23s"', 'begin="1000s" end="2000s"'), 120, 'song')
    return { official, imported, standard, changed }
  })
  expect(result.official.map((line: any) => line.start)).toEqual([20, 30, 90])
  expect(result.official[0]).toEqual({ text: 'Apple words', start: 20, end: 23 })
  expect(result.changed).toEqual(result.official)
  expect(result.imported.map((line: any) => line.start)).toEqual([20, 30, 90])
  expect(result.standard[0].start).toBe(25)
  expect(result.standard[0]).toEqual({ text: 'Relative', start: 25, end: 30 })
})

async function seedMedia(page: Page, item: any) {
  await page.route('**/cache-seed', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Cache fixture</title>' }))
  await page.goto('/cache-seed')
  await page.evaluate(item => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('sequoia-music', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('media', { keyPath: 'id' })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const database = open.result, transaction = database.transaction('media', 'readwrite')
      transaction.objectStore('media').put(item)
      transaction.oncomplete = () => { database.close(); resolve() }
      transaction.onerror = () => reject(transaction.error)
    }
  }), item)
}

test('old Apple timing caches refresh and official motion plays with the native Apple image as poster', async ({ page }) => {
  await seedMedia(page, { id: 'system:artist|apple timing fixture', lyrics: [{ text: '旧错误时间轴', start: 190, end: 120 }], lyricsCredit: 'Apple Music · 逐词歌词', remoteVideo: './artwork/afterglow.webm', remoteVideoAt: Date.now(), imageWidth: 1200, imageHeight: 1200 })
  await page.addInitScript(() => {
    const calls: string[] = []; (window as any).__timingCalls = calls
    window.desktop = { isDesktop: true, control: async () => {}, external: () => {},
      appleResources: async () => ({ open: true, authorized: true, storefrontId: 'tr', generation: 1 }),
      mediaSession: async () => ({ current: 'AppleMusic', sessions: [{ id: 'AppleMusic', title: 'Apple timing fixture', artist: 'Artist', duration: 120, position: 21, status: 'Playing', artwork: './artwork/night.svg', artworkWidth: 200, artworkHeight: 200, canSeek: false }] }),
      mediaAssets: async kind => { calls.push(kind); return kind === 'lyrics' ? { text: '<tt xmlns="http://www.w3.org/ns/ttml"><body><div begin="20s"><p begin="20s" end="25s">正确的官方时间轴</p></div></body></tt>', provider: 'Apple Music', format: 'ttml' } : { artwork: './artwork/afterglow.svg', video: './artwork/afterglow.webm', provider: 'Apple Music' } },
    }
  })
  await page.goto('/')
  await expect(page.locator('.reference-line.active')).toHaveText('正确的官方时间轴')
  await expect(page.locator('.reference-artwork video')).toBeVisible()
  await expect(page.locator('.reference-artwork video')).toHaveAttribute('poster', './artwork/night.svg')
  expect(await page.evaluate(() => (window as any).__timingCalls.filter((call: string) => call === 'cover').length)).toBeGreaterThan(0)
})

test('legacy imported caches migrate to sentence records and drop unsupported preferences', async ({ page }) => {
  const legacyLine = { text: '缓存完整一句', translation: 'Complete cached sentence', start: 0, end: 180, words: [{ text: '缓存', start: 0, end: 3 }, { text: '完整一句', start: 3, end: 180 }] }
  await seedMedia(page, { id: 'system:fixture artist|fixture song', lyrics: [legacyLine], track: { lyrics: [legacyLine] }, lyricsCredit: '本地导入歌词' })
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ wordGlow: true, fontSize: 38 })))
  await setup(page)
  await expect(page.locator('.reference-line.active .reference-line-text')).toHaveText('缓存完整一句')
  await expect(page.locator('.reference-line-text > *')).toHaveCount(0)
  const stored = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => { const open = indexedDB.open('sequoia-music'); open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error) })
    const record: any = await new Promise((resolve, reject) => { const req = database.transaction('media').objectStore('media').get('system:fixture artist|fixture song'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error) })
    const version = database.version; database.close()
    return { record, version, prefs: JSON.parse(localStorage.getItem('sequoia.preferences') || '{}') }
  })
  expect(stored.version).toBe(3)
  const sentence = { text: '缓存完整一句', start: 0, end: 180 }
  expect(stored.record.lyrics).toEqual([sentence])
  expect(stored.record.track.lyrics).toEqual([sentence])
  expect(stored.prefs).not.toHaveProperty('wordGlow')
  expect(stored.prefs.fontSize).toBe(38)
  await page.reload()
  await expect(page.locator('.reference-line.active .reference-line-text')).toHaveText('缓存完整一句')
  await expect(page.locator('.reference-line-text > *')).toHaveCount(0)
})

test('the playback clock rejects rounded regressions, stale samples and old positions after a seek', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const { MediaClock } = await import('/src/mediaClock.ts' as string)
    const clock = new MediaClock()
    const source = { id: 'AppleMusic', title: 'Clock test', artist: 'Artist', position: 5.7, duration: 180, status: 'Playing' }
    clock.accept(source, 0, 0, 0)
    const first = clock.read(400)
    clock.accept({ ...source, position: 5.9 }, 400, 0, 400)
    const corrected = clock.read(400)
    clock.accept({ ...source, position: 6 }, 800, 0, 800)
    const boundary = clock.read(800)
    clock.accept({ ...source, position: 4 }, 850, 0, 200)
    const stale = clock.read(850)
    const token = clock.beginSeek(30, 900)
    clock.accept({ ...source, position: 6 }, 1100, 0, 1100)
    const duringSeek = clock.read(1100)
    clock.finishSeek(token, true, 30.4, 1300)
    clock.accept({ ...source, position: 6.5 }, 1500, 0, 1500)
    const afterSeek = clock.read(1500)
    clock.accept({ ...source, position: 30.8 }, 1700, 0, 1700)
    clock.accept({ ...source, position: 3 }, 1800, 0, 1800)
    const backwardsSeek = clock.read(1800)
    const old = clock.beginSeek(60, 1900), latest = clock.beginSeek(10, 1950)
    const oldIgnored = !clock.finishSeek(old, true, 60, 2000)
    const latestFinished = clock.finishSeek(latest, true, 10, 2000)
    return { first, corrected, boundary, stale, duringSeek, afterSeek, backwardsSeek, oldIgnored, latestFinished, final: clock.read(2000) }
  })
  expect(result.corrected).toBeGreaterThanOrEqual(result.first)
  expect(result.boundary).toBeGreaterThanOrEqual(result.corrected)
  expect(result.stale).toBeGreaterThanOrEqual(result.boundary)
  expect(result.duringSeek).toBeCloseTo(30.2)
  expect(result.afterSeek).toBeCloseTo(30.6)
  expect(result.backwardsSeek).toBe(3)
  expect(result.oldIgnored).toBe(true)
  expect(result.latestFinished).toBe(true)
  expect(result.final).toBeGreaterThanOrEqual(10)
  expect(result.final).toBeLessThan(10.1)
})

test('lyrics stay blank while loading, then fade in at their correct position', async ({ page }) => {
  await setupScheduledAssets(page)
  await expect(page.locator('.reference-lyrics')).toHaveText('')
  await expect(page.locator('.reference-empty')).toHaveCount(0)
  await expect(page.locator('.reference-lyric-content')).toHaveCount(0)
  await expect(page.locator('.reference-line.active')).toHaveText('过时的第一首歌词')
  await expect(page.locator('.reference-lyric-content')).toHaveCSS('animation-name', 'lyric-content-in')
})

test('a failed lyric seek restores real time and never starts playback as though it succeeded', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => { const state = (window as any).__mediaFixture; state.rejectSeek = true; state.status = 'Paused' })
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '第三句歌词', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('没有完成跳转')
  await expect(page.locator('.reference-line.active')).toHaveText('第二句歌词')
  expect(await page.evaluate(() => (window as any).__mediaFixture.calls.some((call: any) => call.operation === 'play'))).toBe(false)
})

test('rounded native progress cannot switch a lyric back to an earlier line during playback', async ({ page }) => {
  await page.addInitScript(() => {
    const began = performance.now()
    const state = { history: [] as string[] }; (window as any).__jitterFixture = state
    window.desktop = { isDesktop: true, control: async () => {}, external: () => {},
      mediaSession: async () => ({ current: 'AppleMusic', sessions: [{ id: 'AppleMusic', title: 'Jitter Song', artist: 'Artist', position: Math.floor(4.8 + (performance.now() - began) / 1000), duration: 60, status: 'Playing' }] }),
      mediaAssets: async kind => kind === 'lyrics' ? { text: '[00:00]第一句\n[00:05.20]第二句\n[00:06.20]第三句\n[00:07.20]第四句', provider: 'Fixture' } : {},
    }
    new MutationObserver(() => { const text = document.querySelector('.reference-line.active')?.textContent; if (text && state.history.at(-1) !== text) state.history.push(text) }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] })
  })
  await page.goto('/')
  await expect(page.locator('.reference-line.active')).toHaveText('第四句', { timeout: 6000 })
  const history = await page.evaluate(() => (window as any).__jitterFixture.history)
  const indices = history.map((text: string) => ['第一句', '第二句', '第三句', '第四句'].indexOf(text))
  expect(indices.length).toBeGreaterThanOrEqual(3)
  expect(indices).toEqual([...indices].sort((a, b) => a - b))
})

test('the settings popover stays within a compact window and closes on an outside click', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1000, height: 600 })
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  const menu = page.getByRole('dialog', { name: '歌词与背景设置', exact: true })
  await expect(menu).toBeVisible()
  const box = (await menu.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(15)
  expect(box.y + box.height).toBeLessThanOrEqual(600)
  await page.getByRole('checkbox', { name: '流体背景', exact: true }).uncheck()
  await expect(page.getByRole('checkbox', { name: '流体背景', exact: true })).not.toBeChecked()
  await page.mouse.click(850, 100)
  await expect(menu).toHaveCount(0)
})

test('an unconfirmed Apple seek never previews a fake target position', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const { MediaClock } = await import('/src/mediaClock.ts' as string)
    const c = new MediaClock(), source = { id: 'AppleMusic', title: 'Background', position: 10, duration: 100, status: 'Playing' }
    c.accept(source, 0, 0)
    const token = c.beginSeek(70, 100, false)
    const pending = c.read(300)
    c.accept({ ...source, position: 10.5 }, 500, 0, 500)
    c.finishSeek(token, false, undefined, 800)
    const failed = c.read(800)
    const next = c.beginSeek(60, 900, false)
    c.finishSeek(next, true, 60.1, 1100)
    return { pending, failed, success: c.read(1100) }
  })
  expect(result.pending).toBeCloseTo(10.3)
  expect(result.failed).toBeCloseTo(10.8)
  expect(result.success).toBeCloseTo(60.1)
})

test('dragging lyric priorities reloads the first provider and persists its order and separate cache', async ({ page }) => {
  await page.addInitScript(() => {
    const calls: any[] = []; (window as any).__providerCalls = calls
    window.desktop = { isDesktop: true, external: () => {}, control: async () => {},
      mediaSession: async () => ({ current: 'Spotify', sessions: [{ id: 'Spotify', title: 'Provider fixture', artist: 'Artist', position: 6, duration: 180, status: 'Playing', artwork: './artwork/night.svg', artworkWidth: 1200 }] }),
      mediaAssets: async (kind, payload: any) => {
        const preferred = payload.lyricPriority?.[0]
        calls.push({ kind, order: payload.lyricPriority, source: payload.playbackSource })
        if (kind !== 'lyrics') return {}
        return { text: `[00:00]${preferred === 'netease' ? '网易云选择歌词' : '自动选择歌词'}`, provider: preferred === 'netease' ? '网易云音乐' : 'QQ 音乐', format: 'lrc' }
      },
    }
  })
  await page.goto('/')
  await expect(page.locator('.reference-line.active')).toHaveText('自动选择歌词')
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  const list = page.getByRole('list', { name: '词源优先级', exact: true })
  await list.locator('[data-source=netease]').dragTo(list.locator('[data-source=apple]'))
  await expect(list.locator('.lyric-priority-name')).toHaveText(['网易云音乐', 'Apple Music', 'AMLL', 'QQ 音乐', 'LRCLIB'])
  await expect(page.locator('.reference-line.active')).toHaveText('网易云选择歌词')
  await expect(page.locator('.reference-credit')).toHaveText('演唱：Artist')
  expect(await page.evaluate(() => (window as any).__providerCalls.some((call: any) => call.kind === 'lyrics' && call.order[0] === 'netease' && call.source === 'Spotify'))).toBe(true)
  await page.reload()
  await expect(page.locator('.reference-line.active')).toHaveText('网易云选择歌词')
  expect(await page.evaluate(() => (window as any).__providerCalls.filter((call: any) => call.kind === 'lyrics').length)).toBe(0)
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  await expect(list.locator('.lyric-priority-name').first()).toHaveText('网易云音乐')
  await page.getByRole('button', { name: '调整Apple Music优先级', exact: true }).focus()
  await page.keyboard.press('ArrowUp')
  await expect(list.locator('.lyric-priority-name').first()).toHaveText('Apple Music')
  await expect(page.locator('.reference-line.active')).toHaveText('自动选择歌词')
})

test('Apple seek displays the top glass capsule without sending a control or changing the line', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as any).__appleControlCount = 0
    window.desktop = { isDesktop: true, control: async () => {}, external: () => {},
      mediaSession: async action => { if (action === 'control') { (window as any).__appleControlCount++; return { ok: false } } return { current: 'AppleMusic', sessions: [{ id: 'AppleMusic', title: 'Background failure', artist: 'Artist', position: 6, duration: 180, status: 'Playing', canSeek: false }] } },
      mediaAssets: async kind => kind === 'lyrics' ? { text: '[00:00]保持当前句\n[00:12]未确认的目标句', provider: 'Fixture' } : {},
    }
  })
  await page.goto('/')
  await expect(page.locator('.reference-line.active')).toHaveText('保持当前句')
  await page.getByRole('button', { name: '未确认的目标句', exact: true }).click()
  await page.waitForTimeout(150)
  await expect(page.locator('.reference-line.active')).toHaveText('保持当前句')
  await expect(page.getByRole('status')).toContainText('AppleMusic不支持进度跳转')
  await expect(page.locator('.seek-notice')).toHaveCSS('top', '24px')
  await expect(page.locator('.seek-notice')).toHaveCSS('border-radius', '999px')
  expect(await page.evaluate(() => (window as any).__appleControlCount)).toBe(0)
  await expect(page.locator('.reference-line.active')).toHaveText('保持当前句')
  await page.getByRole('button', { name: '关闭提示', exact: true }).click()
  const seek = (await page.getByRole('slider', { name: '播放进度', exact: true }).boundingBox())!
  await page.mouse.move(seek.x + seek.width * .7, seek.y + seek.height / 2)
  await page.mouse.down()
  await expect(page.locator('.seek-notice')).toContainText('AppleMusic不支持进度跳转')
  await expect(page.locator('.reference-seek')).toHaveAttribute('data-scrubbing', 'false')
  await page.mouse.up()
  expect(await page.evaluate(() => (window as any).__appleControlCount)).toBe(0)
})

test('Spotify lyric click starts scrolling immediately, settles smoothly before acknowledgement and ignores its old position', async ({ page }) => {
  await page.addInitScript(() => {
    const state = { position: 6, acknowledged: false }; (window as any).__fastSeekFixture = state
    window.desktop = { isDesktop: true, control: async () => {}, external: () => {},
      mediaSession: async (action, payload: any) => {
        if (action === 'control') { await new Promise(resolve => setTimeout(resolve, 1600)); state.position = payload.value; state.acknowledged = true; return { ok: true, confirmed: false, position: 6 } }
        return { current: 'Spotify', sessions: [{ id: 'Spotify', title: 'Fast jump', artist: 'Artist', duration: 180, position: state.position, status: 'Playing' }] }
      },
      mediaAssets: async kind => kind === 'lyrics' ? { text: '[00:00]第一句\n[00:05]第二句\n[00:12]第三句', provider: 'Fixture' } : {},
    }
  })
  await page.goto('/')
  await expect(page.locator('.reference-line.active')).toHaveText('第二句')
  await page.evaluate(() => document.fonts.ready)
  await page.locator('.reference-scroll').hover(); await page.mouse.wheel(0, -100)
  const immediate = await page.getByRole('button', { name: '第三句', exact: true }).evaluate(async button => {
    const anchor = (line: HTMLElement) => { const style = getComputedStyle(line); return line.getBoundingClientRect().top + parseFloat(style.paddingTop) + parseFloat(style.lineHeight) / 2 - innerHeight / 2 }
    const initialAnchor = anchor(button)
    const start = performance.now(); button.click()
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const active = document.querySelector<HTMLElement>('.reference-line.active')!, style = getComputedStyle(active)
    return { text: active.textContent, initialAnchor, footerTransform: getComputedStyle(document.querySelector('.reference-credit')!).transform, elapsed: performance.now() - start, acknowledged: (window as any).__fastSeekFixture.acknowledged, anchor: active.getBoundingClientRect().top + parseFloat(style.paddingTop) + parseFloat(style.lineHeight) / 2 - innerHeight / 2 }
  })
  expect(immediate.text).toBe('第三句')
  expect(immediate.acknowledged).toBe(false)
  expect(immediate.footerTransform).not.toBe('none')
  expect(immediate.elapsed).toBeLessThan(200)
  expect(Math.abs(immediate.anchor)).toBeGreaterThan(2)
  expect(Math.abs(immediate.anchor)).toBeLessThan(Math.abs(immediate.initialAnchor))
  await expect.poll(() => page.locator('.reference-line.active').evaluate(line => {
    const style = getComputedStyle(line)
    return Math.abs(line.getBoundingClientRect().top + parseFloat(style.paddingTop) + parseFloat(style.lineHeight) / 2 - innerHeight / 2)
  })).toBeLessThan(2)
  expect(await page.evaluate(() => (window as any).__fastSeekFixture.acknowledged)).toBe(false)
  await expect.poll(() => page.evaluate(() => (window as any).__fastSeekFixture.acknowledged)).toBe(true)
  await expect(page.locator('.reference-line.active')).toHaveText('第三句')
})

test('maximized and fullscreen are separate and F/Escape use native window commands', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__nativeMaximized = true })
  await setup(page)
  await expect(page.getByRole('button', { name: '进入全屏', exact: true })).toHaveCount(1)
  await page.keyboard.press('f')
  await expect(page.getByRole('button', { name: '退出全屏', exact: true })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '进入全屏', exact: true })).toHaveCount(1)
  expect(await page.evaluate(() => (window as any).__mediaFixture.calls.filter((call: any) => call.kind === 'window').map((call: any) => call.action))).toEqual(['fullscreen','windowed'])
})

test('left source tools hide in fullscreen even when disconnected or previously focused', async ({ page }) => {
  await setup(page)
  await page.mouse.move(700, 600)
  const tools = page.locator('.reference-source-tools')
  await expect(tools).toHaveCSS('opacity', '0')
  await page.locator('.reference-source-zone').hover()
  await expect(tools).toHaveCSS('opacity', '1')
  await page.getByRole('button', { name: '选择系统播放源', exact: true }).click()
  await page.getByRole('button', { name: '关闭播放源选择', exact: true }).click()
  await page.keyboard.press('f')
  await expect(page.getByRole('button', { name: '退出全屏', exact: true })).toHaveCount(1)
  await page.mouse.move(700, 600)
  await expect(tools).toHaveCSS('opacity', '0')
  await page.mouse.move(1410, 90)
  await expect(page.locator('.reference-window-tools')).toHaveCSS('opacity', '1')
  await expect(tools).toHaveCSS('opacity', '0')
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: '选择系统播放源', exact: true }).focus()
  await expect(tools).toHaveCSS('opacity', '1')
  await page.mouse.move(700, 600)
  await expect(tools).toHaveCSS('opacity', '0')
})

test('legacy locked lyric preferences migrate to automatic matching', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sequoia.preferences', JSON.stringify({ lyricSource: 'netease' })))
  await setup(page)
  await expect(page.locator('.reference-line.active')).toHaveText('第二句歌词')
  await page.getByRole('button', { name: '歌曲更多选项', exact: true }).click()
  await expect(page.getByRole('list', { name: '词源优先级', exact: true }).locator('.lyric-priority-name')).toHaveText(['Apple Music', 'AMLL', 'QQ 音乐', '网易云音乐', 'LRCLIB'])
})
