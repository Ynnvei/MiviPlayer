import { useCallback, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { ContentDestination } from './useContentTransition'

type Entry<T, S> = { page: T; key: string; snapshot: S; top: number; horizontal: number[] }

export function usePageHistory<T extends string, S>(page: T, content: RefObject<HTMLDivElement | null>, change: (page: T, key?: string, destination?: ContentDestination) => void, capture: () => S, restore: (snapshot: S) => void) {
  const entries = useRef<Entry<T, S>[]>([]), current = useRef({ page, key: '' })
  const latest = useRef({ page, capture, restore }); latest.current = { page, capture, restore }
  const [depth, setDepth] = useState(0)
  const visit = useCallback((next: T, key = '') => {
    if (current.current.page === next && current.current.key === key) return
    const root = content.current?.parentElement
    // Rapid clicks can replace a destination before it was ever displayed.
    if (latest.current.page === current.current.page) {
      entries.current.push({ ...current.current, snapshot: latest.current.capture(), top: root?.scrollTop || 0, horizontal: root ? [...root.querySelectorAll('.featured-grid')].map(node => node.scrollLeft) : [] })
      if (entries.current.length > 40) entries.current.shift()
    }
    current.current = { page: next, key }; setDepth(entries.current.length); change(next, key)
  }, [change, content])
  const back = useCallback(() => {
    const entry = entries.current.pop()
    if (!entry) return
    current.current = { page: entry.page, key: entry.key }; setDepth(entries.current.length)
    change(entry.page, entry.key, { top: entry.top, horizontal: entry.horizontal, restore: () => latest.current.restore(entry.snapshot) })
  }, [change])
  const clear = useCallback(() => { entries.current = []; setDepth(0) }, [])
  return { visit, back, clear, canGoBack: depth > 0 }
}
