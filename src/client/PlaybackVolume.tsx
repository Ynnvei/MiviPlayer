import { useEffect, useRef, useState } from 'react'
import { Volume2 } from 'lucide-react'
import { useSurfaceMotion } from './useSurfaceMotion'
import CapsuleSlider from '../CapsuleSlider'

export default function PlaybackVolume({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [open, setOpen] = useState(false), holder = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  const surface = useSurfaceMotion<HTMLDivElement>(open)
  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => { if (!holder.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])
  return <div className="client-volume" ref={holder} onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus() } }}>
    <button ref={trigger} aria-label="音量设置" title="音量" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(value => !value)}><Volume2 size={18} /></button>
    {surface.mounted && <div ref={surface.ref} className="volume-capsule motion-surface" role="dialog" aria-label="音量调节" data-open={open} aria-hidden={!open} inert={!open}>
      <CapsuleSlider vertical icon={<Volume2 size={24} />} aria-label="音量" aria-valuetext={`${Math.round(value*100)}%`} min="0" max="1" step=".01" value={value} onChange={event => onChange(+event.target.value)} />
    </div>}
  </div>
}
