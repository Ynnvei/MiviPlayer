import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Ellipsis, Heart, Maximize2, Minimize2, Music2, Pause, Play, Repeat, Shuffle, SkipBack, SkipForward, Upload, Volume2, VolumeX, ListMusic, MessageSquareText, MonitorPlay, X } from 'lucide-react'
import type { Preferences, Track } from './types'
import { formatTime } from './library'
import FluidBackground from './FluidBackground'
import MotionArtwork from './MotionArtwork'

export type Playback = { playing: boolean; setPlaying: (value: boolean | ((v: boolean) => boolean)) => void; position: number; duration: number; loading: boolean; seek: (time: number, lyric?: { text: string; occurrence: number }) => void | Promise<boolean> }
export type Props = {
  track: Track; prefs: Preferences; player: Playback; favorite: boolean; shuffle: boolean; repeat: number;
  onClose: () => void; onNext: () => void; onPrevious: () => void; onFavorite: () => void;
  onShuffle: () => void; onRepeat: () => void; onVolume: (v: number) => void;
  onMenu: (x: number, y: number) => void; onImport: () => void; onQueue: () => void
  assetStatus?: string
  onRetryAssets?: () => void
  standalone?: boolean; systemMode?: boolean; onChooseSource?: () => void; sourceLabel?: string
  credit?: string
  onConnectApple?: () => void; appleConnected?: boolean; appleConnecting?: boolean
  controlsPinned?: boolean
  seekOptimistic?: boolean
}
export default function Lyrics(p: Props) {
  const { track, player, prefs } = p
  const scroller = useRef<HTMLDivElement>(null); const lineRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [follow, setFollow] = useState(true); const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement)
  const resume = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const time = player.position + prefs.lyricOffset
  const lyrics = track.lyrics || []
  const active = lyrics.findLastIndex(l => time >= l.start)
  useEffect(() => {
    if (!follow || active < 0) return
    const line = lineRefs.current[active]; const container = scroller.current
    if (line && container) container.scrollTo({ top: line.offsetTop - container.clientHeight * .38, behavior: prefs.motion ? 'smooth' : 'instant' })
  }, [active, follow, prefs.motion, track.id])
  useEffect(() => { setFollow(true); if (scroller.current) scroller.current.scrollTop = 0 }, [track.id])
  useEffect(() => () => clearTimeout(resume.current), [])
  useEffect(() => { const handler = () => setFullscreen(!!document.fullscreenElement); document.addEventListener('fullscreenchange', handler); return () => document.removeEventListener('fullscreenchange', handler) }, [])
  const toggleFullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen().catch(() => {}) }
  return <section className={`immersive ${prefs.motion ? '' : 'reduce-motion'}`} aria-label="正在播放与歌词" style={{ '--lyric-size': `${prefs.fontSize}px` } as React.CSSProperties}>
    <FluidBackground colors={track.colors} moving={prefs.fluid && prefs.motion} />
    <header className="immersive-header">
      {p.standalone ? <div className="lyric-import-tools"><button onClick={p.onChooseSource} aria-label="选择系统播放源"><MonitorPlay size={17} /><span>{p.sourceLabel || '选择播放源'}</span></button><button onClick={p.onImport} aria-label="导入歌词"><Upload size={16} /><span>导入歌词</span></button></div> : <button className="glass-button" onClick={p.onClose} aria-label="退出歌词视图" title="退出歌词视图 · Esc"><ChevronDown size={22} /></button>}
      <span className="immersive-brand"><Music2 size={17} fill="currentColor" /> 音乐</span>
      <div className="lyric-window-tools"><button className="glass-button" onClick={toggleFullscreen} aria-label={fullscreen ? '退出全屏' : '进入全屏'}>{fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</button>{p.standalone && <button className="glass-button" onClick={p.onClose} aria-label="关闭播放器"><X size={18} /></button>}</div>
    </header>
    <div className="immersive-columns">
      <div className="immersive-record">
        <div className={`big-artwork ${player.playing ? 'is-playing' : ''}`}>
          {track.video ? <MotionArtwork key={track.video} src={track.video} poster={track.artwork} motion={prefs.motion} /> : <img src={track.artwork} alt={`${track.album} 专辑封面`} />}
          <div className="artwork-sheen" />
        </div>
        <div className="record-caption"><div><h1>{track.title}</h1><p>{track.artist}</p></div>{!p.standalone && <button className={`glass-button ${p.favorite ? 'favorited' : ''}`} onClick={p.onFavorite} aria-label={p.favorite ? '取消收藏' : '收藏歌曲'}><Heart size={23} fill={p.favorite ? 'currentColor' : 'none'} /></button>}<button className="glass-button" onClick={e => p.onMenu(e.clientX, e.clientY)} aria-label="歌曲更多选项"><Ellipsis size={25} /></button></div>
        <div className="immersive-seek"><input type="range" min="0" max={player.duration || track.duration} step="0.1" value={Math.min(player.position, player.duration || track.duration)} onChange={e => player.seek(+e.target.value)} aria-label="播放进度" style={{ '--progress': `${player.position / (player.duration || 1) * 100}%` } as React.CSSProperties} /><div><span>{formatTime(player.position)}</span><span>−{formatTime(Math.max(0, player.duration - player.position))}</span></div></div>
        <div className="immersive-controls"><button className={p.shuffle ? 'selected' : ''} onClick={p.onShuffle} aria-label="随机播放" aria-pressed={p.shuffle}><Shuffle size={21} /></button><button onClick={p.onPrevious} aria-label="上一首"><SkipBack size={31} fill="currentColor" /></button><button className="immersive-play" onClick={() => player.setPlaying(v => !v)} aria-label={player.playing ? '暂停' : '播放'}>{player.playing ? <Pause size={43} fill="currentColor" /> : <Play size={43} fill="currentColor" />}</button><button onClick={p.onNext} aria-label="下一首"><SkipForward size={31} fill="currentColor" /></button><button className={p.repeat ? 'selected repeat-button' : 'repeat-button'} onClick={p.onRepeat} aria-label={`循环模式：${['关闭', '列表循环', '单曲循环'][p.repeat]}`}><Repeat size={21} />{p.repeat === 2 && <sup>1</sup>}</button></div>
        {!p.systemMode && <div className="immersive-volume"><button onClick={() => p.onVolume(prefs.volume ? 0 : .7)} aria-label={prefs.volume ? '静音' : '取消静音'}>{prefs.volume ? <Volume2 size={17} /> : <VolumeX size={17} />}</button><input type="range" min="0" max="1" step=".01" value={prefs.volume} onChange={e => p.onVolume(+e.target.value)} aria-label="音量" /><Volume2 size={20} /></div>}
        <div className="immersive-footer"><span>{p.systemMode ? '跟随系统播放源 · 音乐由原应用播放' : track.source === 'demo' ? '原创氛围音乐 · 演示歌词' : track.source === 'preview' ? 'Apple 提供的试听片段' : track.source === 'local' ? '本地音乐' : 'Apple Music'}</span>{!p.standalone && <button onClick={p.onQueue} aria-label="打开播放队列"><ListMusic size={19} /></button>}</div>
      </div>
      <div className="lyrics-column">
        {lyrics.length ? <>
          <div className="lyrics-scroll" ref={scroller} onWheel={() => { setFollow(false); clearTimeout(resume.current); resume.current = setTimeout(() => setFollow(true), 4500) }}>
            <div className="lyrics-lines">
              {lyrics.map((line, i) => <button ref={el => { lineRefs.current[i] = el }} key={`${track.id}-${i}`} aria-label={line.text} onClick={() => { player.seek(Math.max(0, line.start - prefs.lyricOffset)); setFollow(true); player.setPlaying(true) }} className={`lyric-line ${i === active ? 'active' : ''} ${i < active ? 'past' : ''} ${Math.abs(i - active) > 1 ? 'distant' : ''}`} style={{ '--distance': Math.min(3, Math.abs(i - active)), '--delay': `${Math.min(6, Math.abs(i - active)) * 35}ms` } as React.CSSProperties}>
                <span className="lyric-text">{line.text}</span>
              </button>)}
              <div className="lyrics-credit">{p.credit || (track.source === 'demo' ? 'Mivi Sessions · 原创演示文案，非人声录音' : track.lyricsProvider === 'apple' ? 'Apple Music · 同步歌词' : '由你导入的歌词')}</div>
            </div>
          </div>
          {!follow && <button className="follow-lyrics" onClick={() => setFollow(true)}><MessageSquareText size={15} />回到当前歌词</button>}
        </> : <div className="empty-lyrics"><MessageSquareText size={43} strokeWidth={1} /><h2>让每一句，都有共鸣。</h2><p>{track.source === 'preview' ? '试听片段不附带同步歌词。' : '这首歌还没有同步歌词。'}<br />导入 LRC 或 TTML 文件，即可跟随音乐。</p>{p.onRetryAssets && <button onClick={p.onRetryAssets}><MessageSquareText size={16} />{p.standalone ? '重新获取歌词' : '重新获取 Apple Music 歌词'}</button>}<button onClick={p.onImport}><Upload size={16} /> 导入歌词</button><span>{p.assetStatus || '歌词按整句时间同步'}</span></div>}
      </div>
    </div>
  </section>
}
