import type { BackgroundStyle } from './types'
import type { AmlNativeRenderer } from './vendor/amll-background'

// Upstream drawing, with one host clock for pause, visibility and 60/120 limits.
export function createAmlFlow(host: HTMLDivElement, style: BackgroundStyle, initialMoving: boolean, initialRate: number, initialTransition = initialMoving) {
  const canvas = document.createElement('canvas')
  host.append(canvas)
  let renderer: AmlNativeRenderer | null = null
  let fallback: ReturnType<typeof import('./artworkMeshFlow').createMeshFlow> | null = null
  let fallbackCanvas: HTMLCanvasElement | null = null
  let disposed = false, moving = initialMoving, frame = 0, last = 0, next = 0, phase = 0, request = 0
  let rate = initialRate, image: HTMLImageElement | null = null
  let hasArtwork = false, transitions = initialTransition, remainingTransition = 0
  const interval = () => 1000 / (rate >= 120 ? 120 : 60)
  const draw = (now: number) => {
    frame = 0
    if (disposed || document.hidden || !renderer) return
    if (now + .25 < next) { frame = requestAnimationFrame(draw); return }
    next = Math.max(next + interval(), now)
    const dt = Math.min(100, Math.max(0, now - (last || now)))
    last = now
    if (moving) phase += dt * .70
    remainingTransition = Math.max(0, remainingTransition - dt)
    renderer.render(phase, dt, !transitions || (!moving && !remainingTransition), moving ? dt : 0)
    if (hasArtwork && !host.hasAttribute('data-artwork-ready')) host.dataset.artworkReady = 'true'
    if (moving || remainingTransition) frame = requestAnimationFrame(draw)
  }
  const refresh = () => { if (!frame && !disposed && !document.hidden && renderer) frame = requestAnimationFrame(draw) }
  const resize = () => {
    if (renderer) renderer.setRenderScale(Math.min(.75, 960 / Math.max(1, host.clientWidth * window.devicePixelRatio)))
    refresh()
  }
  const apply = async () => {
    const current = image, generation = request
    if (!current || disposed) return
    if (renderer) {
      try { await renderer.setAlbum(current) } catch { return }
            if (!disposed && generation === request) {
        remainingTransition = hasArtwork && transitions ? 2400 : 0
        hasArtwork = true
        if (!moving) { last = 0; next = 0 }
        refresh()
      }
    } else if (fallback) {
      try {
        const { extractMeshPalette } = await import('./artworkMeshPalette')
        if (disposed || generation !== request) return
        const sample = document.createElement('canvas'); sample.width = sample.height = 128
        const ctx = sample.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(current, 0, 0, 128, 128)
        const palette = extractMeshPalette(ctx.getImageData(0, 0, 128, 128).data)
        if (palette) {
          fallback.palette(palette)
          host.dataset.artworkReady = 'true'
        }
      } catch { /* Retain the neutral fallback. */ }
    }
  }
  const visibility = () => {
    cancelAnimationFrame(frame); frame = 0; last = 0; next = 0
    if (!document.hidden) refresh()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  document.addEventListener('visibilitychange', visibility)
  void import('./vendor/amll-background').then(async ({ createAmlRenderer }) => {
    if (disposed) return
    try {
      renderer = createAmlRenderer(canvas, style)
      host.dataset.renderer = `amll-${style}`
      resize()
    } catch (error) {
      console.warn('AMLL background unavailable; using Canvas.', error)
      // A failed WebGL constructor can leave its observer attached. The vendor
      // bridge cleans that case before the Canvas fallback takes over.
      canvas.remove()
      const replacement = document.createElement('canvas'); host.append(replacement)
      fallbackCanvas = replacement
      const { createMeshFlow } = await import('./artworkMeshFlow')
      if (disposed) { replacement.remove(); return }
      fallback = createMeshFlow(replacement, moving, rate, transitions)
      host.dataset.renderer = 'canvas'
    }
    await apply()
  }).catch(() => { /* Leave the plain neutral backdrop if the module cannot load. */ })
  return {
    artwork(url: string) {
      const generation = ++request
      if (!url) return
      const nextImage = new Image(); nextImage.crossOrigin = 'anonymous'
      nextImage.onload = () => {
        if (disposed || generation !== request) return
        image = nextImage
        void apply()
      }
      nextImage.src = url
    },
    moving(value: boolean) {
      moving = value; last = 0; next = 0
      cancelAnimationFrame(frame); frame = 0
      fallback?.moving(value)
      refresh()
    },
    transitions(value: boolean) {
      transitions = value
      if (!value) remainingTransition = 0
      fallback?.transitions(value)
      refresh()
    },
    frameRate(value: number) { rate = value; next = 0; fallback?.frameRate(value); refresh() },
    dispose() {
      disposed = true; ++request
      cancelAnimationFrame(frame); observer.disconnect()
      document.removeEventListener('visibilitychange', visibility)
      delete host.dataset.artworkReady
      renderer?.dispose(); fallback?.dispose(); canvas.remove(); fallbackCanvas?.remove()
    },
  }
}
