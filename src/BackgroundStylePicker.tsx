import { Check } from 'lucide-react'
import type { BackgroundStyle } from './types'
import './background-style.css'

export default function BackgroundStylePicker({ value = 'mesh', change }: { value?: BackgroundStyle; change: (style: BackgroundStyle) => void }) {
  return <div className="background-style-picker"><span>背景样式</span><div role="radiogroup" aria-label="背景样式">{([{ id: 'mesh', label: '网格流体' }, { id: 'pixi', label: '旋转流体' }] as const).map(item => <button type="button" role="radio" aria-checked={value === item.id} key={item.id} onClick={() => change(item.id)}><span>{item.label}</span>{value === item.id && <Check size={14} />}</button>)}</div></div>
}
