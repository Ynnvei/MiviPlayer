import { useLayoutEffect, useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { Volume1, Volume2 } from 'lucide-react'
import { formatTime } from './library'
import type { Playback } from './playerTypes'

type SliderProps = {
  label: string
  value: number
  max: number
  keyStep: number
  clock?: Playback['clock']
  times?: boolean
  onPreview?: (value: number) => void
  onCommit: (value: number) => void
}

function IPadSlider({ label, value, max, keyStep, clock, times, onPreview, onCommit }: SliderProps) {
  const input = useRef<HTMLInputElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const elapsed = useRef<HTMLSpanElement>(null)
  const remaining = useRef<HTMLSpanElement>(null)
  const drag = useRef<{ id: number; left: number; width: number } | null>(null)
  const shown = useRef(value)
  const read = () => clock?.getSnapshot() ?? value

  const paint = (next: number) => {
    const slider = input.current
    if (!slider || !fill.current) return
    shown.current = next
    slider.valueAsNumber = next
    fill.current.style.transform = `scaleX(${next / max})`
    const text = times ? formatTime(next) : `${Math.round(next * 100)}%`
    if (slider.getAttribute('aria-valuetext') !== text) slider.setAttribute('aria-valuetext', text)
    if (elapsed.current && elapsed.current.textContent !== text) elapsed.current.textContent = text
    const left = times ? `−${formatTime(max - next)}` : ''
    if (remaining.current && remaining.current.textContent !== left) remaining.current.textContent = left
  }

  useLayoutEffect(() => {
    const update = () => { if (!drag.current) paint(Math.min(max, Math.max(0, read()))) }
    update()
    return clock?.subscribe(update)
  }, [clock, value, max])

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const pointer = drag.current
    if (!pointer || pointer.id !== event.pointerId) return
    const next = Math.max(0, Math.min(1, (event.clientX - pointer.left) / pointer.width)) * max
    paint(next)
    onPreview?.(next)
  }
  const finish = (event: PointerEvent<HTMLDivElement>, commit: boolean) => {
    if (drag.current?.id !== event.pointerId) return
    if (commit && event.type === 'pointerup') move(event)
    drag.current = null
    delete rail.current?.dataset.dragging
    // Volume already applies previews. A cancelled seek restores live time.
    if (commit || onPreview) onCommit(shown.current)
    else paint(Math.min(max, Math.max(0, read())))
  }
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const shifts: Record<string, number> = { ArrowLeft: -keyStep, ArrowDown: -keyStep, ArrowRight: keyStep, ArrowUp: keyStep, PageUp: keyStep * 4, PageDown: -keyStep * 4 }
    const shift = shifts[event.key]
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? max : shift === undefined ? undefined : shown.current + shift
    if (next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    if (!drag.current) onCommit(Math.min(max, Math.max(0, next)))
  }
  return <>
    {times && <div className="reference-times"><span ref={elapsed}/><span ref={remaining}/></div>}
    <div ref={rail} className="ipad-slider"
      onPointerDown={event => {
        if (drag.current || event.button !== 0) return
        event.preventDefault()
        const target = event.currentTarget
        const { left, width } = target.getBoundingClientRect()
        if (!width) return
        if (event.pointerType === 'mouse') input.current?.focus({ preventScroll: true })
        target.setPointerCapture(event.pointerId)
        drag.current = { id: event.pointerId, left, width }
        target.dataset.dragging = 'true'
        move(event)
      }}
      onPointerMove={move} onPointerUp={event => finish(event, true)}
      onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}>
      <div className="ipad-slider-rail" aria-hidden="true"><div ref={fill} className="ipad-slider-fill"/></div>
      {/* Pointer input goes through the rail so touch cannot also trigger a native range change. */}
      <input ref={input} type="range" aria-label={label} min={0} max={max} step="any" defaultValue={0}
        onKeyDown={keyDown} onChange={event => { if (!drag.current) onCommit(event.currentTarget.valueAsNumber) }}/>
    </div>
  </>
}

export function IPadSeek({ player, duration, active = true }: { player: Playback; duration: number; active?: boolean }) {
  return <div className="reference-seek ipad-seek">
    <IPadSlider label="播放进度" value={active && player.clock ? 0 : player.position} clock={active ? player.clock : undefined}
      max={duration} keyStep={5} times onCommit={value => { void player.seek(value) }}/>
  </div>
}

export function IPadVolume({ value, change }: { value: number; change: (value: number) => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pending = useRef(value)
  const sent = useRef(value)
  const latestChange = useRef(change)
  latestChange.current = change
  useLayoutEffect(() => { sent.current = value }, [value])
  useLayoutEffect(() => () => clearTimeout(timer.current), [])

  const flush = () => {
    clearTimeout(timer.current)
    timer.current = undefined
    if (pending.current === sent.current) return
    sent.current = pending.current
    latestChange.current(sent.current)
  }
  return <div className="ipad-volume">
    <Volume1 size={17} aria-hidden="true"/>
    <IPadSlider label="音量" value={value} max={1} keyStep={.05}
      onPreview={value => {
        pending.current = Math.round(value * 100) / 100
        timer.current ??= setTimeout(flush, 65)
      }}
      onCommit={value => {
        pending.current = Math.round(value * 100) / 100
        flush()
      }}/>
    <Volume2 size={17} aria-hidden="true"/>
  </div>
}
