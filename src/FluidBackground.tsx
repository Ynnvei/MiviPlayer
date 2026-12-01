import { useEffect, useRef } from 'react'

export default function FluidBackground({ colors, moving = true }: { colors: string[]; moving?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const palette = useRef(colors); palette.current = colors
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d', { alpha: false }); if (!ctx) return
    let frame = 0; let previous = 0; const start = performance.now()
    function draw(now: number) {
      if (!ctx) return
      if (now - previous > 32 || !moving) {
        previous = now; const t = moving ? (now - start) / 10000 : .8
        ctx.fillStyle = palette.current[3] || '#3f4b59'; ctx.fillRect(0, 0, 480, 300)
        for (let i = 0; i < 5; i++) {
          const x = 240 + Math.sin(t * .7 + i * 2.5) * 230
          const y = 150 + Math.cos(t * .55 + i * 1.8) * 170
          const r = 220 + Math.sin(t * .4 + i) * 55
          const gradient = ctx.createRadialGradient(x, y, 0, x, y, r)
          gradient.addColorStop(0, palette.current[i % palette.current.length] + 'ee')
          gradient.addColorStop(1, palette.current[i % palette.current.length] + '00')
          ctx.fillStyle = gradient; ctx.fillRect(0, 0, 480, 300)
        }
      }
      if (moving) frame = requestAnimationFrame(draw)
    }
    draw(performance.now()); return () => cancelAnimationFrame(frame)
  }, [moving, colors])
  return <div className="fluid-background" aria-hidden="true"><canvas ref={canvas} width="480" height="300" /><div className="fluid-shade" /><div className="fluid-noise" /></div>
}
