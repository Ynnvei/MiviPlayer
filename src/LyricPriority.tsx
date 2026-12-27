import { ArrowDown, ArrowUp, GripVertical, Music2, RotateCcw } from 'lucide-react'
import { useRef, useState } from 'react'
import type { LyricProvider } from './types'
import { defaultLyricPriority, lyricProviders } from './lyricSources'

export default function LyricPriority({ order, onChange }: { order: LyricProvider[]; onChange: (order: LyricProvider[]) => void }) {
  const dragging = useRef<LyricProvider | null>(null)
  const [target, setTarget] = useState<LyricProvider | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const move = (source: LyricProvider, index: number) => {
    const before = order.indexOf(source)
    if (before < 1 || before === index || index < 1 || index >= order.length) return
    const next = order.filter(item => item !== source); next.splice(index, 0, source)
    onChange(next); setAnnouncement(`${lyricProviders[source]}已移至第 ${index + 1} 位`)
  }
  return <section className="popover-group lyric-priority">
    <div className="lyric-priority-heading"><Music2 size={15} /><span>词源优先级</span><button aria-label="恢复默认词源顺序" title="恢复默认顺序" onClick={() => onChange([...defaultLyricPriority])}><RotateCcw size={12} /></button></div>
    <p className="lyric-priority-hint" id="lyric-priority-help">Apple Music 固定优先。拖动调整备用词源的查找顺序。</p>
    <ol className="lyric-priority-list" aria-label="词源优先级" aria-describedby="lyric-priority-help">
      {order.map((source, index) => <li key={source} data-source={source} data-drop-target={target === source} draggable={index > 0}
        onDragStart={event => { dragging.current = source; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', source); event.stopPropagation() }}
        onDragOver={event => { if (!dragging.current) return; event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'; setTarget(source) }}
        onDrop={event => { event.preventDefault(); event.stopPropagation(); if (dragging.current) move(dragging.current, index); dragging.current = null; setTarget(null) }}
        onDragEnd={() => { dragging.current = null; setTarget(null) }}>
        <button className="lyric-priority-grip" disabled={index === 0} aria-label={`调整${lyricProviders[source]}优先级`} title="拖动排序，或按上下方向键调整" onKeyDown={event => { if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); move(source, index + (event.key === 'ArrowUp' ? -1 : 1)) } }}><GripVertical size={15} /></button>
        <span className="lyric-priority-rank">{index + 1}</span><span className="lyric-priority-name">{lyricProviders[source]}</span>
        <button className="lyric-priority-step" aria-label={`上移${lyricProviders[source]}`} disabled={index <= 1} onClick={() => move(source, index - 1)}><ArrowUp size={13} /></button>
        <button className="lyric-priority-step" aria-label={`下移${lyricProviders[source]}`} disabled={index === 0 || index === order.length - 1} onClick={() => move(source, index + 1)}><ArrowDown size={13} /></button>
      </li>)}
    </ol>
    <span className="sr-only" role="status" aria-live="polite">{announcement}</span>
  </section>
}
