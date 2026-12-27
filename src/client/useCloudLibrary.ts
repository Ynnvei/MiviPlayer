import { useCallback, useEffect, useRef, useState } from 'react'
import { appleClient } from './bridge'
import { allPages, artworkURL, collectionTracks, mediaItem } from './catalog'
import { readClientCache, writeClientCache } from './localCache'
import type { MediaItem } from './types'

type Profile = { name: string; artwork: string }
type CloudState = { favorites: MediaItem[]; favoritesPlaylist?: MediaItem; favoritesAt?: number; favoritesSchema?: number; profile?: Profile; profileAt?: number }
const empty: CloudState = { favorites: [] }
export function useCloudLibrary(scope: string, authorized: boolean, playlists: MediaItem[], notify: (message: string) => void, mergePlaylists: (items: MediaItem[]) => void, allowInitialSync = true) {
  const [state,setState] = useState<{scope:string;data:CloudState}>(), [hydrated,setHydrated] = useState('')
  const [prepared, setPrepared] = useState('')
  const latest = useRef(state); latest.current = state
  const identity = useRef(scope); identity.current = scope
  const visited = useRef(new Set<string>()), busy = useRef(new Set<string>())
  const verifyFavorites = useRef<(() => Promise<void>) | null>(null), verifying = useRef<Promise<void> | null>(null)
  const recentWrites=useRef(new Map<string,{item:MediaItem;value:boolean;at:number}>())
  const mergeRecent = useCallback((songs:MediaItem[],connection:string) => {
    const values=new Map(songs.map(item=>[item.key,item]))
    for(const [key,write] of recentWrites.current){if(Date.now()-write.at>30000){recentWrites.current.delete(key);continue};if(key.startsWith(connection+':')){if(write.value)values.set(write.item.key,write.item);else values.delete(write.item.key)}}
    return [...values.values()]
  },[])
  const update = useCallback((patch: Partial<CloudState>, connection = scope) => {
    if (!connection || identity.current !== connection) return
    const previous = latest.current?.scope === connection ? latest.current.data : empty
    const next = {scope:connection,data:{...previous,...patch}}
    latest.current = next; setState(next); void writeClientCache(connection,'cloud-library',next.data)
  },[scope])
  useEffect(() => {
    let live = true; setHydrated('')
    void readClientCache<CloudState>(scope,'cloud-library').then(saved => {
      if (!live || identity.current !== scope) return
      if (saved && Array.isArray(saved.data?.favorites)) { const value={scope,data:saved.data}; latest.current=value;setState(value) }
      setHydrated(scope)
    })
    return () => {live=false}
  },[scope])
  useEffect(() => {
    if (!allowInitialSync || !scope || !authorized || hydrated !== scope || visited.current.has(scope)) return
    visited.current.add(scope)
    const connection=scope, data=latest.current?.scope===scope?latest.current.data:empty
    const tasks: Promise<unknown>[] = []
    if(data.favoritesSchema !== 2 || !data.favoritesAt || Date.now()-data.favoritesAt>10*60000) tasks.push((async () => {
      try {
        let favorite=playlists.find(item=>item.favoritesPlaylist) || data.favoritesPlaylist
        if (!favorite) {
          const items=(await allPages('/v1/me/library/playlists',{include:'catalog',extend:'tags'})).map(row=>mediaItem(row,true))
          if(identity.current!==connection)return
          mergePlaylists(items);favorite=items.find(item=>item.favoritesPlaylist)
        }
        if(favorite){ const songs=await collectionTracks(favorite,'');update({favoritesPlaylist:favorite,favorites:mergeRecent(songs,connection),favoritesAt:Date.now(),favoritesSchema:2},connection) }
        else update({favorites:[],favoritesAt:Date.now(),favoritesSchema:2},connection)
      } catch { /* Retain the last confirmed cloud snapshot during outages. */ }
    })())
    if(!data.profileAt || Date.now()-data.profileAt>24*3600000) tasks.push(appleClient<{name?:string;artwork?:{url?:string;width?:number;height?:number}}>('profile').then(profile=>{
      if(identity.current!==connection)return
      if(!profile.name&&!profile.artwork?.url)return
      update({profile:{name:profile.name||'',artwork:profile.artwork?.url?artworkURL(profile.artwork.url,128,profile.artwork.width,profile.artwork.height):''},profileAt:Date.now()},connection)
    }).catch(()=>{}))
    void Promise.allSettled(tasks).then(() => { if (identity.current === connection) setPrepared(connection) })
  },[scope,authorized,hydrated,playlists,update,mergePlaylists,mergeRecent,allowInitialSync])
  const favorite = useCallback(async (item:MediaItem) => {
    if(!authorized||!scope){notify('先连接 Apple Music，再收藏到账号。');return}
    if(!item.id||item.kind==='station'||item.libraryGroup){notify('这个项目暂不支持 Apple Music 收藏。');return}
    const connection=scope, key=`${scope}:${item.key}`
    if(busy.current.has(key))return
    busy.current.add(key)
    if (latest.current?.scope !== scope || latest.current.data.favoritesSchema !== 2) {
      try { verifying.current ||= verifyFavorites.current?.() || Promise.resolve(); await verifying.current }
      catch (error) { busy.current.delete(key); if (identity.current === connection) notify((error as Error).message); return }
      finally { verifying.current = null }
      if (identity.current !== connection) { busy.current.delete(key); return }
    }
    const before=latest.current?.scope===scope?latest.current.data.favorites:[]
    const value=!before.some(row=>row.key===item.key)
    const previousWrite=recentWrites.current.get(key)
    recentWrites.current.set(key,{item,value,at:Date.now()})
    update({favorites:value?[...before,item]:before.filter(row=>row.key!==item.key),favoritesAt:Date.now()},connection)
    try {
      const result=await appleClient<{updated:boolean}>('favorite',{kind:item.kind,id:item.catalogId||item.libraryId||item.id,library:!!item.libraryId&&!item.catalogId,value})
      if(!result.updated)throw Error('Apple Music 尚未确认收藏，请重试。')
      if(identity.current!==connection)return
      notify(value?'已收藏到 Apple Music；其他设备将随账号同步。':'已取消 Apple Music 收藏。')
    } catch(error) {
      const current=latest.current?.scope===connection?latest.current.data.favorites:[]
      if(previousWrite)recentWrites.current.set(key,previousWrite);else recentWrites.current.delete(key)
      update({favorites:value?current.filter(row=>row.key!==item.key):[...current.filter(row=>row.key!==item.key),...before.filter(row=>row.key===item.key)]},connection)
      if(identity.current===connection)notify((error as Error).message)
    } finally {busy.current.delete(key)}
  },[scope,authorized,notify,update])
  const recordFavoriteSongs = useCallback((songs:MediaItem[],playlist:MediaItem) => {
    if(!playlist.favoritesPlaylist)return
    const extra=(latest.current?.scope===scope?latest.current.data.favorites:[]).filter(row=>row.kind!=='song')
    update({favoritesPlaylist:playlist,favorites:[...mergeRecent(songs,scope),...extra],favoritesAt:Date.now(),favoritesSchema:2})
  },[scope,update,mergeRecent])
  const refreshFavorites = useCallback(async () => {
    if(!scope||!authorized)return
    const connection=scope
    const known=latest.current?.scope===scope?latest.current.data.favoritesPlaylist:undefined
    let favorite=playlists.find(row=>row.favoritesPlaylist)||known
    if(!favorite){const available=(await allPages('/v1/me/library/playlists',{include:'catalog',extend:'tags'})).map(row=>mediaItem(row,true));if(identity.current!==connection)return;mergePlaylists(available);favorite=available.find(row=>row.favoritesPlaylist)}
    if(favorite){const songs=await collectionTracks(favorite,'');if(identity.current===connection)update({favoritesPlaylist:favorite,favorites:mergeRecent(songs,connection),favoritesAt:Date.now(),favoritesSchema:2},connection)}
    else update({favorites:[],favoritesAt:Date.now(),favoritesSchema:2},connection)
  },[scope,authorized,playlists,mergePlaylists,update,mergeRecent])
  verifyFavorites.current = refreshFavorites
  const current=state?.scope===scope?state.data:empty
  return {...current,favorite,recordFavoriteSongs,refreshFavorites,hydrated:!scope || hydrated===scope,ready:!scope || hydrated===scope && (!authorized || prepared===scope)}
}
