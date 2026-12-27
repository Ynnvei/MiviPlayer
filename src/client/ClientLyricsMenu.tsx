import type { CSSProperties } from 'react'
import { useArtworkTone } from './artworkTone'
import { useEffect } from 'react'
import PlayerLayoutPicker from '../PlayerLayoutPicker'
import WordLyricsToggle from '../WordLyricsToggle'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { Check, ChevronDown, Clock3, Music2, RefreshCw, RotateCcw, Settings2, Type, X } from 'lucide-react'
import type { LyricSource, Preferences, Track } from '../types'
import { useSurfaceMotion } from './useSurfaceMotion'
import CapsuleSlider from '../CapsuleSlider'
import BackgroundStylePicker from '../BackgroundStylePicker'
import GlassDetails from './GlassDetails'
import { defaultPrefs } from '../library'
import { lyricProviders } from '../lyricSources'
import { selectLyricSource, selectedLyricSource } from './lyricSelection'
import { isRomanizationLanguage, romanizationLanguages, romanizationSongKey } from '../lyricRomanization'

export default function ClientLyricsMenu({ open, prefs, setPrefs, close, retry, chooseVersion, settings, header, sourceControl, actions, credit = '', status = '', external = false, track, wordLyricsStatus }: { open: boolean; prefs: Preferences; setPrefs: Dispatch<SetStateAction<Preferences>>; close: () => void; retry: () => void; chooseVersion?: () => void; settings?: () => void; header?: ReactNode; sourceControl?: ReactNode; actions?: ReactNode; credit?: string; status?: string; external?: boolean; track?: Track; wordLyricsStatus?: string }) {
  const surface = useSurfaceMotion<HTMLDivElement>(open), root = surface.ref
  const artworkTone = useArtworkTone(external && open ? track?.artwork : undefined)
  const choice = selectedLyricSource(prefs)
  const choices = [{ id: 'auto' as LyricSource, label: '自动选择' }, ...Object.entries(lyricProviders).filter(([id]) => id !== 'apple').map(([id,label]) => ({ id: id as LyricSource, label }))]
  useEffect(() => {
    const dismiss = (event: PointerEvent) => { const target = event.target as HTMLElement; if (open && !root.current?.contains(target) && !target.closest('.reference-more,.reference-roman-language')) close() }
    window.addEventListener('pointerdown', dismiss)
    return () => window.removeEventListener('pointerdown', dismiss)
  }, [open, close])
  if (!surface.mounted) return null
  const languageKey = track?.lyrics?.some(line => /\p{Script=Han}/u.test(line.text)) ? romanizationSongKey(track) : ''
  return <div ref={root} className="client-lyrics-menu motion-surface glass-surface" data-external={external} role="dialog" aria-label={external ? "歌词与背景设置" : "歌词选项"} data-open={open} style={external ? { '--settings-artwork-tone': artworkTone } as CSSProperties : undefined} aria-hidden={!open} inert={!open}>
    <header><span>歌词选项</span><button aria-label={external ? "关闭歌词设置" : "关闭歌词选项"} onClick={close}><X size={16} /></button></header>
    {header}
    {sourceControl || <GlassDetails className="client-source-choice" label="选择备用词源" inline summary={<><Music2 size={16} /><span>备用词源<small>{choices.find(item => item.id === choice)?.label}</small></span><ChevronDown size={14} /></>}>
      <div role="radiogroup" aria-label="备用词源" className="client-source-options">{choices.map(item => <button type="button" role="radio" key={item.id} aria-checked={choice === item.id} onClick={() => {
        if (choice === item.id) retry()
        else setPrefs(value => selectLyricSource(value, item.id))
      }}><span>{item.label}</span>{choice === item.id && <Check size={15} />}</button>)}</div><p>Apple Music 没有歌词时，优先查找所选词源。</p>
    </GlassDetails>}
    <p className="client-current-source">{credit ? `当前：${credit.split(' · ')[0]}` : status || '播放歌曲后自动获取歌词'}</p>
    {languageKey && <label className="client-menu-toggle client-roman-language"><span>本曲罗马音语言</span>
      <select value={prefs.romanizationBySong?.[languageKey] || 'auto'} onChange={event => {
        const language = event.currentTarget.value
        setPrefs(previous => {
          const romanizationBySong = { ...previous.romanizationBySong }
          if (isRomanizationLanguage(language)) romanizationBySong[languageKey] = language
          else delete romanizationBySong[languageKey]
          return { ...previous, romanizationBySong }
        })
      }}>
        <option value="auto">自动识别</option>
        {Object.entries(romanizationLanguages).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select>
    </label>}
    <div className="client-adjustment"><div><Type size={16} /><label htmlFor="client-lyric-font">歌词大小</label><small>{prefs.fontSize}</small><button type="button" aria-label="重置歌词大小" disabled={prefs.fontSize === defaultPrefs.fontSize} onClick={() => setPrefs(value => ({ ...value, fontSize: defaultPrefs.fontSize }))}><RotateCcw size={14} /></button></div><CapsuleSlider id="client-lyric-font" aria-label="歌词字号" min="28" max="50" value={prefs.fontSize} onChange={event => setPrefs(value => ({ ...value, fontSize: +event.target.value }))} /></div>
    <div className="client-adjustment"><div><Clock3 size={16} /><label htmlFor="client-lyric-offset">时间偏移</label><small>{prefs.lyricOffset.toFixed(2)} 秒</small><button type="button" aria-label="重置时间偏移" disabled={prefs.lyricOffset === 0} onClick={() => setPrefs(value => ({ ...value, lyricOffset: 0 }))}><RotateCcw size={14} /></button></div><CapsuleSlider id="client-lyric-offset" aria-label="歌词时间微调" min="-5" max="5" step=".05" value={prefs.lyricOffset} onChange={event => setPrefs(value => ({ ...value, lyricOffset: +event.target.value }))} /></div>
    <label className="client-menu-toggle"><span>流体背景</span><input aria-label="流体背景" type="checkbox" checked={prefs.fluid} onChange={event => setPrefs(value => ({ ...value, fluid: event.target.checked }))} /></label>
    <PlayerLayoutPicker value={prefs.playerLayout} change={playerLayout => setPrefs(value => ({ ...value, playerLayout }))} />
    <WordLyricsToggle enabled={prefs.wordLyrics} detail={wordLyricsStatus} change={wordLyrics => setPrefs(value => ({ ...value, wordLyrics }))} />
    <BackgroundStylePicker value={prefs.backgroundStyle} change={backgroundStyle => setPrefs(value => ({ ...value, backgroundStyle }))} />
    <div className="lyric-settings-actions"><button onClick={() => { retry(); close() }}><RefreshCw size={15} />重新获取歌词</button>
    {chooseVersion && <button onClick={chooseVersion}><Music2 size={15} />选择歌曲版本…</button>}
    {settings && <button onClick={settings}><Settings2 size={15} />更多设置</button>}{actions}</div>
  </div>
}
