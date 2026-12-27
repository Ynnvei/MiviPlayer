import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpLeft, LoaderCircle, Search } from 'lucide-react'
import { searchSuggestions } from './catalog'
import type { MediaItem } from './types'
import { useSurfaceMotion } from './useSurfaceMotion'
import './search-suggestions.css'

export default function SearchBox({ query, setQuery, region, inputRef, submit, choose, onArtist }: { query: string; setQuery: (query: string) => void; region: string; inputRef: RefObject<HTMLInputElement | null>; submit: (event?: FormEvent) => void; choose: (item: MediaItem, items: MediaItem[]) => void; onArtist: (item: MediaItem) => void }) {
  const form = useRef<HTMLFormElement>(null)
  const [focused, setFocused] = useState(false), [items, setItems] = useState<MediaItem[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [active, setActive] = useState(-1), [position, setPosition] = useState({ top: 0, left: 0, width: 340 })
  const open = focused && !!query.trim(), surface = useSurfaceMotion<HTMLDivElement>(open)
  const term = query.trim().slice(0, 160)
  useEffect(() => {
    if (!open || !region) return
    let live = true
    setBusy(true); setError(''); setItems([]); setActive(-1)
    const timer = setTimeout(() => {
      void searchSuggestions(region, term).then(value => { if (live) setItems(value) }).catch(() => { if (live) setError('暂时无法搜索，请稍后重试。') }).finally(() => { if (live) setBusy(false) })
    }, 180)
    return () => { live = false; clearTimeout(timer) }
  }, [open, region, term])
  useLayoutEffect(() => {
    if (!open || !form.current) return
    const measure = () => { const box = form.current!.getBoundingClientRect(), width = Math.min(380, innerWidth - box.left - 16); setPosition({ top: box.bottom + 8, left: box.left, width }) }
    measure()
    const observer = new ResizeObserver(measure); observer.observe(form.current)
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [open])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { const node = event.target as Node; if (!form.current?.contains(node) && !surface.ref.current?.contains(node)) setFocused(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  const select = (item: MediaItem) => { setFocused(false); choose(item, items) }
  const searchAll = (event?: FormEvent) => { setFocused(false); submit(event) }
  const portal = inputRef.current?.closest('.music-client')
  return <><form ref={form} className="client-search" onSubmit={event => { event.preventDefault(); if (open && active >= 0 && items[active]) select(items[active]); else searchAll(event) }}><Search size={20}/><input ref={inputRef} value={query} onChange={event => { setQuery(event.target.value); setFocused(true) }} onFocus={() => setFocused(true)} onBlur={event => { if (!surface.ref.current?.contains(event.relatedTarget as Node)) setFocused(false) }} placeholder="搜索" aria-label="搜索 Apple Music" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? 'sidebar-search-results' : undefined} aria-activedescendant={open && active >= 0 ? `sidebar-search-result-${active}` : undefined} onKeyDown={event => {
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setFocused(false) }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); setFocused(true); if (items.length) setActive(value => event.key === 'ArrowDown' ? (value + 1) % items.length : (value - 1 + items.length) % items.length) }
  }}/></form>{surface.mounted && portal && createPortal(<div ref={surface.ref} className="search-suggestions glass-surface motion-surface" style={position} data-open={open} aria-hidden={!open} inert={!open} onPointerDown={event => event.preventDefault()}>
    <div className="suggestions-heading"><span>搜索结果</span>{busy && <LoaderCircle size={15} className="spin"/>}</div>
    <div id="sidebar-search-results" role="listbox" aria-label="即时搜索结果" aria-busy={busy}>{items.map((item,index) => <div key={item.key} id={`sidebar-search-result-${index}`} role="option" aria-selected={active === index} tabIndex={-1} onPointerMove={() => setActive(index)} onClick={() => select(item)}><img src={item.artwork} alt="" onError={event => { event.currentTarget.src = './artwork/placeholder.svg' }}/><span><strong>{item.title}</strong><small>{{song:'歌曲',album:'专辑',artist:'艺人',playlist:'歌单',station:'电台'}[item.kind]}{['song','album'].includes(item.kind) ? <> · <button className="media-text-link" aria-label={`打开艺人 ${item.artist}`} onClick={event => { event.stopPropagation(); setFocused(false); onArtist(item) }}>{item.artist}</button></> : item.kind === 'artist' ? '' : ` · ${item.artist}`}</small></span><ArrowUpLeft size={15}/></div>)}</div>
    {!items.length && <p role="status">{busy ? '正在搜索…' : error || '没有找到相关音乐'}</p>}
    <button type="button" className="suggestions-all" tabIndex={-1} onClick={() => searchAll()}>查看全部搜索结果</button>
  </div>, portal)}</>
}
