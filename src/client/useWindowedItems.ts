import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export function useWindowedItems(count: number, grid = false) {
  const host = useRef<HTMLDivElement>(null), enabled = count > 160
  const [window, setWindow] = useState({ start: 0, end: 45, columns: grid ? 5 : 1, rowHeight: grid ? 255 : 66, gap: 0 })
  const previousMetrics = useRef(window); previousMetrics.current = window
  const pinnedEnd = useRef(false)
  const anchor = useRef<{ scroll: HTMLElement; bottom: boolean; at: number; top: number; item: number; fraction: number } | null>(null)
  useLayoutEffect(() => {
    const saved = anchor.current; anchor.current = null
    if (!saved) return
    if (saved.bottom && pinnedEnd.current) { saved.scroll.scrollTop = saved.scroll.scrollHeight; return }
    if (Math.abs(saved.scroll.scrollTop-saved.at) > 3) return
    if (saved.bottom) return
    else saved.scroll.scrollTop = saved.top+(Math.floor(saved.item/window.columns)+saved.fraction)*window.rowHeight
  }, [window.rowHeight,window.columns])
  useLayoutEffect(() => {
    if (!enabled || !host.current) return
    const node = host.current, scroll = node.closest<HTMLElement>('.client-scroll, .client-queue')
    if (!scroll) return
    let frame = 0
    const measure = () => {
      frame = 0
      const body = node.querySelector<HTMLElement>('.windowed-body'), first = body?.firstElementChild as HTMLElement | null
      const style = body ? getComputedStyle(body) : null
      const columns = grid ? Math.max(1, style?.gridTemplateColumns.split(' ').length || 5) : 1
      const gap = grid ? parseFloat(style?.rowGap || '0') || 0 : 0
      const rowHeight = first ? first.offsetHeight + gap : grid ? 255 : 66
      if (rowHeight < 1) return
      const top = node.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop
      const atEnd = scroll.scrollTop+scroll.clientHeight >= scroll.scrollHeight-4
      if (atEnd) pinnedEnd.current = true
      const old = previousMetrics.current
      const geometryChanged = Math.abs(old.rowHeight-rowHeight) > .5 || old.columns !== columns
      if (geometryChanged && old.end >= count && scroll.scrollTop > top) pinnedEnd.current = true
      if (pinnedEnd.current) scroll.scrollTop = scroll.scrollHeight
      const offset = Math.max(0, scroll.scrollTop - top)
      if (geometryChanged && scroll.scrollTop >= top) anchor.current = { scroll, bottom: atEnd || pinnedEnd.current, at: scroll.scrollTop, top, item: Math.floor(offset/old.rowHeight)*old.columns, fraction: offset/old.rowHeight%1 }
      const startRow = Math.min(Math.max(0,Math.ceil(count/columns)-1),Math.max(0, Math.floor(offset/rowHeight)-4))
      const endRow = Math.min(Math.ceil(count/columns), Math.ceil((offset+scroll.clientHeight)/rowHeight)+5)
      const next = { start: startRow*columns, end: endRow*columns, columns, rowHeight, gap }
      setWindow(previous => Object.keys(next).every(key => Math.abs(next[key as keyof typeof next]-previous[key as keyof typeof next]) < .1) ? previous : next)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    const scrolled = () => { if (scroll.scrollTop+scroll.clientHeight >= scroll.scrollHeight-4) pinnedEnd.current = true; schedule() }
    const unpin = () => { pinnedEnd.current = false }
    const resize = new ResizeObserver(schedule); resize.observe(scroll); resize.observe(node)
    const body = node.querySelector('.windowed-body'); if (body) resize.observe(body)
    scroll.addEventListener('scroll', scrolled, { passive: true }); scroll.addEventListener('wheel',unpin,{passive:true}); scroll.addEventListener('pointerdown',unpin); scroll.addEventListener('keydown',unpin); measure()
    return () => { resize.disconnect(); scroll.removeEventListener('scroll', scrolled); scroll.removeEventListener('wheel',unpin); scroll.removeEventListener('pointerdown',unpin); scroll.removeEventListener('keydown',unpin); cancelAnimationFrame(frame) }
  }, [count, grid, enabled])
  useEffect(() => { if (!enabled) setWindow(previous => previous.start ? { ...previous, start: 0 } : previous) }, [enabled])
  return { host, enabled, start: enabled ? window.start : 0, end: enabled ? Math.min(count, window.end) : count, offset: Math.floor(window.start/window.columns)*window.rowHeight, height: Math.ceil(count/window.columns)*window.rowHeight-window.gap }
}
