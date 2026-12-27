import { spring } from './useContentTransition'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'

export const SurfaceMotionContext = createContext(true)
export function useStableCallback<T extends (...args: any[]) => any>(callback: T): T {
  const latest = useRef(callback); latest.current = callback
  return useCallback(((...args: Parameters<T>) => latest.current(...args)) as T, [])
}

// Keep the closing DOM until the animation finishes, and reverse from its
// current frame if the user changes direction before it has settled.
export function useSurfaceMotion<T extends HTMLElement>(open: boolean, enabled?: boolean, variant: 'panel' | 'fade' = 'panel') {
  const context = useContext(SurfaceMotionContext), motion = enabled ?? context
  const [present, setPresent] = useState(open)
  const ref = useRef<T>(null), animation = useRef<Animation | null>(null), revision = useRef(0)
  const animationNode = useRef<T | null>(null)
  const mounted = open || present
  useLayoutEffect(() => {
    const node = ref.current, ticket = ++revision.current
    if (open) setPresent(true)
    if (!node) return
    const current = animation.current && animationNode.current === node ? getComputedStyle(node) : null
    const frame = current ? { opacity: current.opacity, transform: current.transform } : null
    animation.current?.cancel(); animation.current = null
    if (!motion) { setPresent(open); return }
    const hidden = { opacity: 0, transform: variant === 'fade' ? 'none' : 'translateY(13px)' }
    const shown = { opacity: 1, transform: 'translateY(0px)' }
    animation.current = node.animate([frame || (open ? hidden : shown), open ? shown : hidden], { duration: open ? 360 : 210, easing: open ? spring : 'cubic-bezier(.4,0,.6,1)', fill: 'both' })
    animationNode.current = node
    void animation.current.finished.then(() => {
      if (ticket !== revision.current) return
      // Keep the invisible end frame until React removes this node. Cancelling
      // before the removal would restore the base opacity for one frame.
      if (!open) { setPresent(false); return }
      animation.current?.cancel(); animation.current = null
      animationNode.current = null
    }).catch(() => {})
  }, [open, motion, variant])
  useEffect(() => () => { revision.current++; animation.current?.cancel() }, [])
  return { mounted, ref, open }
}

export function changeApplicationMode(url: string, motion: boolean) {
  const node = document.getElementById('root')
  if (!motion || !node) { window.location.href = url; return }
  void node.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 -12px' }], { duration: 180, easing: 'ease-in', fill: 'forwards' }).finished.then(() => { window.location.href = url })
}
