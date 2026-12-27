import { ChevronRight, Play } from 'lucide-react'
import type { ReactNode } from 'react'
import Cover from './OfficialCover'
import type { MediaItem, SearchResult } from './types'

const categories = [{ id: 'artists', title: '艺人' }, { id: 'albums', title: '专辑' }, { id: 'songs', title: '歌曲' }, { id: 'playlists', title: '歌单' }, { id: 'stations', title: '电台' }] as const
const kinds = { artist: '艺人', song: '歌曲', album: '专辑', playlist: '歌单', station: '电台' }
export default function SearchView({ query, result, filter, searching, error, setFilter, onOpen, onPlay, cards, rows, onArtist }: {
  query: string; result: SearchResult; filter: string; searching: boolean; error: boolean;
  setFilter: (value: string) => void; onOpen: (item: MediaItem) => void; onPlay: (item: MediaItem, context: MediaItem[]) => void;
  cards: (items: MediaItem[], limit?: number) => ReactNode; rows: (items: MediaItem[], limit?: number) => ReactNode;
  onArtist: (item: MediaItem) => void;
}) {
  return <div className="catalog-search-page">
    <div className="search-result-heading"><div><p>{query ? '正在显示 Apple Music 搜索结果' : '搜索 Apple Music'}</p><h1>{query ? `“${query}”` : '想听什么？'}</h1></div><span className="search-catalog-label">Apple Music</span></div>
    <div className="search-filters" aria-label="搜索结果类型">{[{ id: 'all', title: '全部' }, ...categories].map(category => <button key={category.id} aria-pressed={filter === category.id} className={filter === category.id ? 'selected' : ''} onClick={() => setFilter(category.id)}>{category.title}</button>)}</div>
    {!searching && !error && <>
      {filter === 'all' && result.topResults.length > 0 && <section className="search-top-section" aria-label="最佳结果"><h2>最佳结果</h2><div className="search-top-grid">{result.topResults.slice(0, 9).map(item => {
        const playable = item.kind === 'song' || item.kind === 'station'
        return <article className={`search-top-card ${item.kind === 'artist' ? 'search-top-artist' : ''}`} key={item.key}><button className="search-top-open" aria-label={`最佳结果：${playable ? '播放' : '打开'} ${item.title}`} onClick={() => playable ? onPlay(item, result.songs) : onOpen(item)}/><Cover item={item} /><span className="search-top-copy"><strong>{item.title}</strong><small>{kinds[item.kind]}{['song','album'].includes(item.kind) ? <> · <button className="media-text-link" aria-label={`打开艺人 ${item.artist}`} onClick={() => onArtist(item)}>{item.artist}</button></> : item.kind !== 'artist' ? ` · ${item.artist}` : ''}</small></span>{playable && <Play size={18} className="search-top-play" fill="currentColor" />}</article>
      })}</div></section>}
      {categories.map(category => (filter === 'all' || filter === category.id) && result[category.id].length > 0 && <section className={`music-section search-category search-category-${category.id}`} key={category.id}><div className="search-section-heading"><h2>{category.title}</h2>{filter === 'all' && <button onClick={() => setFilter(category.id)} aria-label={`查看全部${category.title}`}>查看全部<ChevronRight size={16} /></button>}</div>{category.id === 'songs' ? rows(result.songs, filter === 'all' ? 6 : undefined) : cards(result[category.id], filter === 'all' ? 5 : undefined)}</section>)}
      {Object.values(result).every(items => !items.length) && <div className="client-empty"><h3>换个关键词，再试一次</h3><p>搜索歌名、艺人、专辑或电台名称。</p></div>}
    </>}
  </div>
}
