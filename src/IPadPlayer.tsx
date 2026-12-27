import AmlLyrics from './IPadHighlight'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { MotionConfig } from 'framer-motion'
import { ListMusic, Repeat, Repeat1, Shuffle, Star } from 'lucide-react'
import { AutoLyricLayout, MenuButton, TextMarquee } from '@applemusic-like-lyrics/react-full'
import '@applemusic-like-lyrics/react-full/style.css'
import { IPadSeek, IPadVolume } from './IPadSeek'
import LyricControlIcon from './LyricControlIcon'
import ReferenceSeek from './ReferenceSeek'
import type { Props } from './playerTypes'
import './ipad-player.css'

type LayoutProps = {
  p: Props
  motion: boolean
  cover: ReactNode
  lyricsVisible: boolean
  toggleLyrics: () => void
  romanization?: string[]
}

export default function IPadPlayer({ p, motion, cover, lyricsVisible, toggleLyrics, romanization }: LayoutProps) {
  const { track, prefs, player } = p
  const [vertical, setVertical] = useState(false)
  const duration = player.duration || track.duration
  const repeatLabel = ['关闭', '列表循环', '单曲循环'][p.repeat]
  const metadata = <div className="ipad-info">
    <div className="ipad-titles">
      <h1 title={track.title}><TextMarquee>{track.title}</TextMarquee></h1>
      <p>{p.onArtist && duration ? <button className="media-text-link" onClick={p.onArtist} aria-label={`打开艺人 ${track.artist}`}>{track.artist}</button> : track.artist}
        {track.album && <> · {p.onAlbum && duration ? <button className="media-text-link" onClick={p.onAlbum} aria-label={`打开专辑 ${track.album}`}>{track.album}</button> : track.album}</>}
      </p>
    </div>
    {!p.standalone && duration > 0 && <button type="button" aria-label={p.favorite ? '取消喜欢当前歌曲' : '喜欢当前歌曲'} aria-pressed={p.favorite} onClick={p.onFavorite}><Star size={21} fill={p.favorite ? 'currentColor' : 'none'}/></button>}
    <MenuButton className="reference-more" onClick={event => p.onMenu(event.clientX, event.clientY)} aria-label="歌曲更多选项"/>
  </div>

  const controls = <div className="ipad-controls">
    {p.seekOptimistic !== false && duration > 0
      ? <IPadSeek key={track.id} player={player} duration={duration} active={p.active} />
      : <ReferenceSeek key={track.id} player={player} duration={duration} blocked={p.seekOptimistic === false} active={p.active}/>}
    <div className="ipad-transport">
      <button onClick={p.onShuffle} aria-label="随机播放" aria-pressed={p.shuffle}><Shuffle size={19}/></button>
      <button onClick={p.onPrevious} aria-label="上一首"><LyricControlIcon name="previous"/></button>
      <button onClick={() => player.setPlaying(playing => !playing)} aria-label={player.playing ? "暂停" : "播放"}><LyricControlIcon name={player.playing ? "pause" : "play"}/></button>
      <button onClick={p.onNext} aria-label="下一首"><LyricControlIcon name="next"/></button>
      <button onClick={p.onRepeat} aria-label={`循环模式：${repeatLabel}`} aria-pressed={!!p.repeat}>{p.repeat === 2 ? <Repeat1 size={19}/> : <Repeat size={19}/>}</button>
    </div>
    {!p.standalone && <IPadVolume value={prefs.volume} change={p.onVolume}/>}
  </div>
  const tools = <div className="ipad-tools">
    {p.outputControl}
    {!p.standalone && <button aria-label="播放队列" onClick={p.onQueue}><ListMusic size={20}/></button>}
    <button className="reference-lyrics-toggle" onClick={toggleLyrics} aria-label={lyricsVisible ? '隐藏歌词' : '显示歌词'} aria-pressed={lyricsVisible}><LyricControlIcon name="lyrics"/></button>
  </div>
  const full = <div className="ipad-full">{metadata}{controls}{vertical && tools}</div>
  // The narrow layout docks transport below the lyrics. Mount only one seek
  // subscription and one output picker, including while toggling the artwork.
  const panel = <div className="ipad-panel">{!!track.lyrics?.length &&
    <AmlLyrics p={p} visible={lyricsVisible && p.active !== false} motion={motion} vertical={vertical} romanization={romanization} />}
    {!track.lyrics?.length && lyricsVisible && <div className="ipad-empty" role="status">{p.assetStatus || (duration ? '暂无歌词' : '选择歌曲后即可查看歌词')}</div>}
    {vertical && lyricsVisible && <>{controls}{tools}</>}
  </div>

  return <MotionConfig reducedMotion={motion ? 'never' : 'always'} transition={{ type: 'spring', stiffness: 240, damping: 30 }}>
    <AutoLyricLayout className="ipad-player" data-vertical={vertical} data-playing={player.playing || !duration} onLayoutChange={setVertical}
      coverSlot={cover} hideLyric={!lyricsVisible} lyricSlot={panel}
      controlsSlot={full} horizontalBottomControls={vertical ? null : tools} smallControlsSlot={lyricsVisible ? metadata : null}
      bigControlsSlot={!lyricsVisible ? full : null} />
  </MotionConfig>
}
