import { useCallback, useEffect, useRef, useState } from 'react'
import { library } from './catalog'
import { readClientCache, writeClientCache } from './localCache'
import type { MediaItem } from './types'
import { warmPlaylistArtwork } from './artworkCache'
type Snapshot = { songs: MediaItem[]; playlists: MediaItem[]; artists?: MediaItem[] }
const empty: MediaItem[] = []
const fields: (keyof MediaItem)[] = ['id','key','kind','title','artist','album','contentRating','artwork','artworkColor','artworkRatio','video','portraitArtwork','portraitVideo','portraitRatio','duration','catalogId','libraryId','artistId','albumId','description','year','inLibrary','libraryGroup','canEdit','favoritesPlaylist','isFavorite','personalMix']
const sameItems = (a: MediaItem[] = empty, b: MediaItem[] = empty) => a.length === b.length && a.every((item,index) => fields.every(key => item[key] === b[index][key]))
const sameSnapshot = (a: Snapshot, b: Snapshot) => sameItems(a.songs,b.songs) && sameItems(a.playlists,b.playlists) && sameItems(a.artists,b.artists)

export function useLibraryCache(scope: string, authorized: boolean, notify: (message: string) => void, allowInitialSync = true) {
  const [snapshot, setSnapshot] = useState<{ scope: string; value: Snapshot; at: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [hydrated, setHydrated] = useState('')
  const [settled, setSettled] = useState('')
  const initialSync = useRef(new Set<string>())
  const latest = useRef(snapshot); latest.current = snapshot
  const identity = useRef(scope); identity.current = scope
  const ticket = useRef(0), active = useRef(true), pending = useRef<{ scope: string; task: Promise<void> } | null>(null)
  const refresh = useCallback(async () => {
    if (!scope || !authorized) return
    if (pending.current?.scope === scope) return pending.current.task
    const revision = ++ticket.current
    setBusy(true)
    const task = library().then(async value => {
      if (!active.current || identity.current !== scope || revision !== ticket.current) return
      const previous = latest.current
      const data = previous?.scope === scope && sameSnapshot(previous.value,value) ? previous.value : value
      const next = { scope, value: data, at: Date.now() }; latest.current = next; setSnapshot(next)
      warmPlaylistArtwork(scope,data.playlists.map(item => item.artwork))
      await writeClientCache(scope, 'library', data)
    }).catch(error => { if (active.current && identity.current === scope && revision === ticket.current) notify(error.message) }).finally(() => { if (pending.current?.task === task) pending.current = null; if (active.current && revision === ticket.current) { setBusy(false); setSettled(scope) } })
    pending.current = { scope, task }; return task
  }, [scope, authorized, notify])
  useEffect(() => { active.current = true; return () => { active.current = false; ticket.current++ } }, [])
  useEffect(() => {
    let live = true
    // Scope changes isolate data; they do not delete it. Explicit account
    // logout clears its cache through useAppleClient, never via navigation.
    ticket.current++; pending.current = null; setBusy(false)
    setHydrated('')
    if (!scope) { latest.current = null; setSnapshot(null); return }
    void readClientCache<Snapshot>(scope, 'library').then(cached => {
      if (!live || identity.current !== scope) return
      if (cached && Array.isArray(cached.data?.songs) && Array.isArray(cached.data?.playlists) && !(latest.current?.scope === scope && latest.current.at > cached.at)) { const next = { scope, value: cached.data, at: cached.at }; latest.current = next; setSnapshot(next); warmPlaylistArtwork(scope,cached.data.playlists.map(item => item.artwork)) }
      setHydrated(scope)
    })
    return () => { live = false }
  }, [scope])
  useEffect(() => {
    // The first successful connection creates the initial cache once. Returning
    // users, reconnects and sidebar navigation never refresh an existing cache.
    if (!allowInitialSync || !scope || !authorized || hydrated !== scope || latest.current?.scope === scope || initialSync.current.has(scope)) return
    initialSync.current.add(scope); void refresh()
  }, [scope, authorized, hydrated, refresh, allowInitialSync])
  const current = snapshot?.scope === scope ? snapshot : null
  const mergePlaylists = useCallback((items:MediaItem[]) => {
    const previous=latest.current
    if(!scope || previous?.scope!==scope || identity.current!==scope)return
    const next={...previous,value:{...previous.value,playlists:sameItems(previous.value.playlists,items)?previous.value.playlists:items}}
    latest.current=next;setSnapshot(next);void writeClientCache(scope,'library',next.value)
  },[scope])
  return { songs: current?.value.songs || empty, playlists: current?.value.playlists || empty, artists: current?.value.artists || empty, cachedAt: current?.at || 0, hasCache: !!current, hydrated: !scope || hydrated === scope, ready: !scope || hydrated === scope && (!!current || !authorized || settled === scope), busy, refresh, mergePlaylists }
}
