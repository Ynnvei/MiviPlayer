import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useSurfaceMotion } from './useSurfaceMotion'

export default function GlassDetails({ label, summary, children, className = '', inline = false }: { label: string; summary: ReactNode; children: ReactNode; className?: string; inline?: boolean }) {
  const [open, setOpen] = useState(false), holder = useRef<HTMLDetailsElement>(null)
  const surface = useSurfaceMotion<HTMLDivElement>(open)
  useEffect(() => {
    if (!open || inline) return
    const dismiss = (event: PointerEvent) => { if (!holder.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open, inline])
  return <details ref={holder} className={`${className} glass-details`} open={surface.mounted} data-open={open} onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); holder.current?.querySelector('summary')?.focus() } }}>
    <summary aria-label={label} aria-expanded={open} onClick={event => { event.preventDefault(); setOpen(value => !value) }}>{summary}</summary>
    {surface.mounted && <div ref={surface.ref} className={`motion-surface ${inline ? 'glass-inline' : 'glass-popover'}`} data-open={open} aria-hidden={!open} inert={!open} onClick={event => { if (!inline && (event.target as HTMLElement).closest('button')) setOpen(false) }}>{children}</div>}
  </details>
}
