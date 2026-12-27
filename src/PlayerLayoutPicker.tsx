import { Monitor, Tablet } from 'lucide-react'
import type { PlayerLayout } from './types'
import './background-style.css'

export default function PlayerLayoutPicker({ value = 'macos', change, highlight = true, setHighlight }: { value?: PlayerLayout; highlight?: boolean; setHighlight: (value: boolean) => void; change: (layout: PlayerLayout) => void }) {
  return <div className="background-style-picker player-layout-picker">
    <span>播放器样式</span>
    <div role="radiogroup" aria-label="播放器样式">
      {([{ id: 'macos', label: 'macOS', Icon: Monitor }, { id: 'ipad', label: 'iPad', Icon: Tablet }] as const).map(({ id, label, Icon }) =>
        <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => change(id)}>
          <Icon size={16} aria-hidden="true"/>{label}
        </button>
      )}
    </div>
    {value === 'ipad' && <label className="setting-row ipad-highlight-option">
      <span>逐字歌词<small>优先使用原始时间，只有整句时按句长估算</small></span>
      <input type="checkbox" aria-label="逐字歌词" checked={highlight} onChange={event => setHighlight(event.target.checked)}/>
    </label>}
  </div>
}
