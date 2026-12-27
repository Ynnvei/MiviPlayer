import { useEffect, useRef, useState } from 'react'
import { Check, LoaderCircle, Search, X } from 'lucide-react'
import { appleClient } from './bridge'
import { allPages, mediaItem } from './catalog'
import { readClientCache, writeClientCache } from './localCache'
import Cover from './OfficialCover'
import type { MediaItem } from './types'
import { useSurfaceMotion } from './useSurfaceMotion'

export default function PlaylistPicker({ item, scope, region, playlists, close, notify, onAdded, mergePlaylists }: {item:MediaItem|null;scope:string;region:string;playlists:MediaItem[];close:()=>void;notify:(message:string)=>void;onAdded:(playlist:MediaItem,song:MediaItem)=>void;mergePlaylists:(items:MediaItem[])=>void}) {
  const identity=useRef(scope);identity.current=scope
  const surface=useSurfaceMotion<HTMLElement>(!!item),backdrop=useSurfaceMotion<HTMLDivElement>(!!item,undefined,'fade')
  const [songs,setSongs]=useState<MediaItem[]>(playlists),[query,setQuery]=useState(''),[busy,setBusy]=useState(''),[loading,setLoading]=useState(false),[error,setError]=useState('')
  const [display,setDisplay]=useState(item)
  useEffect(()=>{if(item){setDisplay(item);setQuery('');setError('');setBusy('');setSongs(playlists)}},[item])
  useEffect(()=>{
    if(!item || playlists.every(row=>typeof row.canEdit==='boolean'))return
    let live=true;setLoading(true)
    void allPages('/v1/me/library/playlists',{include:'catalog',extend:'tags'}).then(rows=>{if(live){const list=rows.map(row=>mediaItem(row,true));setSongs(list);mergePlaylists(list)}}).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)})
    return()=>{live=false}
  },[item,playlists,mergePlaylists])
  const add=async(playlist:MediaItem)=>{
    if(!item || busy || !scope)return
    const song=item,connection=scope;setBusy(playlist.key);setError('')
    try{
      const result=await appleClient<{added:boolean}>('playlist-add',{playlistId:playlist.libraryId||playlist.id,id:song.catalogId||song.libraryId||song.id,library:!!song.libraryId&&!song.catalogId})
      if(!result.added)throw Error('Apple Music 尚未确认添加，请重试。')
      if(identity.current!==connection)return
      // Patch any cached track snapshot, preserving full library metadata.
      const key=`tracks:${region}:${playlist.key}`,cached=await readClientCache<MediaItem[]>(connection,key);if(cached&&Array.isArray(cached.data))await writeClientCache(connection,key,[...cached.data,song])
      onAdded(playlist,song);notify(`已加入 ${playlist.title}，Apple Music 已接受更新。`);close()
    }catch(e){setError((e as Error).message)}finally{setBusy('')}
  }
  if(!backdrop.mounted)return null
  const choices=songs.filter(row=>row.canEdit===true&&!row.favoritesPlaylist&&row.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  return <div className="client-scrim motion-surface" ref={backdrop.ref} data-open={!!item} inert={!item} aria-hidden={!item} onMouseDown={event=>{if(event.target===event.currentTarget&&!busy)close()}}><section ref={surface.ref} className="playlist-picker glass-surface motion-surface" role="dialog" aria-label="加入 Apple Music 歌单" aria-modal="true" data-open={!!item} onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();if(!busy)close()}}}><header><div><h2>加入歌单</h2><p>{display?.title}</p></div><button aria-label="关闭歌单选择" disabled={!!busy} onClick={close}><X size={19}/></button></header><label className="playlist-picker-search"><Search size={16}/><input aria-label="查找歌单" value={query} onChange={event=>setQuery(event.target.value)} placeholder="查找歌单"/></label><div className="playlist-picker-list">{choices.map(playlist=><button key={playlist.key} aria-label={`加入 ${playlist.title}`} disabled={!!busy} onClick={()=>void add(playlist)}><Cover item={playlist}/><span>{playlist.title}</span>{busy===playlist.key?<LoaderCircle size={18} className="spin"/>:<Check size={17}/>}</button>)}{!loading&&!choices.length&&<p>暂无可编辑的歌单。你可以先在 Apple Music 创建歌单，再同步资料库。</p>}</div>{loading&&<p role="status">正在读取你的歌单…</p>}{error&&<p role="alert" className="playlist-picker-error">{error}</p>}</section></div>
}
