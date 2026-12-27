import { Check, MoreHorizontal, Play, Plus, Share, Shuffle } from 'lucide-react'
import Cover from './OfficialCover'
import type { MediaItem } from './types'
import GlassDetails from './GlassDetails'
import { DetailHero, editablePlaylist } from './DetailArtwork'

type HeaderProps = {
  item: MediaItem
  immersive: boolean
  count?: number
  backdrop?: string
  liked: boolean
  canPlay: boolean
  onPlay: () => void
  onShuffle: () => void
  onFavorite: () => void
  onCopy: () => void
  onQueue: () => void
  onArtist: () => void
}

export default function CollectionHeader({ item, immersive, count, backdrop, liked, canPlay, onPlay, onShuffle, onFavorite, onCopy, onQueue, onArtist }: HeaderProps) {
  const kind = item.kind === 'album' ? '专辑' : '歌单'
  const curator = item.kind === 'album'
    ? <button className="media-text-link" aria-label={`打开艺人 ${item.artist}`} onClick={onArtist}>{item.artist}</button>
    : item.artist
  const actions = <>
    <button className="collection-round" aria-label={`随机播放${kind}`} title="随机播放" onClick={onShuffle} disabled={!canPlay}><Shuffle size={22} /></button>
    <button className="client-primary collection-start" onClick={onPlay} disabled={!canPlay}><Play size={18} fill="currentColor" />播放</button>
    <button className="collection-round" aria-label={`${liked ? '取消收藏' : '收藏'}${kind}`} aria-pressed={liked} title={liked ? '已收藏' : '收藏到我喜欢的'} onClick={onFavorite}>{liked ? <Check size={23} /> : <Plus size={25} />}</button>
  </>
  const tools = <>
    <button className="collection-round collection-share" aria-label={`复制${kind}链接`} onClick={onCopy}><Share size={20} /></button>
    <GlassDetails className="collection-more" label={`${kind}更多操作`} summary={<MoreHorizontal size={24} />}>
      <button onClick={onQueue} disabled={!canPlay}>加入播放队列</button>
      <button onClick={onCopy}>复制 Apple Music 链接</button>
      <button onClick={onFavorite}>{liked ? '从我喜欢的移除' : '收藏到我喜欢的'}</button>
    </GlassDetails>
  </>
  if (immersive) return <DetailHero key={item.key} item={item} backdrop={backdrop} subtitle={curator} tools={tools} actions={actions} count={count}/>
  return <div className="collection-intro reference-collection-header"><Cover item={item} posterOverride={backdrop} still={editablePlaylist(item)} /><div className="collection-information">
    <h1>{item.title}</h1><p className="collection-curator">{curator}{item.year ? ` · ${item.year}` : ''}</p>
    {item.description && <p className="collection-description">{item.description}</p>}
    <div className="collection-actions">{actions}{tools}</div>
  </div></div>
}
