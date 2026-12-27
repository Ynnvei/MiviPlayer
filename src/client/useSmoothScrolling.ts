import { useEffect } from 'react'

export function useSmoothScrolling(enabled: boolean, maximumFrameRate: number) {
  useEffect(() => {
    if (!enabled) return
    let frame = 0, last = 0, nextFrame = 0, target = 0, scroll: HTMLElement | null = null
    const cancel = () => { cancelAnimationFrame(frame); frame = 0; scroll = null; last = 0; nextFrame = 0 }
    const tick = (now: number) => {
      frame = 0
      if (!scroll?.isConnected || document.hidden) { cancel(); return }
      if (now + .25 < nextFrame) { frame = requestAnimationFrame(tick); return }
      const elapsed = Math.min(40, last ? now - last : 1000 / maximumFrameRate); last = now; nextFrame = Math.max(nextFrame + 1000 / maximumFrameRate, now)
      target = Math.max(0, Math.min(target, scroll.scrollHeight - scroll.clientHeight))
      const distance = target - scroll.scrollTop
      scroll.scrollTop = Math.abs(distance) < .6 ? target : scroll.scrollTop + distance * (1 - Math.exp(-elapsed / 72))
      if (Math.abs(target - scroll.scrollTop) > .6) frame = requestAnimationFrame(tick)
      else cancel()
    }
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.defaultPrevented) return
      const node = (event.target as HTMLElement).closest<HTMLElement>('.client-scroll,.sidebar-navigation,.client-queue')
      if (!node || node.scrollHeight <= node.clientHeight || !event.deltaY) return
      // Preserve the operating system's fine touchpad momentum; smooth the
      // discrete notches from a mouse wheel without stacking two inertias.
      if (!event.deltaMode && Math.abs(event.deltaY) < 40) { cancel(); return }
      if (scroll !== node) { cancel(); scroll = node; target = node.scrollTop }
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1)
      target = Math.max(0, Math.min(target + delta, node.scrollHeight - node.clientHeight))
      event.preventDefault()
      if (!frame) frame = requestAnimationFrame(tick)
    }
    document.addEventListener('wheel', wheel, { passive: false })
    document.addEventListener('pointerdown', cancel, true); document.addEventListener('keydown', cancel, true)
    return () => { cancel(); document.removeEventListener('wheel', wheel); document.removeEventListener('pointerdown', cancel, true); document.removeEventListener('keydown', cancel, true) }
  }, [enabled, maximumFrameRate])
}
