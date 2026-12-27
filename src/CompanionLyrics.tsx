import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { ChevronDown, Maximize2, Minimize2, MonitorPlay, Music2, Upload, X } from 'lucide-react'
import type { WindowState } from './types'
import type { Props } from './playerTypes'
import PlaybackArtwork from './PlaybackArtwork'
import { isUntimedTTML } from './ttmlLyrics'
import UntimedLyrics from './UntimedLyrics'
import ArtworkBackground from './ArtworkBackground'
import ReferenceSeek from './ReferenceSeek'
import LyricControlIcon from './LyricControlIcon'
import { useLyricMotion, useMotionAllowed } from './useReferenceMotion'
import { cleanArtist } from './useSongAssets'
import { useArtworkRatio } from './useArtworkRatio'
import { useLyricRomanization } from './useLyricRomanization'
import { moveLyricGlassLight } from './lyricGlass'
import { romanizationSongKey } from './lyricRomanization'
import { readLyricWordTiming } from './lyricWordTiming'
import './lyric-glass.css'

const IPadPlayer = lazy(() => import('./IPadPlayer'))
const AmlLyrics = lazy(() => import('./AmlLyrics'))

function LyricCreditText({ text, motion, artist, onArtist }: { text: string; motion: boolean; artist?: string; onArtist?: () => void }) {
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
  return <div className="reference-credit-text" data-visible={shown}>{artist && onArtist ? displayed.split(artist).map((part,index) => <span key={index}>{index > 0 && <button className="media-text-link" aria-label={`打开艺人 ${artist}`} onClick={onArtist}>{artist}</button>}{part}</span>) : displayed}</div>
}

const noClockSubscription = () => () => {}
export default function CompanionLyrics(p: Props) {
  const { track, prefs } = p
  const player = p.player
  const artwork = useArtworkRatio(track.artwork, track.video)
  const surface = useRef<HTMLElement>(null)
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [awake, setAwake] = useState(true)
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement)
  const [nativeWindow, setNativeWindow] = useState<WindowState>({ maximized: false, fullscreen: false })
  const [lyricsVisible, setLyricsVisible] = useState(true)
  const duration = player.duration || track.duration
  const motion = useMotionAllowed(prefs.motion)
  const sceneVisible = p.sceneVisible !== false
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
  useEffect(() => { if (p.active !== false) wake() }, [p.active, track.id, wake])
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
  const keyActions = useRef({ expanded, toggleFullscreen, previous: p.onPrevious, next: p.onNext, active: p.active })
  keyActions.current = { expanded, toggleFullscreen, previous: p.onPrevious, next: p.onNext, active: p.active }
  useEffect(() => {
    let live = true
    void window.desktop?.windowState?.().then(state => { if (live) setNativeWindow(state) }).catch(() => {})
    const unsubscribe = window.desktop?.onWindowState?.(state => { if (live) setNativeWindow(state) })
    return () => { live = false; unsubscribe?.() }
  }, [])
  useEffect(() => {
    const changed = () => setFullscreen(!!document.fullscreenElement)
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select,[role=slider]') || e.ctrlKey || e.metaKey || e.altKey) return
      const actions = keyActions.current
      if (actions.active === false) return
      if (e.key.toLowerCase() === 'f') { e.preventDefault(); void actions.toggleFullscreen() }
      if (e.key === 'Escape' && actions.expanded && !document.querySelector('.source-picker,.client-lyrics-menu[data-open=true],.version-backdrop')) { e.preventDefault(); void actions.toggleFullscreen() }
      if (e.key === 'ArrowLeft') { e.preventDefault(); actions.previous() }
      if (e.key === 'ArrowRight') { e.preventDefault(); actions.next() }
    }
    document.addEventListener('fullscreenchange', changed); window.addEventListener('keydown', key)
    return () => { document.removeEventListener('fullscreenchange', changed); window.removeEventListener('keydown', key) }
  }, [])
  const cover = <div className="reference-artwork">
    <PlaybackArtwork artwork={track.artwork} video={track.video} alt={`${track.album} 专辑封面`} visible={sceneVisible} motion={motion && p.active !== false} onDimensions={artwork.videoSize} />
  </div>
  const { readings: romanization, needsLanguage } = useLyricRomanization(track, !!prefs.romanizeLyrics, lyricsVisible && p.active !== false, prefs.romanizationBySong?.[romanizationSongKey(track)])
  const { lyrics, lyricText, lyricsProvider } = track
  const untimed = lyricsProvider === 'apple' && isUntimedTTML(lyricText)
  const wordCues = useMemo(() => !untimed && prefs.wordLyrics !== false && lyrics && lyricText
    ? readLyricWordTiming(lyrics, lyricText, lyricsProvider === 'apple') : [], [untimed, prefs.wordLyrics, lyrics, lyricText, lyricsProvider])
  const wholeLines = untimed ? <UntimedLyrics key={track.id} lyrics={lyrics || []} visible={lyricsVisible} romanization={romanization} /> : <LyricColumn key={track.id} p={p} motion={motion} lyricsVisible={lyricsVisible} romanization={romanization} />
  const toggleLyrics = () => setLyricsVisible(visible => !visible)
  const ipad = prefs.playerLayout === 'ipad'
  return <section ref={surface} data-layout={ipad ? 'ipad' : 'macos'} onPointerMove={event => { if (!(event.target as HTMLElement).closest('.media-text-link')) wake(); const focus = document.activeElement; if (focus instanceof HTMLElement) { const corner = focus.closest('.reference-source-zone,.reference-window-zone'); if (corner && !corner.contains(event.target as Node)) focus.blur() } }} onPointerDown={event => { if (!(event.target as HTMLElement).closest('.media-text-link')) wake() }} onFocusCapture={event => { if (!(event.target as HTMLElement).closest('.media-text-link')) wake() }} className={`immersive reference-player ${motion ? '' : 'reduce-motion'}`} aria-label="正在播放与歌词" data-empty={!duration} data-lyrics={lyricsVisible} data-controls={awake || !!p.controlsPinned ? 'active' : 'idle'} style={{ '--lyric-scale': prefs.fontSize / 36, '--artwork-ratio': artwork.ratio } as CSSProperties}>
    {sceneVisible && <ArtworkBackground artwork={track.artwork} moving={prefs.fluid && motion} transition={motion} frameRate={p.frameRate} style={prefs.backgroundStyle} />}
    <header className="reference-header">
      <div className="reference-source-zone" aria-label="播放源工具区"><div className="reference-tools reference-source-tools">{p.onBackToClient && <button onClick={p.onBackToClient} aria-label="返回 Apple Music 客户端" title="返回音乐主页"><ChevronDown size={16} /></button>}{p.standalone ? <button onClick={p.onChooseSource} aria-label="选择系统播放源" title="选择系统播放源 · Ctrl O"><MonitorPlay size={16} /><span>{p.sourceLabel}</span></button> : <button onClick={p.onClose} aria-label="返回主界面" className="client-lyrics-back"><ChevronDown size={19} /><span>返回音乐</span></button>}<button onClick={p.onImport} aria-label="导入歌词" title="导入歌词 · Ctrl L"><Upload size={15} /></button>{p.onConnectApple && <button onClick={p.onConnectApple} disabled={p.appleConnecting} aria-label="连接 Apple Music 资源"><Music2 size={15} /><span>{p.appleConnected ? 'Apple Music 已连接' : p.appleConnecting ? '等待 Apple 登录…' : '连接 Apple Music'}</span></button>}</div></div>
      <div className="reference-window-zone" aria-label="窗口控制区"><div className="reference-tools reference-window-tools"><button onClick={() => void toggleFullscreen()} aria-label={expanded ? '退出全屏' : '进入全屏'} title={expanded ? '退出全屏 · Esc / F' : '进入全屏 · F'}>{expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}<span>{expanded ? '退出全屏' : '进入全屏'}</span></button>{p.standalone && <button onClick={p.onClose} aria-label="关闭播放器"><X size={17} /></button>}</div></div>
    </header>
    <div className="reference-lyric-tools" inert={!lyricsVisible} aria-hidden={!lyricsVisible}>
      {p.karaokeControl && <div className="reference-karaoke-slot">{p.karaokeControl}</div>}
      <button type="button" className="reference-roman-toggle lyric-glass-control" aria-label="罗马音标注" title="罗马音标注"
        aria-pressed={!!prefs.romanizeLyrics} disabled={!track.lyrics?.length} onClick={p.onRomanizeLyrics}
        onPointerMove={event => moveLyricGlassLight(event.currentTarget, event.clientX, event.clientY)}>
        <span className="reference-roman-glyph" aria-hidden="true">Aa</span>
      </button>
      {needsLanguage && <button type="button" className="reference-roman-language" onClick={event => p.onMenu(event.clientX, event.clientY)}>选择读音</button>}
    </div>
    {ipad ? <Suspense fallback={null}>
      <IPadPlayer p={p} motion={motion} cover={cover} untimed={untimed} lyricsVisible={lyricsVisible} toggleLyrics={toggleLyrics} wordCues={wordCues} romanization={romanization} />
    </Suspense> : <>
    <div className="reference-record">
      {cover}
      <div className="reference-bottom">
        <ReferenceSeek key={track.id} player={player} duration={duration} blocked={p.seekOptimistic === false} active={p.active} />
        <div className="reference-control-slot">
        <div className="reference-track-info" aria-hidden={awake} inert={awake}><h1>{track.title}</h1><p>{p.onArtist ? <button className="media-text-link" onClick={p.onArtist} aria-label={`打开艺人 ${track.artist}`}>{track.artist}</button> : track.artist}{track.album && <> — {p.onAlbum ? <button className="media-text-link" onClick={p.onAlbum} aria-label={`打开专辑 ${track.album}`}>{track.album}</button> : track.album}</>}</p></div>
        <div className="reference-controls" inert={!awake && !p.controlsPinned}>
          <div className="reference-output-tools">
            <button className="reference-more" onClick={event => p.onMenu(event.clientX, event.clientY)} aria-label="歌曲更多选项" title="歌词、封面与设置"><LyricControlIcon name="more" /></button>
            {p.outputControl}
          </div>
          <div className="reference-transport">
            <button onClick={p.onPrevious} aria-label="上一首"><LyricControlIcon name="previous" /></button>
            <button onClick={() => player.setPlaying(playing => !playing)} aria-label={player.playing ? '暂停' : '播放'}><LyricControlIcon name={player.playing ? 'pause' : 'play'} /></button>
            <button onClick={p.onNext} aria-label="下一首"><LyricControlIcon name="next" /></button>
          </div>
          <button className="reference-lyrics-toggle" onClick={toggleLyrics} aria-label={lyricsVisible ? '隐藏歌词' : '显示歌词'} aria-pressed={lyricsVisible}><LyricControlIcon name="lyrics" /></button>
        </div>
        </div>
      </div>
    </div>
    {wordCues.some(Boolean) ? <Suspense fallback={wholeLines}>
      <AmlLyrics p={p} visible={lyricsVisible && p.active !== false} motion={motion} align={.5} wordCues={wordCues} romanization={romanization} />
    </Suspense> : wholeLines}
    </>}
  </section>
}


function LyricColumn({ p, motion, lyricsVisible, romanization }: { p: Props; motion: boolean; lyricsVisible: boolean; romanization?: string[] }) {
  const { track, prefs, player } = p
  const lyrics = track.lyrics || []
  // Only a sentence change redraws the lyric scene. The small seek control
  // subscribes to the continuous clock independently.
  const active = useSyncExternalStore(p.active === false ? noClockSubscription : player.clock?.subscribe || noClockSubscription,
    () => lyrics.findLastIndex(line => (player.clock?.getSnapshot() ?? player.position) + prefs.lyricOffset >= line.start))
  const scroller = useRef<HTMLDivElement>(null)
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([])
  const prelude = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLDivElement>(null)
  const resume = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const seekIntent = useRef(0)
  const [follow, setFollow] = useState(true)
  const [jump, setJump] = useState(0)
  const intro = !!lyrics.length && lyrics[0].start > 1
  const chooseLine = async (index: number) => {
    clearTimeout(resume.current)
    const revision = ++seekIntent.current
    const line = lyrics[index]
    const normalize = (text: string) => text.normalize('NFKC').replace(/[\s\p{Cf}\p{P}\p{S}]/gu, '').toLowerCase()
    const occurrence = lyrics.slice(0, index).filter(previous => normalize(previous.text) === normalize(line.text)).length
    if (p.seekOptimistic !== false) { setFollow(true); setJump(value => value + 1) }
    const result = await player.seek(Math.max(0, line.start - prefs.lyricOffset), { text: line.text, occurrence })
    if (result === false || revision !== seekIntent.current) return
    setFollow(true)
    if (!player.playing) player.setPlaying(true)
  }
  useLyricMotion({ scroller, lines: lineRefs, prelude, footer, active, follow, motion, identity: track.id, revision: lyrics, visible: lyricsVisible && p.active !== false, jump })
  useEffect(() => () => { ++seekIntent.current; clearTimeout(resume.current) }, [])
  return <div className="reference-lyrics" aria-busy={!lyrics.length} aria-hidden={!lyricsVisible} inert={!lyricsVisible}>
      {!!lyrics.length && <div className="reference-lyric-content" key={track.id}>
        <div className="reference-scroll" ref={scroller} data-follow={follow} tabIndex={0} aria-label="滚动歌词" onWheel={() => { setFollow(false); clearTimeout(resume.current); resume.current = setTimeout(() => setFollow(true), 4500) }} onTouchMove={() => { setFollow(false); clearTimeout(resume.current); resume.current = setTimeout(() => setFollow(true), 4500) }}>
          <div className="reference-lines">{intro && <div ref={prelude} className={`reference-prelude ${active < 0 ? 'active' : 'past'}`} aria-label="等待演唱"><span /><span /><span /></div>}{lyrics.map((line, i) => <button ref={el => { lineRefs.current[i] = el }} key={`${track.id}-${i}`} aria-current={i === active ? 'true' : undefined} aria-label={line.text} aria-description={romanization?.[i] || undefined} onClick={() => void chooseLine(i)} className={`reference-line lyric-line ${i === active ? 'active' : ''} ${i < active ? 'past' : ''}`} style={{ '--line-opacity': i === active ? 1 : i < active ? 0 : .28 * Math.pow(.78, Math.max(0, i - active - 1)), '--line-blur': `${Math.min(2.5, Math.max(0, i - active - 1) * .65)}px` } as CSSProperties}>
              <span className="reference-line-text">{line.text}</span>
              {romanization?.[i] && <span className="reference-roman-line">{romanization[i]}</span>}
          </button>)}<div ref={footer} className="reference-credit"><LyricCreditText key={track.id} motion={motion} artist={track.artist} onArtist={p.onArtist} text={track.songCredits?.length ? track.songCredits.join('\n') : track.artist ? `演唱：${cleanArtist(track.artist)}` : ''} /></div></div>
        </div>
        {!follow && <button className="reference-follow" onClick={() => setFollow(true)}>回到当前歌词</button>}
      </div>}
    </div>
}
