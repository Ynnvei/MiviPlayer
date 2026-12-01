import { Clock3, FileText, Image, LogOut, Music2, RefreshCw, RotateCcw, SlidersHorizontal, Type, Waves, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { Preferences } from './types'
import LyricPriority from './LyricPriority'
import { normalizeLyricPriority } from './lyricSources'
import { version } from '../package.json'

type Props = {
  open: boolean;
  prefs: Preferences; setPrefs: Dispatch<SetStateAction<Preferences>>; close: () => void;
  connected: boolean; connecting: boolean; accountMessage: string; resourceStatus?: string;
  connect: () => void; logout: () => void; retry?: () => void; chooseVersion?: () => void;
  importLyrics: () => void; importCover: () => void; credit: string; coverCredit: string; nativeCover?: boolean;
}
export default function LyricsOptions(p: Props) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const element = event.target as HTMLElement
      if (p.open && !root.current?.contains(element) && !element.closest('.reference-more')) p.close()
    }
    window.addEventListener('pointerdown', outside)
    return () => window.removeEventListener('pointerdown', outside)
  }, [p.close, p.open])
  return <div className="lyrics-options apple-popover" ref={root} role="dialog" aria-label="歌词与背景设置" data-open={p.open} aria-hidden={!p.open}>
    <header><div><SlidersHorizontal size={15} /><strong>歌词与背景</strong></div><button onClick={p.close} aria-label="关闭歌词设置"><X size={14} /></button></header>
    <section className="popover-account">
      <img className="popover-music-icon" src="./apple-music.png" alt="" />
      <div><strong>Apple Music</strong><span className="popover-account-state" title={p.accountMessage}><i data-connected={p.connected} />{p.connecting ? '正在连接…' : p.connected ? '已连接' : '连接官方歌词'}</span></div>
      <button className="popover-connect" onClick={p.connect} disabled={p.connecting}>{p.connected ? '账户' : '连接'}</button>
    </section>
    <LyricPriority order={normalizeLyricPriority(p.prefs.lyricPriority, p.prefs.lyricSource)} onChange={lyricPriority => p.setPrefs(value => ({ ...value, lyricPriority }))} />
    <div className="popover-group popover-actions">
      {p.retry && <button onClick={p.retry}><RefreshCw size={15} /><span>重新获取歌词</span></button>}
      {p.chooseVersion && <button onClick={p.chooseVersion}><Music2 size={15} /><span>选择歌曲版本…</span></button>}
      <button onClick={p.importLyrics}><FileText size={15} /><span>导入歌词…</span><kbd>⌃ L</kbd></button>
      <button onClick={p.importCover} disabled={p.nativeCover}><Image size={15} /><span>{p.nativeCover ? '封面跟随 Apple Music' : '导入封面…'}</span></button>
    </div>
    <div className="popover-group popover-adjustments">
      <label className="popover-slider-row"><div><Type size={16} /><span>歌词大小</span><output>{p.prefs.fontSize}</output></div><input aria-label="歌词字号" type="range" min="28" max="50" value={p.prefs.fontSize} onChange={e => p.setPrefs(value => ({ ...value, fontSize: +e.target.value }))} /></label>
      <label className="popover-slider-row"><div><Clock3 size={15} /><span>时间偏移</span><output>{p.prefs.lyricOffset > 0 ? '+' : ''}{p.prefs.lyricOffset.toFixed(2)} 秒</output></div><input aria-label="歌词时间微调" type="range" min="-5" max="5" step=".05" value={p.prefs.lyricOffset} onChange={e => p.setPrefs(value => ({ ...value, lyricOffset: +e.target.value }))} /></label>
      <button className="popover-reset" onClick={() => p.setPrefs(value => ({ ...value, lyricOffset: 0 }))}><RotateCcw size={12} />歌词偏移归零</button>
    </div>
    <div className="popover-group">
      <label className="popover-switch-row"><Waves size={16} /><span>流体背景</span><input type="checkbox" aria-label="流体背景" checked={p.prefs.fluid} onChange={e => p.setPrefs(value => ({ ...value, fluid: e.target.checked }))} /><i aria-hidden="true" /></label>
    </div>
    <footer className="popover-footnote"><span>{p.credit}</span><span>{p.coverCredit}</span>{p.resourceStatus && <span>{p.resourceStatus}</span>}<span className="popover-version">MiviPlayer {version}</span></footer>
    {p.connected && <button className="popover-logout" onClick={p.logout}><LogOut size={13} />退出 Apple Music 账户</button>}
  </div>
}
