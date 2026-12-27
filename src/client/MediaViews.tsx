import { memo, useRef } from 'react'
import type { CSSProperties } from 'react'
import { AudioLines, LoaderCircle, MoreHorizontal, Play, Plus, Star } from 'lucide-react'
import Cover from './OfficialCover'
import GlassDetails from './GlassDetails'
import { formatTime } from '../library'
import type { MediaItem } from './types'
import { useWindowedItems } from './useWindowedItems'

export type MediaActions = { play: (item: MediaItem, context?: MediaItem[]) => void; open: (item: MediaItem) => void; prefetch: (item:MediaItem,active?:boolean)=>void; artist: (item: MediaItem) => void; album: (item: MediaItem) => void; favorite: (item: MediaItem) => void; playlist: (item: MediaItem) => void; save: (item: MediaItem) => void; copy: (item: MediaItem) => void }
type Props = { items: MediaItem[]; limit?: number; favorites: Set<string>; currentId: string; playing?: boolean; loading?: boolean; actions: MediaActions; collection?: boolean }

export const MediaGrid = memo(function MediaGrid({ items, limit = items.length, favorites, currentId, loading, actions }: Props) {
  const count = Math.min(limit,items.length), window = useWindowedItems(count,true), renders = useRef(0); renders.current++
  const content = items.slice(window.start,window.end).map((item,index) => {
    const liked = favorites.has(item.key), playable = item.kind === 'song' || item.kind === 'station'
    const open = () => playable ? actions.play(item,items) : actions.open(item)
    return <article className={`music-card ${item.kind === 'artist' ? 'artist-card' : ''}`} key={item.key} onPointerEnter={()=>actions.prefetch(item)} onPointerLeave={()=>actions.prefetch(item,false)} onFocus={()=>actions.prefetch(item)} onBlur={()=>actions.prefetch(item,false)} style={{ '--order': index } as CSSProperties}>
      <div className="music-card-art"><button className="music-art-button" onClick={open} aria-label={`${playable ? '播放' : '打开'} ${item.title}`}><Cover item={item} /><span className="card-shade" /><span className="card-play">{loading && currentId === item.id ? <LoaderCircle className="spin" size={21} /> : <Play size={20} fill="currentColor" />}</span></button>{item.kind!=='station'&&!item.libraryGroup&&<button className={`card-favorite ${liked ? 'selected' : ''}`} onClick={() => actions.favorite(item)} aria-label={`${liked ? '取消收藏' : '收藏'} ${item.title}`} aria-pressed={liked}><Star size={15} fill={liked ? 'currentColor' : 'none'} /></button>}</div>
      <button className="music-card-title" onClick={open}>{item.title}</button><p>{['song','album'].includes(item.kind) ? <button className="media-text-link" aria-label={`打开艺人 ${item.artist}`} onClick={() => actions.artist(item)}>{item.artist}</button> : item.artist}{item.year ? ` · ${item.year}` : ''}</p>
    </article>
  })
  return <div ref={window.host} className={window.enabled ? 'windowed-grid' : 'music-grid'} data-total={count} data-render-count={renders.current} style={window.enabled ? { height: window.height, position: 'relative' } : undefined}>{window.enabled ? <div className="music-grid windowed-body" style={{ position: 'absolute', top: window.offset, width: '100%' }}>{content}</div> : content}</div>
})

export const MediaRows = memo(function MediaRows({ items, limit = items.length, favorites, currentId, playing, actions, collection }: Props) {
  const count = Math.min(limit,items.length), window = useWindowedItems(count), renders = useRef(0); renders.current++
  const content = items.slice(window.start,window.end).map((item,index) => {
    const liked = favorites.has(item.key)
    return <div className={`song-entry ${currentId === item.id ? 'current' : ''}`} key={item.key} tabIndex={-1} role="listitem" aria-posinset={window.start+index+1} aria-setsize={count} onClick={event => { if (!(event.target as HTMLElement).closest('button,summary')) event.currentTarget.focus({preventScroll:true}) }} onDoubleClick={event => { if (!(event.target as HTMLElement).closest('.media-text-link,.song-more,.song-favorite,.song-save')) { event.currentTarget.querySelector<HTMLButtonElement>('.song-play')?.focus({preventScroll:true}); actions.play(item,items) } }} onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); if (!event.repeat) actions.play(item,items) } }}>
      <button className={liked ? 'song-favorite selected' : 'song-favorite'} onClick={() => actions.favorite(item)} aria-label={`${liked ? '取消收藏' : '收藏'} ${item.title}`} aria-pressed={liked}><Star size={16} strokeWidth={1.8} fill={liked ? 'currentColor' : 'none'} /></button><div className="song-play" tabIndex={-1} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); if (!event.repeat) actions.play(item,items) } }} >{collection && <span className="detail-track-number" aria-hidden="true">{item.trackNumber ?? (window.start + index + 1)}</span>}<Cover item={item} /><span><button className="song-title-main" aria-label={`播放 ${item.title}`}><strong>{item.title}</strong></button><small><button className="media-text-link" aria-label={`打开艺人 ${item.artist}`} onKeyDown={event => event.stopPropagation()} onClick={() => actions.artist(item)}>{item.artist}</button></small></span></div><button className="song-artist-cell media-text-link" aria-label={`打开艺人 ${item.artist}`} onClick={() => actions.artist(item)}>{item.artist}</button><button className="song-album media-text-link song-album-link" aria-label={`打开专辑 ${item.album}`} disabled={!item.album} onClick={() => actions.album(item)}>{item.album}</button><span className="song-duration">{formatTime(item.duration)}</span>{!item.inLibrary && item.catalogId && <button className="song-save" aria-label={`将 ${item.title} 加入资料库`} onClick={() => actions.save(item)}><Plus size={16} /></button>}
      {<GlassDetails className="song-more" label={`${item.title} 更多操作`} summary={<MoreHorizontal size={19} />}><button onClick={() => actions.favorite(item)}>{liked ? '取消收藏' : '收藏到 Apple Music'}</button>{!item.inLibrary && item.catalogId && <button onClick={() => actions.save(item)}>加入 Apple Music 资料库</button>}<button onClick={() => actions.playlist(item)}>加入歌单…</button><button onClick={() => actions.copy(item)}>复制歌曲链接</button></GlassDetails>}
    </div>
  })
  return <div ref={window.host} className={`song-list ${window.enabled ? 'windowed-list' : ''}`} role="list" aria-label="歌曲列表" data-total={count} data-render-count={renders.current} style={window.enabled ? { height: window.height, position: 'relative' } : undefined}>{window.enabled ? <div className="windowed-body" role="presentation" style={{ position: 'absolute', top: window.offset, width: '100%' }}>{content}</div> : content}</div>
})

export const QueueItems = memo(function QueueItems({ items, currentId, actions }: Pick<Props, 'items' | 'currentId' | 'actions'>) {
  const window = useWindowedItems(items.length)
  const content = items.slice(window.start,window.end).map(item => <div className={`queue-entry ${item.id === currentId ? 'queue-current' : ''}`} key={item.key}><button className="queue-track" aria-label={`播放 ${item.title}`} onClick={() => actions.play(item,items)}><Cover item={item} /><strong>{item.title}</strong>{item.id === currentId ? <AudioLines size={16} /> : <Play size={15} />}</button><button className="queue-artist media-text-link" aria-label={`打开艺人 ${item.artist}`} onClick={() => actions.artist(item)}>{item.artist}</button>{item.album && <button className="queue-album media-text-link" aria-label={`打开专辑 ${item.album}`} onClick={() => actions.album(item)}>{item.album}</button>}</div>)
  return window.enabled ? <div ref={window.host} className="queue-window" data-total={items.length} style={{ height: window.height, position: 'relative' }}><div className="windowed-body" style={{ position: 'absolute', top: window.offset, width: '100%' }}>{content}</div></div> : <>{content}</>
})
