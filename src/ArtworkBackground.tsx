import { useEffect, useRef } from 'react'
import { sampleArtwork } from './artworkPalette'
import { createArtworkFlow } from './artworkFlow'

export default function ArtworkBackground({ artwork, moving }: { artwork: string; moving: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<ReturnType<typeof createArtworkFlow> | null>(null)
  useEffect(() => {
    if (!canvas.current) return
    engine.current = createArtworkFlow(canvas.current, moving)
    return () => { engine.current?.dispose(); engine.current = null }
  }, [])
  useEffect(() => { engine.current?.moving(moving) }, [moving])
  useEffect(() => {
    let live = true
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      try {
        const sample = document.createElement('canvas'); sample.width = sample.height = 72
        const ctx = sample.getContext('2d', { willReadFrequently: true }); if (!ctx) return
        ctx.drawImage(image, 0, 0, 72, 72)
        const palette = sampleArtwork(ctx.getImageData(0, 0, 72, 72).data)
        if (live && palette) engine.current?.palette(palette)
      } catch { /* A cross-origin cover can still be shown even if it cannot be sampled. */ }
    }
    image.src = artwork
    return () => { live = false; image.onload = null }
  }, [artwork])
  return <div className="artwork-background" aria-hidden="true"><canvas ref={canvas} /></div>
}
