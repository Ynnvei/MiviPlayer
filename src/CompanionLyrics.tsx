import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Ellipsis, Maximize2, MessageSquareText, Minimize2, MonitorPlay, Music2, Pause, Play, SkipBack, SkipForward, Upload, X } from 'lucide-react'
import type { WindowState } from './types'
import type { Props } from './Lyrics'
import MotionArtwork from './MotionArtwork'
import ArtworkBackground from './ArtworkBackground'
import ReferenceSeek from './ReferenceSeek'
import { useLyricMotion, useMotionAllowed } from './useReferenceMotion'
import { formatTime } from './library'
import { cleanArtist } from './useSongAssets'
import { useArtworkRatio } from './useArtworkRatio'

function LyricCreditText({ text, motion }: { text: string; motion: boolean }) {
  const [displayed, setDisplayed] = useState(text)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!motion) { setDisplayed(text); setShown(true); return }
    setShown(false)
    let frame = 0
    const timer = setTimeout(() => {
      setDisplayed(text)
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setShown(true)) })
    }, displayed === text ? 0 : 200)
    return () => { clearTimeout(timer); cancelAnimationFrame(frame) }
  }, [text, motion])
  return <div className="reference-credit-text" data-visible={shown}>{displayed}</div>
}

export default function CompanionLyrics(p: Props) {
  const { track, prefs, player } = p
  const artwork = useArtworkRatio(track.artwork, track.video)
  const scroller = useRef<HTMLDivElement>(null)
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([])
  const prelude = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLElement>(null)
  const resume = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [awake, setAwake] = useState(true)
  const [follow, setFollow] = useState(true)
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement)
  const [nativeWindow, setNativeWindow] = useState<WindowState>({ maximized: false, fullscreen: false })
  const [lyricsVisible, setLyricsVisible] = useState(true)
  const [jump, setJump] = useState(0)
  const time = player.position + prefs.lyricOffset
  const lyrics = track.lyrics || []
  const active = lyrics.findLastIndex(line => time >= line.start)
  const duration = player.duration || track.duration
  const motion = useMotionAllowed(prefs.motion)
  const intro = !!lyrics.length && lyrics[0].start > 1
  const chooseLine = async (index: number) => {
    clearTimeout(resume.current)
    const line = lyrics[index]
    const normalize = (text: string) => text.normalize('NFKC').replace(/[\s\p{Cf}\p{P}\p{S}]/gu, '').toLowerCase()
    const occurrence = lyrics.slice(0, index).filter(previous => normalize(previous.text) === normalize(line.text)).length
    if (p.seekOptimistic !== false) { setFollow(true); setJump(value => value + 1) }
    const result = await player.seek(Math.max(0, line.start - prefs.lyricOffset), { text: line.text, occurrence })
    if (result === false) return
    setFollow(true)
    if (!player.playing) player.setPlaying(true)
  }
  const wake = useCallback(() => {
    setAwake(true)
    clearTimeout(idle.current)
    idle.current = setTimeout(function rest() {
      if (surface.current?.querySelector('.reference-controls :focus-visible') || p.controlsPinned) {
        idle.current = setTimeout(rest, 3000); return
      }
      setAwake(false)
    }, 3000)
  }, [p.controlsPinned])
  useEffect(() => {
    wake()
    window.addEventListener('keydown', wake)
    return () => { clearTimeout(idle.current); window.removeEventListener('keydown', wake) }
  }, [wake])
  useLyricMotion({ scroller, lines: lineRefs, prelude, footer, active, follow, motion, identity: track.id, revision: lyrics, visible: lyricsVisible, jump })
  const expanded = fullscreen || nativeWindow.fullscreen
  const toggleFullscreen = useCallback(async () => {
    if (window.desktop) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
      await window.desktop.control(expanded ? 'windowed' : 'fullscreen')
      const state = await window.desktop.windowState?.()
      if (state) setNativeWindow(state)
      return
    }
    if (document.fullscreenElement) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    } else await document.documentElement.requestFullscreen().catch(() => {})
  }, [expanded])
  const keyActions = useRef({ expanded, toggleFullscreen, previous: p.onPrevious, next: p.onNext })
  keyActions.current = { expanded, toggleFullscreen, previous: p.onPrevious, next: p.onNext }
  useEffect(() => {
    let live = true
    void window.desktop?.windowState?.().then(state => { if (live) setNativeWindow(state) }).catch(() => {})
    const unsubscribe = window.desktop?.onWindowState?.(state => { if (live) setNativeWindow(state) })
    return () => { live = false; unsubscribe?.() }
  }, [])
  useEffect(() => { setFollow(true) }, [track.id])
  useEffect(() => () => clearTimeout(resume.current), [])
  useEffect(() => {
    const changed = () => setFullscreen(!!document.fullscreenElement)
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return
      const actions = keyActions.current
      if (e.key.toLowerCase() === 'f') { e.preventDefault(); void actions.toggleFullscreen() }
      if (e.key === 'Escape' && actions.expanded && !document.querySelector('.source-picker,.lyrics-options,.version-backdrop')) { e.preventDefault(); void actions.toggleFullscreen() }
      if (e.key === 'ArrowLeft') { e.preventDefault(); actions.previous() }
      if (e.key === 'ArrowRight') { e.preventDefault(); actions.next() }
    }
    document.addEventListener('fullscreenchange', changed); window.addEventListener('keydown', key)
    return () => { document.removeEventListener('fullscreenchange', changed); window.removeEventListener('keydown', key) }
  }, [])
  return <section ref={surface} onPointerMove={event => { wake(); const focus = document.activeElement; if (focus instanceof HTMLElement) { const corner = focus.closest('.reference-source-zone,.reference-window-zone'); if (corner && !corner.contains(event.target as Node)) focus.blur() } }} onPointerDown={wake} onFocusCapture={wake} className={`immersive reference-player ${motion ? '' : 'reduce-motion'}`} aria-label="正在播放与歌词" data-empty={!duration} data-lyrics={lyricsVisible} data-controls={awake || !!p.controlsPinned ? 'active' : 'idle'} style={{ '--lyric-scale': prefs.fontSize / 36, '--artwork-ratio': artwork.ratio } as CSSProperties}>
    <ArtworkBackground artwork={track.artwork} moving={prefs.fluid && motion} />
    <header className="reference-header">
      <div className="reference-source-zone" aria-label="播放源工具区"><div className="reference-tools reference-source-tools"><button onClick={p.onChooseSource} aria-label="选择系统播放源" title="选择系统播放源 · Ctrl O"><MonitorPlay size={16} /><span>{p.sourceLabel}</span></button><button onClick={p.onImport} aria-label="导入歌词" title="导入歌词 · Ctrl L"><Upload size={15} /></button>{p.onConnectApple && <button onClick={p.onConnectApple} disabled={p.appleConnecting} aria-label="连接 Apple Music 资源"><Music2 size={15} /><span>{p.appleConnected ? 'Apple Music 已连接' : p.appleConnecting ? '等待 Apple 登录…' : '连接 Apple Music'}</span></button>}</div></div>
      <div className="reference-window-zone" aria-label="窗口控制区"><div className="reference-tools reference-window-tools"><button onClick={() => void toggleFullscreen()} aria-label={expanded ? '退出全屏' : '进入全屏'} title={expanded ? '退出全屏 · Esc / F' : '进入全屏 · F'}>{expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}<span>{expanded ? '退出全屏' : '进入全屏'}</span></button><button onClick={p.onClose} aria-label="关闭播放器"><X size={17} /></button></div></div>
    </header>
    <div className="reference-record">
      <div className="reference-artwork">
        {track.video ? <MotionArtwork key={track.video} src={track.video} poster={track.artwork} motion={motion} onDimensions={artwork.videoSize} /> : <img src={track.artwork} alt={`${track.album} 专辑封面`} />}
      </div>
      <div className="reference-bottom">
        <ReferenceSeek key={track.id} player={player} duration={duration} blocked={p.seekOptimistic === false} />
        <div className="reference-control-slot">
        <div className="reference-track-info" aria-hidden={awake}><h1>{track.title}</h1><p>{track.artist}{track.album ? ` — ${track.album}` : ''}</p></div>
        <div className="reference-controls" inert={!awake && !p.controlsPinned}>
          <button className="reference-more" onClick={e => p.onMenu(e.clientX, e.clientY)} aria-label="歌曲更多选项" title="歌词、封面与设置"><Ellipsis size={17} /></button>
          <div className="reference-transport"><button onClick={p.onPrevious} aria-label="上一首"><SkipBack size={20} fill="currentColor" /></button><button onClick={() => player.setPlaying(v => !v)} aria-label={player.playing ? '暂停' : '播放'}>{player.playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</button><button onClick={p.onNext} aria-label="下一首"><SkipForward size={20} fill="currentColor" /></button></div>
          <button className="reference-lyrics-toggle" onClick={() => setLyricsVisible(v => !v)} aria-label={lyricsVisible ? '隐藏歌词' : '显示歌词'} aria-pressed={lyricsVisible}><MessageSquareText size={17} /></button>
        </div>
        </div>
      </div>
    </div>
    {lyricsVisible && <div className="reference-lyrics" aria-busy={!lyrics.length}>
      {!!lyrics.length && <div className="reference-lyric-content" key={track.id}>
        <div className="reference-scroll" ref={scroller} data-follow={follow} tabIndex={0} aria-label="滚动歌词" onWheel={() => { setFollow(false); clearTimeout(resume.current); resume.current = setTimeout(() => setFollow(true), 4500) }} onTouchMove={() => { setFollow(false); clearTimeout(resume.current); resume.current = setTimeout(() => setFollow(true), 4500) }}>
          <div className="reference-lines">{intro && <div ref={prelude} className={`reference-prelude ${active < 0 ? 'active' : 'past'}`} aria-label="等待演唱"><span /><span /><span /></div>}{lyrics.map((line, i) => <button ref={el => { lineRefs.current[i] = el }} key={`${track.id}-${i}`} aria-current={i === active ? 'true' : undefined} aria-label={line.text} title={`跳转到 ${formatTime(Math.max(0, line.start - prefs.lyricOffset))}`} onClick={() => void chooseLine(i)} className={`reference-line lyric-line ${i === active ? 'active' : ''} ${i < active ? 'past' : ''}`} style={{ '--line-opacity': i === active ? 1 : i < active ? 0 : .28 * Math.pow(.78, Math.max(0, i - active - 1)), '--line-blur': `${Math.min(2.5, Math.max(0, i - active - 1) * .65)}px` } as CSSProperties}>
            <span className="reference-line-text">{line.text}</span>
          </button>)}<div ref={footer} className="reference-credit"><LyricCreditText key={track.id} motion={motion} text={track.songCredits?.length ? track.songCredits.join('\n') : track.artist ? `演唱：${cleanArtist(track.artist)}` : ''} /></div></div>
        </div>
        {!follow && <button className="reference-follow" onClick={() => setFollow(true)}>回到当前歌词</button>}
      </div>}
    </div>}
  </section>
}
