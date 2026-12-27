import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

// Slow only the row choreography; the playback clock stays real-time.
const LYRIC_MOTION_SPEED = .64

export function useMotionAllowed(enabled: boolean) {
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)')
    const changed = () => setReduced(query.matches)
    query.addEventListener('change', changed)
    return () => query.removeEventListener('change', changed)
  }, [])
  return enabled && !reduced
}

// Keep native scrolling for browsing, but give each following line its own spring.
// Scrolling the whole column with scroll-behavior makes every line move rigidly.
export function useLyricMotion({ scroller, lines, prelude, footer, active, follow, motion, identity, revision, visible, jump }: {
  scroller: RefObject<HTMLDivElement | null>; lines: RefObject<(HTMLButtonElement | null)[]>;
  prelude: RefObject<HTMLDivElement | null>; footer: RefObject<HTMLDivElement | null>; active: number; follow: boolean; motion: boolean;
  identity: string; revision: unknown; visible: boolean; jump: number;
}) {
  const previous = useRef('')
  const previousRevision = useRef<unknown>(undefined)
  const wasVisible = useRef(false)
  const animation = useRef(0)
  const springs = useRef(new Map<HTMLElement, { y: number; velocity: number; delay: number }>())
  const [layout, setLayout] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(() => setLayout(value => value + 1))
    if (scroller.current) observer.observe(scroller.current)
    if (scroller.current?.firstElementChild) observer.observe(scroller.current.firstElementChild)
    return () => observer.disconnect()
  }, [scroller, revision, visible])
  useLayoutEffect(() => {
    const container = scroller.current
    const anchor = active < 0 ? prelude.current || lines.current[0] : lines.current[active]
    cancelAnimationFrame(animation.current)
    const nodes = [prelude.current, ...lines.current, footer.current].filter((node): node is HTMLDivElement | HTMLButtonElement => !!node)
    if (!visible || !container || !anchor || !follow) {
      for (const node of nodes) node.style.removeProperty('transform')
      springs.current.clear()
      if (!visible) wasVisible.current = false
      return
    }
    const before = nodes.map(node => node.getBoundingClientRect().top)
    const geometry = nodes.map(node => ({ top: node.offsetTop, height: node.offsetHeight }))
    const bounds = container.getBoundingClientRect()
    const style = getComputedStyle(anchor)
    // The first line of a wrapped sentence keeps the same singing position.
    const lineHeight = parseFloat(style.lineHeight)
    const firstLineCenter = Number.isFinite(lineHeight) ? parseFloat(style.paddingTop) + lineHeight / 2 : anchor.offsetHeight / 2
    const target = Math.max(0, anchor.offsetTop + firstLineCenter - bounds.height * .5)
    container.scrollTop = target
    const next = new Map<HTMLElement, { y: number; velocity: number; delay: number }>()
    const animate = motion && previous.current === identity && previousRevision.current === revision && wasVisible.current
    previous.current = identity
    previousRevision.current = revision; wasVisible.current = visible
    nodes.forEach((node, index) => {
      const natural = bounds.top + geometry[index].top - container.scrollTop
      const y = before[index] - natural
      const visible = natural < bounds.bottom + 180 && natural + geometry[index].height > bounds.top - 180
      if (animate && visible && Math.abs(y) > .25) {
        const row = node === prelude.current ? -1 : node === footer.current ? lines.current.length : index - (prelude.current ? 1 : 0)
        const old = springs.current.get(node)
        const velocity = old && old.velocity * y < 0 ? old.velocity : 0
        const delay = Math.min(90, Math.max(0, row - active) * 20) / LYRIC_MOTION_SPEED
        next.set(node, { y: Math.max(-bounds.height, Math.min(bounds.height, y)), velocity, delay })
        node.style.transform = `translate3d(0, ${next.get(node)!.y}px, 0)`
      } else node.style.removeProperty('transform')
    })
    springs.current = next
    const omega = 16 * LYRIC_MOTION_SPEED
    let last = performance.now()
    const step = (now: number) => {
      const elapsed = Math.max(0, now - last); last = now
      for (const [node, spring] of springs.current) {
        const dt = Math.max(0, elapsed - Math.max(0, spring.delay)) / 1000
        spring.delay = Math.max(0, spring.delay - elapsed)
        const decay = Math.exp(-omega * dt), coefficient = spring.velocity + omega * spring.y
        spring.y = (spring.y + coefficient * dt) * decay
        spring.velocity = (spring.velocity - omega * coefficient * dt) * decay
        if (Math.abs(spring.y) < .15 && Math.abs(spring.velocity) < 1.5) {
          node.style.removeProperty('transform'); springs.current.delete(node)
        } else node.style.transform = `translate3d(0, ${spring.y.toFixed(3)}px, 0)`
      }
      if (springs.current.size) animation.current = requestAnimationFrame(step)
    }
    if (next.size) animation.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(animation.current)
  }, [active, follow, identity, revision, motion, layout, visible, jump, scroller, lines, prelude, footer])
}

