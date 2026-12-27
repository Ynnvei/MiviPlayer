import { DetailHero } from './DetailArtwork'
import { Check, ChevronDown, Info, Play, Plus, Share, Shuffle } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import type { ArtistProfile, ArtistSection } from './catalog'
import Cover from './OfficialCover'
import type { MediaItem } from './types'
import GlassDetails from './GlassDetails'

const titles = { 'latest-release': '最新发行', 'top-songs': '热门歌曲', 'full-albums': '专辑', 'compilation-albums': '精选集与合辑', singles: '单曲与 EP', playlists: '艺人歌单', 'live-albums': '现场专辑', 'appears-on-albums': '参与作品', 'similar-artists': '相似艺人' }
export default function ArtistPage({ item, immersive, backdrop, onShuffle, profile, songs, liked, loading, loadingMore, onMore, onPlay, onFavorite, onOpen, onCopy, cards, rows }: {
  item: MediaItem; immersive: boolean; backdrop?: string; onShuffle: () => void; profile: ArtistProfile | null; songs: MediaItem[]; liked: boolean; loading: boolean; loadingMore: string;
  onMore: (section: ArtistSection) => void; onPlay: () => void; onFavorite: () => void; onOpen: (item: MediaItem) => void; onCopy: () => void;
  cards: (items: MediaItem[], limit?: number) => ReactNode; rows: (items: MediaItem[], limit?: number) => ReactNode;
}) {
  const artist = profile?.artist || item
  const latest = profile?.sections.find(section => section.id === 'latest-release')?.items[0]
  const more = (section: ArtistSection) => section.next && <button className="artist-load-more" disabled={!!loadingMore} onClick={() => onMore(section)} aria-label={`载入更多${titles[section.id]}`}>{loadingMore === section.id ? '正在载入…' : '载入更多'}<ChevronDown size={15} /></button>
  const info = <GlassDetails className="artist-information" label="艺人信息" summary={<Info size={21} />}><strong>{artist.title}</strong>{artist.description && <p>{artist.description}</p>}<button onClick={onCopy}>复制 Apple Music 链接</button></GlassDetails>
  const play = <button className="artist-start" aria-label={`播放 ${artist.title} 的热门歌曲`} onClick={onPlay} disabled={!songs.length}>
    <Play size={immersive ? 18 : 23} fill="currentColor" />{immersive && '播放'}
  </button>
  const favorite = <button aria-label={liked ? '取消收藏艺人' : '收藏艺人'} aria-pressed={liked} onClick={onFavorite}>{liked ? <Check size={22} /> : <Plus size={24} />}</button>
  return <div className="artist-home" aria-busy={loading}>
    {immersive ? <DetailHero key={artist.key} item={artist} backdrop={backdrop}
      tools={<><button aria-label="复制艺人链接" onClick={onCopy}><Share size={20}/></button>{info}</>}
      actions={<><button aria-label="随机播放热门歌曲" disabled={!songs.length} onClick={onShuffle}><Shuffle size={22}/></button>{play}{favorite}</>}
    /> : <header className="artist-hero"><Cover className="artist-portrait" item={artist} posterOverride={backdrop} /><h1>{artist.title}</h1>
      <div className="artist-actions">{info}{play}{favorite}</div>
    </header>}
    <div className={`artist-highlights ${latest ? '' : 'without-latest'}`}>
      {latest && <section className="artist-latest"><h2>最新发行</h2><button onClick={() => onOpen(latest)} aria-label={`打开最新发行 ${latest.title}`}><Cover item={latest} /><span><small>{latest.year || '最新发行'}</small><strong>{latest.title}</strong><small>{latest.artist}</small></span></button></section>}
      {songs.length > 0 && <section className="artist-top-songs" style={{ '--artist-song-rows': Math.ceil(songs.length / 2) } as CSSProperties}><h2>热门歌曲</h2>{rows(songs)}{profile?.sections.find(section => section.id === 'top-songs') && more(profile.sections.find(section => section.id === 'top-songs')!)}</section>}
    </div>
    {profile?.sections.filter(section => !['latest-release', 'top-songs'].includes(section.id)).map(section => <section className={`music-section artist-discography artist-view-${section.id}`} key={section.id}><div className="artist-section-heading"><h2>{titles[section.id]}</h2>{more(section)}</div>{cards(section.items)}</section>)}
    {!loading && !songs.length && !profile?.sections.length && <div className="client-empty"><h3>这位艺人暂时没有可用内容</h3><p>稍后同步 Apple Music，或在搜索中查找其他作品。</p></div>}
  </div>
}
