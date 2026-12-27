import { useContext, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Play, RefreshCw } from 'lucide-react'
import Cover, { CoverCacheContext, CoverRegionContext } from './OfficialCover'
import { hasPortraitArtwork, playlistArtistCaption } from './catalog'
import type { HomeFeed } from './catalog'
import type { MediaItem } from './types'

export default function HomeView({ feed, busy, authorized, connecting, motion, onRefresh, onConnect, onOpen, onPlay, cards, rows, recent, onHint, expanded, setExpanded, active }: {
  feed: HomeFeed; busy: boolean; authorized: boolean; connecting: boolean; motion: boolean;
  onRefresh: () => void; onConnect: () => void; onOpen: (item: MediaItem) => void; onPlay: (item: MediaItem, context: MediaItem[]) => void;
  cards: (items: MediaItem[], limit?: number) => ReactNode; rows: (items: MediaItem[], limit?: number) => ReactNode; recent: MediaItem[]; onHint:(item:MediaItem,active?:boolean)=>void;
  expanded: string[]; setExpanded: (update: (previous: string[]) => string[]) => void; active: boolean;
}) {
  const carousel = useRef<HTMLDivElement>(null)
  const featured = feed.featured.filter(hasPortraitArtwork)
  const region = useContext(CoverRegionContext), scope = useContext(CoverCacheContext)
  const [captions, setCaptions] = useState<{ scope: string; items: Record<string,string> }>({scope:'',items:{}})
  useEffect(() => {
    if (!active) return
    let live = true
    setCaptions(previous => previous.scope === scope ? previous : {scope,items:{}})
    for (const item of feed.featured.slice(0,8)) if (item.portraitArtwork && item.kind === 'playlist') void playlistArtistCaption(item,region,scope).then(text => { if (live && text) setCaptions(previous => ({scope,items:{...(previous.scope === scope ? previous.items : {}),[item.key]:text}})) })
    return () => { live = false }
  }, [feed.updatedAt,region,scope,active])
  const move = (direction: number) => { const el = carousel.current; if (el) el.scrollBy({ left: direction * (el.clientWidth + parseFloat(getComputedStyle(el).columnGap)), behavior: motion ? 'smooth' : 'instant' }) }
  const section = (id: string, title: string, items: MediaItem[]) => items.length > 0 && <section className="music-section" key={id}><div className="section-heading"><h2>{title}</h2>{items.length > 5 && <button onClick={() => setExpanded(previous => previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id])}>{expanded.includes(id) ? '收起' : '查看全部'}<ChevronRight size={17} /></button>}</div>{cards(items, expanded.includes(id) ? items.length : 5)}</section>
  return <>
    <div className="reference-page-heading"><div className="home-title-group"><h1 className="reference-page-title">主页</h1></div><button aria-label="刷新 Apple Music 推荐" onClick={onRefresh} disabled={busy}><RefreshCw size={17} className={busy ? 'spin' : ''} />刷新</button></div>
    <section className="reference-featured"><div className="featured-heading"><h2>{feed.featuredTitle || (feed.personalized ? 'Apple Music 今日推荐' : '热门专辑')}</h2><div><button aria-label="上一组推荐" onClick={() => move(-1)}><ChevronLeft size={19} /></button><button aria-label="下一组推荐" onClick={() => move(1)}><ChevronRight size={19} /></button></div></div>
      <div className="featured-grid" ref={carousel}>{featured.length ? featured.map(media => <button key={media.key} aria-label={`${media.kind === 'song' || media.kind === 'station' ? '播放' : '打开'} ${media.title}`} data-portrait="true" style={{ '--poster-color': media.artworkColor || '#343a46' } as CSSProperties} className={`featured-poster featured-${media.kind}`} onPointerEnter={()=>onHint(media)} onPointerLeave={()=>onHint(media,false)} onFocus={()=>onHint(media)} onBlur={()=>onHint(media,false)} onClick={() => media.kind === 'song' || media.kind === 'station' ? onPlay(media, featured) : onOpen(media)}>
        <Cover item={media} layout="portrait" /><span className="poster-gradient" /><span className="poster-copy"><span className="poster-description">{captions.scope === scope && captions.items[media.key] || media.description || media.artist}</span></span><span className="poster-play"><Play size={23} fill="currentColor" /></span>
      </button>) : busy ? Array.from({ length: 3 }, (_, index) => <div className="featured-poster skeleton-poster" key={index}><img src="./artwork/placeholder.svg" alt="" /><span className="poster-copy"><small>正在同步 Apple Music</small></span></div>) : <p className="featured-unavailable">暂时没有可用的大图推荐，先听听下方的音乐。</p>}</div>
    </section>
    {feed.recommendationError && <p className="recommendation-status">{feed.personalized ? 'Apple Music 推荐暂时无法更新，正在显示上次的推荐。' : 'Apple Music 推荐暂时无法更新，下方为当前地区榜单。'}</p>}
    {feed.sections.map(group => section(group.id, group.title, group.items))}
    {section('charts-albums', '热门专辑', feed.albums)}
    {feed.songs.length > 0 && <section className="music-section"><div className="section-heading"><h2>热门歌曲</h2></div>{rows(feed.songs, 9)}</section>}
    {section('local-recent', '本机最近播放', recent)}
    {!authorized && <div className="reference-connect"><span>登录 Apple Music，同步你的个性化推荐和资料库。</span><button onClick={onConnect} disabled={connecting}>{connecting ? '正在打开登录…' : '连接 Apple Music'}<ChevronRight size={16} /></button></div>}
  </>
}
