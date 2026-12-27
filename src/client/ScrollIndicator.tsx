import { useLayoutEffect, useRef } from 'react'
import type { PointerEvent, RefObject } from 'react'

export default function ScrollIndicator({ content }: { content: RefObject<HTMLDivElement | null> }) {
  const track = useRef<HTMLDivElement>(null)
  const handle = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const page = content.current, viewport = page?.parentElement
    const rail = track.current, thumb = handle.current
    if (!page || !viewport || !thumb || !rail) return
    const update = () => {
      const room = viewport.scrollHeight - viewport.clientHeight
      const height = rail.clientHeight
      thumb.hidden = room <= 1 || height <= 26
      if (thumb.hidden) return
      const size = Math.max(26, Math.round(height * viewport.clientHeight / viewport.scrollHeight))
      const y = (height - size) * Math.min(1, viewport.scrollTop / room)
      thumb.style.height = size + 'px'
      thumb.style.transform = 'translateY(' + y + 'px)'
    }
    const resize = new ResizeObserver(update)
    resize.observe(page)
    resize.observe(viewport)
    resize.observe(rail)
    viewport.addEventListener('scroll', update, { passive: true })
    update()
    return () => { resize.disconnect(); viewport.removeEventListener('scroll', update) }
  }, [content])
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    const viewport = content.current?.parentElement
    const travel = (track.current?.clientHeight || 0) - (handle.current?.clientHeight || 0)
    if (!start || !viewport || travel <= 0) return
    viewport.scrollTop = start.top + (event.clientY - start.y) * (viewport.scrollHeight - viewport.clientHeight) / travel
  }
  return <div className="scroll-indicator" ref={track} aria-hidden="true">
    <div className="scroll-indicator-thumb" ref={handle} hidden
      onPointerDown={event => {
        if (event.button !== 0) return
        drag.current = { y: event.clientY, top: content.current?.parentElement?.scrollTop || 0 }
        event.currentTarget.setPointerCapture(event.pointerId)
        event.preventDefault()
      }}
      onPointerMove={move}
      onLostPointerCapture={() => { drag.current = null }} />
  </div>
}
