import { useCallback, useEffect, useRef, useState } from 'react'
import type { FocusEvent, PointerEvent as ReactPointerEvent } from 'react'
import { readSaved, save } from '../library'

const compactWidth = '(max-width: 1030px)'

function insideSidebar(sidebar: HTMLElement | null, target: EventTarget | null) {
  return target instanceof Element && (
    sidebar?.contains(target) || !!target.closest('.search-suggestions[data-open=true]')
  )
}

export function useSidebar() {
  const [compact, setCompact] = useState(() => matchMedia(compactWidth).matches)
  const [autoHide, setAutoHide] = useState(() => readSaved('client.autoHideSidebar', true))
  const [folded, setFolded] = useState(compact)
  const [preview, setPreview] = useState(false)
  const sidebar = useRef<HTMLElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const collapsed = folded && !preview
  const floating = !collapsed && (compact || preview)
  const clear = useCallback(() => clearTimeout(timer.current), [])
  const show = useCallback(() => { clear(); setFolded(false); setPreview(false) }, [clear])
  const hide = useCallback(() => { clear(); setFolded(true); setPreview(false) }, [clear])

  useEffect(() => {
    const query = matchMedia(compactWidth)
    const resize = () => {
      setCompact(query.matches)
      if (query.matches) hide()
      else show()
    }
    query.addEventListener('change', resize)
    return () => { query.removeEventListener('change', resize); clear() }
  }, [clear, hide, show])

  useEffect(() => {
    if (!floating) return
    const outside = (event: PointerEvent) => {
      if (!insideSidebar(sidebar.current, event.target)) hide()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !floating ||
          !insideSidebar(sidebar.current, document.activeElement)) return
      if (document.querySelector('.search-suggestions[data-open=true]')) return
      sidebar.current?.querySelector<HTMLButtonElement>('[aria-controls="client-sidebar"]')?.focus()
      hide()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape)
    }
  }, [floating, hide])

  const enter = (event: ReactPointerEvent) => {
    clear()
    if (autoHide && collapsed && event.pointerType === 'mouse') timer.current = setTimeout(() => setPreview(true), 220)
  }
  const leave = (target: EventTarget | null) => {
    if (!autoHide || collapsed || insideSidebar(sidebar.current, target)) return
    clear()
    timer.current = setTimeout(() => {
      // The search portaled outside the rail is still part of it.
      const focused = document.activeElement
      const typing = focused instanceof Element && focused.matches('input, :focus-visible')
      if (!insideSidebar(sidebar.current, focused) || !typing) hide()
    }, floating ? 260 : 800)
  }
  const changeAutoHide = (value: boolean) => {
    setAutoHide(value)
    save('client.autoHideSidebar', value)
    if (!value) show()
  }
  return {
    autoHide, changeAutoHide, collapsed, floating, show,
    toggle: collapsed ? show : hide,
    sidebarProps: {
      ref: sidebar, id: 'client-sidebar',
      onPointerEnter: enter,
      onPointerLeave: (event: ReactPointerEvent) => { clear(); leave(event.relatedTarget) },
      onBlur: (event: FocusEvent) => { if (!sidebar.current?.matches(':hover')) leave(event.relatedTarget) },
      onFocus: clear,
      onPointerUp: (event: ReactPointerEvent) => {
        if (event.pointerType === 'touch' && (event.target as Element).closest('nav button, .sidebar-playlists button')) {
          if (floating) timer.current = setTimeout(hide, 180)
          else leave(null)
        }
      },
    },
  }
}
