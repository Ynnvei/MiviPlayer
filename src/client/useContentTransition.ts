import { useCallback, useLayoutEffect, useRef, useState } from 'react'

export type ContentDestination = { top?: number; horizontal?: number[]; restore?: () => void }
export const spring = 'linear(0, .18 8%, .6 21%, .93 36%, 1.065 53%, 1.025 72%, .997 89%, 1)'
const entranceItems = [
  '.reference-page-heading', '.reference-page-title', '.page-intro', '.reference-collection-header',
  '.detail-image[data-square=true] > .official-cover', '.detail-title', '.artist-hero:not(.detail-hero)', '.featured-heading', '.section-heading', '.search-result-heading', '.search-filters',
  '.search-top-card', '.featured-poster', '.music-card', '.song-entry', '.client-empty', '.connect-banner',
].join(',')

export function useContentTransition<T extends string>(initial: T) {
  const [visit, setVisit] = useState({ page: initial, id: 0 })
  const content = useRef<HTMLDivElement>(null)
  const pending = useRef<ContentDestination | null>(null)
  const change = useCallback((page: T, _key = '', destination: ContentDestination = {}) => {
    pending.current = destination
    destination.restore?.()
    // Different collections and searches can share a page component.
    setVisit(previous => ({ page, id: previous.id + 1 }))
  }, [])

  useLayoutEffect(() => {
    const node = content.current?.parentElement, saved = pending.current
    if (!node || !saved) return
    pending.current = null
    const apply = () => {
      node.scrollTop = saved.top || 0
      node.querySelectorAll('.featured-grid').forEach((grid, index) => { grid.scrollLeft = saved.horizontal?.[index] || 0 })
    }
    apply()
    // Windowed lists update their spacers after measuring the real rows.
    let frame = requestAnimationFrame(() => { apply(); frame = requestAnimationFrame(apply) })
    return () => cancelAnimationFrame(frame)
  }, [visit])
  return { ...visit, change, content }
}

export function usePageEntrance(route: Pick<ReturnType<typeof useContentTransition>, 'id' | 'content'>, motion: boolean, loading: boolean) {
  const { id, content } = route
  const [entering, setEntering] = useState(false)
  const batch = useRef({ id: 0, seen: new WeakSet<Element>(), animations: new Set<Animation>() })

  useLayoutEffect(() => {
    const current = { id, seen: new WeakSet<Element>(), animations: new Set<Animation>() }
    batch.current = current
    setEntering(false)
    return () => {
      for (const animation of current.animations) animation.cancel()
      current.animations.clear()
    }
  }, [id, motion])

  // Run once for the new page and once for newly arrived network results.
  // Neither scroll events nor playback clock updates trigger layout reads.
  useLayoutEffect(() => {
    const root = content.current, viewport = root?.parentElement
    if (!id || !motion || !root || !viewport) return
    const current = batch.current
    const bounds = viewport.getBoundingClientRect()
    const items: HTMLElement[] = []
    for (const item of root.querySelectorAll<HTMLElement>(entranceItems)) {
      if (current.seen.has(item) || item.parentElement?.closest(entranceItems)) continue
      current.seen.add(item)
      const rect = item.getBoundingClientRect()
      if (rect.width && rect.height && rect.bottom > bounds.top && rect.top < bounds.bottom && rect.right > bounds.left && rect.left < bounds.right) items.push(item)
      if (items.length === 22) break
    }
    if (!items.length) return
    setEntering(true)
    items.forEach((item, index) => {
      const delay = Math.min(index * 22, 120)
      const options = { delay, fill: 'backwards' as const }
      for (const animation of [
        item.animate([{ opacity: 0 }, { opacity: 1 }], { ...options, duration: 245, easing: 'ease-out' }),
        item.animate([{ translate: '0 22px' }, { translate: '0 0' }], { ...options, duration: 470, easing: spring }),
      ]) {
        current.animations.add(animation)
        const finish = () => {
          if (current.animations.delete(animation) && !current.animations.size && current === batch.current) setEntering(false)
        }
        void animation.finished.then(finish, finish)
      }
    })
  }, [id, motion, loading, content])
  return entering ? 'entering' : 'idle'
}
