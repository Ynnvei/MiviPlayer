import type { CSSProperties, InputHTMLAttributes, ReactNode } from 'react'
import './capsule-slider.css'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { vertical?: boolean; icon?: ReactNode }

// The native range remains the accessible keyboard/pointer control. Its visual
// surface is one clipped, filled capsule, matching the iPhone volume control.
export default function CapsuleSlider({ vertical = false, icon, className = '', style, value, min = 0, max = 100, ...input }: Props) {
  const fraction = Math.max(0,Math.min(1,(Number(value)-Number(min))/(Number(max)-Number(min) || 1)))
  return <span className={`iphone-capsule ${className}`} data-orientation={vertical ? 'vertical' : 'horizontal'} data-low={fraction < .24} style={{ ...style, '--capsule-fill': `${fraction*100}%` } as CSSProperties}>
    <span className="iphone-capsule-fill" aria-hidden="true" />
    {icon && <span className="iphone-capsule-icon" aria-hidden="true">{icon}</span>}
    <input {...input} type="range" min={min} max={max} value={value} aria-orientation={vertical ? 'vertical' : 'horizontal'} />
  </span>
}
