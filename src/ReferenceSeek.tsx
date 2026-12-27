import { useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { formatTime } from './library'
import type { Playback } from './playerTypes'

const noClockSubscription = () => () => {}
export default function ReferenceSeek({ player, duration, blocked = false, active = true }: { player: Playback; duration: number; blocked?: boolean; active?: boolean }) {
  const position = useSyncExternalStore(active ? player.clock?.subscribe || noClockSubscription : noClockSubscription, player.clock?.getSnapshot || (() => player.position))
  const [preview, setPreview] = useState<number | null>(null)
  const dragging = useRef(false)
  const ignorePointerChangeUntil = useRef(0)
  const value = Math.max(0, Math.min(duration, preview ?? position))
  const finish = (input: HTMLInputElement, commit: boolean) => {
    if (!dragging.current) return
    dragging.current = false
    ignorePointerChangeUntil.current = performance.now() + 150
    if (commit) player.seek(Number(input.value))
    setPreview(null)
  }
  return <div className="reference-seek" data-scrubbing={preview !== null}>
    <div className="reference-times"><span>{formatTime(value)}</span><span>−{formatTime(Math.max(0, duration - value))}</span></div>
    <div className="reference-seek-target" style={{ '--progress': `${duration ? value / duration * 100 : 0}%` } as CSSProperties}>
      <div className="reference-seek-track"><div className="reference-seek-fill" /></div>
      <div className="reference-seek-thumb" />
      <input type="range" min="0" max={duration || 1} step=".1" value={value} disabled={!duration} aria-label="播放进度" aria-valuetext={`${formatTime(value)}，共 ${formatTime(duration)}`}
        onPointerDown={e => { if (blocked) { e.preventDefault(); void player.seek(value); return }; dragging.current = true; setPreview(value); e.currentTarget.setPointerCapture(e.pointerId) }}
        onChange={e => { const next = Number(e.target.value); if (dragging.current) setPreview(next); else if (performance.now() >= ignorePointerChangeUntil.current) void player.seek(next) }}
        onKeyDown={e => { ignorePointerChangeUntil.current = 0; if (blocked && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key)) { e.preventDefault(); void player.seek(value) } }}
        onPointerUp={e => finish(e.currentTarget, true)} onPointerCancel={e => finish(e.currentTarget, false)}
        onLostPointerCapture={e => finish(e.currentTarget, true)} onBlur={e => finish(e.currentTarget, true)} />
    </div>
  </div>
}
