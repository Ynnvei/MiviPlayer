import { useId, useLayoutEffect } from 'react'
import { X } from 'lucide-react'
import { useSurfaceMotion } from './client/useSurfaceMotion'
import { formatTime } from './library'
import type { MediaCandidate } from './types'

const sources: Record<string, string> = { apple: 'Apple Music', itunes: 'Apple 公开目录', qq: 'QQ 音乐', netease: '网易云音乐' }

export default function LyricVersionPicker({ open, status, candidates, onSelect, onClose, retry }: {
  open: boolean
  status: 'idle' | 'loading' | 'ready' | 'error'
  candidates: MediaCandidate[]
  onSelect: (candidate: MediaCandidate) => void
  onClose: () => void
  retry: () => void
}) {
  const backdrop = useSurfaceMotion<HTMLDivElement>(open, undefined, 'fade')
  const panel = useSurfaceMotion<HTMLDivElement>(open)
  const heading = useId()
  useLayoutEffect(() => {
    if (!open) return
    const dialog = panel.ref.current
    dialog?.querySelector('button')?.focus({ preventScroll: true })
    return () => {
      if (!dialog?.contains(document.activeElement)) return
      dialog.closest('.companion')?.querySelector<HTMLButtonElement>('.reference-more')?.focus({ preventScroll: true })
    }
  }, [open, panel.ref])
  if (!backdrop.mounted) return null
  const versions = candidates.toSorted((a, b) => Number(b.provider === 'apple') - Number(a.provider === 'apple') || b.score - a.score)
  return <div ref={backdrop.ref} className="version-backdrop motion-surface" data-open={open} aria-hidden={!open} inert={!open} onClick={onClose}>
    <div ref={panel.ref} className="version-picker motion-surface glass-surface" data-open={open} role="dialog" aria-modal="true" aria-labelledby={heading} onClick={event => event.stopPropagation()} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
      if (event.key !== 'Tab') { event.stopPropagation(); return }
      const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])')]
      const first = buttons[0], last = buttons.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }}>
      <header><div><strong id={heading}>选择歌曲对应版本</strong><p>选取和当前播放录音一致的版本来获取同步歌词。</p></div><button type="button" onClick={onClose} aria-label="关闭版本选择"><X size={18} /></button></header>
      {versions.map(candidate => <button type="button" className="version-row" key={`${candidate.provider}:${candidate.id}`} onClick={() => onSelect(candidate)}>
        <span><strong>{candidate.title}</strong><small>{[candidate.artist, candidate.album].filter(Boolean).join(' · ')}</small></span>
        <span>{sources[candidate.provider] || candidate.provider}{candidate.duration > 0 && <small>{formatTime(candidate.duration)}</small>}</span>
      </button>)}
      {!versions.length && <p className="version-empty" role="status">{status === 'error' ? '查找失败，请重试。' : status === 'ready' ? '没有找到可选择的歌曲版本。' : '正在查找歌曲版本…'}</p>}
      {(status === 'error' || status === 'ready' && !versions.length) && <button type="button" onClick={retry}>重新搜索</button>}
    </div>
  </div>
}
