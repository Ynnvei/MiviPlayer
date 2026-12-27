import { appleClient } from './bridge'
import type { CatalogResource, MediaItem, MediaKind, SearchResult } from './types'

export const artworkURL = (value?: string, size = 640, width?: number, height?: number) => {
  if (!value) return './artwork/placeholder.svg'
  const longest = Math.max(width || 0, height || 0)
  const w = longest && width && height ? Math.max(1, Math.round(size * width / longest)) : size
  const h = longest && width && height ? Math.max(1, Math.round(size * height / longest)) : size
  const result = value.replaceAll('{w}', String(w)).replaceAll('{h}', String(h)).replaceAll('{f}', 'jpg').replaceAll('{c}', 'bb')
  try { return new URL(result).protocol === 'https:' ? result : './artwork/placeholder.svg' } catch { return './artwork/placeholder.svg' }
}
function linkedURLId(value:unknown,kind:'artist'|'album') {try{const url=new URL(String(value));if(url.protocol!=='https:'||url.hostname!=='music.apple.com')return;return url.pathname.match(new RegExp(`/${kind}/(?:[^/]+/)?(\\d+)(?:/|$)`))?.[1]}catch{return}}
export function mediaItem(raw: any, inLibrary = false): MediaItem {
  const local = raw.attributes || raw
  const linked = raw.relationships?.catalog?.data?.[0]
  // Library artists often contain only a name. include=catalog puts the
  // portrait and public metadata on the related catalog artist, not the root.
  const attributes = { ...(linked?.attributes || {}), ...local, artwork: local.artwork?.url ? local.artwork : linked?.attributes?.artwork }
  const kind: MediaKind = /station/.test(raw.type || '') ? 'station' : /playlist/.test(raw.type || '') ? 'playlist' : /album/.test(raw.type || '') ? 'album' : /artist/.test(raw.type || '') ? 'artist' : 'song'
  const params = attributes.playParams || {}
  const portrait = attributes.editorialVideo?.motionTallVideo3x4 || attributes.editorialVideo?.motionDetailTall
  const portraitFrame = portrait?.previewFrame
  const personalMix = attributes.playlistType === 'personal-mix'
  const catalogId = params.catalogId || (kind === 'playlist' ? params.globalId : undefined) || raw.relationships?.catalog?.data?.[0]?.id || (!/^library-/.test(raw.type || '') ? raw.id : undefined)
  const id = String(catalogId || params.id || raw.id || '')
  return {
    id, key: `${kind}:${id}`, kind, title: attributes.name || attributes.title || '未命名', contentRating: attributes.contentRating,
    artist: attributes.artistName || attributes.curatorName || (kind === 'station' ? 'Apple Music 电台' : 'Apple Music'),
    album: attributes.albumName || '', artwork: artworkURL(attributes.artwork?.url, 640, personalMix ? undefined : attributes.artwork?.width, personalMix ? undefined : attributes.artwork?.height),
    artworkColor: /^[a-f\d]{6}$/i.test(attributes.artwork?.bgColor || '') ? `#${attributes.artwork.bgColor}` : undefined,
    artworkRatio: personalMix ? 1 : attributes.artwork?.width > 0 && attributes.artwork?.height > 0 ? attributes.artwork.width/attributes.artwork.height : undefined,
    artistId: raw.relationships?.artists?.data?.[0]?.id || linked?.relationships?.artists?.data?.[0]?.id || attributes.artistId || linkedURLId(attributes.artistUrl,'artist'),
    albumId: raw.relationships?.albums?.data?.[0]?.id || linked?.relationships?.albums?.data?.[0]?.id || attributes.albumId || linkedURLId(attributes.url,'album'),
    video: officialMotion(attributes.editorialVideo),
    portraitArtwork: portraitFrame?.url ? artworkURL(portraitFrame.url,960,portraitFrame.width,portraitFrame.height) : undefined,
    portraitVideo: officialMotion(attributes.editorialVideo,'portrait'),
    portraitRatio: portraitFrame?.width > 0 && portraitFrame?.height > 0 ? portraitFrame.width/portraitFrame.height : .75,
    duration: Math.max(0, Number(attributes.durationInMillis) || 0) / 1000,
    canEdit: typeof attributes.canEdit === 'boolean' ? attributes.canEdit : undefined,
    favoritesPlaylist: kind === 'playlist' && (attributes.tags?.includes('favorited') || (attributes.canEdit === false && /^favou?rite\s+songs$/i.test(attributes.name || ''))),
    isFavorite: attributes.inFavorites === true || attributes.isFavorite === true,
    personalMix,
    catalogId: catalogId ? String(catalogId) : undefined, libraryId: /^library-/.test(raw.type || '') ? String(raw.id) : undefined, inLibrary,
    description: String(attributes.description?.standard || attributes.editorialNotes?.short || '').replace(/<[^>]*>/g, '').slice(0, 500),
    year: attributes.releaseDate?.slice(0, 4),
    genre: Array.isArray(attributes.genreNames) ? attributes.genreNames.find((name: unknown) => typeof name === 'string' && name !== 'Music') : undefined,
    trackNumber: Number.isInteger(attributes.trackNumber) && attributes.trackNumber > 0 ? attributes.trackNumber : undefined,
  }
}
const artistArtworkCache = new Map<string, { at: number; promise: Promise<string | undefined> }>()
export async function artistArtwork(item: Pick<MediaItem, 'kind' | 'id' | 'catalogId'>, region: string): Promise<string | undefined> {
  const id = item.catalogId || (/^\d+$/.test(item.id) ? item.id : undefined)
  if (item.kind !== 'artist' || !id || !/^[a-z]{2}$/.test(region)) return
  const key = `${region}:${id}`, cached = artistArtworkCache.get(key)
  if (cached && Date.now() - cached.at < 30000) return cached.promise
  const promise = catalog(`/v1/catalog/${region}/artists/${id}`).then(response => {
    const raw = response.data?.[0]
    const url = raw?.attributes?.artwork?.url
    return url ? artworkURL(url, 640, raw.attributes.artwork.width, raw.attributes.artwork.height) : undefined
  }).catch(() => undefined)
  if (artistArtworkCache.size >= 200) artistArtworkCache.delete(artistArtworkCache.keys().next().value!)
  artistArtworkCache.set(key, { at: Date.now(), promise })
  return promise
}
export function officialMotion(editorial: any, layout: 'square' | 'portrait' = 'square'): string | undefined {
  for (const key of layout === 'portrait' ? ['motionTallVideo3x4','motionDetailTall'] : ['motionSquareVideo1x1', 'motionDetailSquare', 'motionSquareVideo', 'motionDetailTall']) {
    const raw = editorial?.[key]
    const url = typeof raw?.video === 'string' ? raw.video : raw?.video?.url || raw?.url
    if (typeof url === 'string') { try { if (new URL(url).protocol === 'https:') return url } catch {} }
  }
}
const motionCache = new Map<string, { at: number; promise: Promise<string | undefined> }>()
export async function motionArtwork(item: MediaItem, region: string, layout: 'square' | 'portrait' = 'square'): Promise<string | undefined> {
  const provided = layout === 'portrait' ? item.portraitVideo : item.video
  if (provided) return provided
  if (!/^[a-z]{2}$/.test(region) || !['song', 'album', 'playlist'].includes(item.kind) || item.libraryGroup || !item.catalogId) return
  if(item.kind==='song' && item.albumId)return motionArtwork({...item,id:item.albumId,key:`album:${item.albumId}`,kind:'album',catalogId:item.albumId,video:undefined,portraitVideo:undefined},region,layout)
  const key = `${region}:${item.key}:${layout}`, cached = motionCache.get(key)
  if (cached && Date.now() - cached.at < 15 * 60 * 1000) return cached.promise
  const promise = catalog(`/v1/catalog/${region}/${item.kind === 'song' ? 'songs' : item.kind === 'album' ? 'albums' : 'playlists'}/${item.catalogId}`, { extend: 'editorialVideo' }).then(async response => {
    const raw = response.data?.[0], video = officialMotion(raw?.attributes?.editorialVideo,layout)
    const albumId = item.kind === 'song' ? item.albumId || linkedURLId(raw?.attributes?.url,'album') || raw?.relationships?.albums?.data?.[0]?.id : undefined
    return video || (albumId ? motionArtwork({ ...item, id: albumId, key: `album:${albumId}`, kind: 'album', catalogId: albumId }, region,layout) : undefined)
  }).catch(() => undefined)
  if (motionCache.size >= 200) motionCache.delete(motionCache.keys().next().value!)
  motionCache.set(key, { at: Date.now(), promise })
  return promise
}
export function snapshotItem(raw: any): MediaItem | null {
  if (!raw?.id) return null
  return { ...raw, libraryId: raw.libraryId || (/^i\./.test(raw.id) ? raw.id : undefined), key: `song:${raw.id}`, artwork: artworkURL(raw.artwork, 1200, raw.artworkWidth, raw.artworkHeight), kind: 'song' }
}
export async function catalog(path: string, options: Record<string, unknown> = {}): Promise<CatalogResource> {
  return appleClient('catalog', { path, options })
}
export async function storefront(fallback = '') {
  try {
    const response = await catalog('/v1/me/storefront')
    const region = response.data?.[0]?.id
    if (/^[a-z]{2}$/.test(region)) return region as string
  } catch (error) { if (!fallback) throw error }
  if (/^[a-z]{2}$/.test(fallback)) return fallback
  throw new Error('请先连接 Apple Music，读取账户所在地区。')
}
export async function searchCatalog(region: string, query: string): Promise<SearchResult> {
  const response = await catalog(`/v1/catalog/${region}/search`, { term: query.trim(), types: 'songs,albums,playlists,artists,stations', with: 'topResults', limit: 25, extend: 'editorialVideo' })
  const results = Object.fromEntries(['topResults', 'songs', 'albums', 'playlists', 'artists', 'stations'].map(type => [type, (response.results?.[type]?.data || []).filter((raw: any) => /^(songs|albums|playlists|artists|stations)$/.test(raw.type) && raw.attributes?.name).map((raw: any) => mediaItem(raw))])) as SearchResult
  // When the service omits topResults, retain its category order. Do not invent
  // an artist-first or song-first ranking based on the query text.
  if (!results.topResults.length) results.topResults = Object.keys(response.results || {}).filter(type => type !== 'topResults').flatMap(type => results[type as keyof SearchResult] || []).slice(0, 9)
  return results
}
const suggestionCache = new Map<string, { at: number; task: Promise<MediaItem[]> }>()
export function searchSuggestions(region: string, query: string): Promise<MediaItem[]> {
  const key = `${region}:${query}`, cached = suggestionCache.get(key)
  if (cached && Date.now() - cached.at < 20000) return cached.task
  const task = catalog(`/v1/catalog/${region}/search`, { term: query, types: 'songs,albums,playlists,artists,stations', with: 'topResults', limit: 6 }).then(response => {
    const results = response.results || {}, ranked = results.topResults?.data || Object.values(results).flatMap(group => group.data || [])
    return [...new Map<string, MediaItem>(ranked.filter((raw: any) => /^(songs|albums|playlists|artists|stations)$/.test(raw.type) && raw.attributes?.name).map((raw: any) => { const item = mediaItem(raw); return [item.key, item] as [string, MediaItem] })).values()].slice(0, 8)
  }).catch(error => { suggestionCache.delete(key); throw error })
  if (suggestionCache.size >= 60) suggestionCache.delete(suggestionCache.keys().next().value!)
  suggestionCache.set(key, { at: Date.now(), task }); return task
}
export async function charts(region: string) {
  const response = await catalog(`/v1/catalog/${region}/charts`, { types: 'songs,albums', limit: 18, extend: 'editorialVideo' })
  const list = (type: string) => (response.results?.[type]?.[0]?.data || response.results?.[type]?.data || []).map((raw: any) => mediaItem(raw)) as MediaItem[]
  return { songs: list('songs'), albums: list('albums') }
}
export type FeedSection = { id: string; title: string; items: MediaItem[]; kind?: string }
const captionCache = new Map<string, { at: number; task: Promise<string> }>()
export function playlistArtistCaption(item: MediaItem, region: string, scope: string): Promise<string> {
  if (item.kind !== 'playlist' || !item.catalogId || !scope) return Promise.resolve('')
  const key = `${scope}:${region}:${item.key}`, saved = captionCache.get(key)
  if (saved && Date.now()-saved.at < 5*60000) return saved.task
  const task = catalog(`/v1/catalog/${region}/playlists/${item.catalogId}/tracks`, { limit: 6, extend: 'artistUrl' }).then(response => {
    const names = [...new Set<string>((response.data || []).map((row: any) => row.attributes?.artistName).filter((name: unknown) => typeof name === 'string' && name))]
    return names.slice(0,6).join(', ')+(response.next ? ' 等' : '')
  }).catch(() => '')
  if (captionCache.size >= 100) captionCache.delete(captionCache.keys().next().value!)
  captionCache.set(key,{at:Date.now(),task}); return task
}
export type HomeFeed = { songs: MediaItem[]; albums: MediaItem[]; playlists: MediaItem[]; featured: MediaItem[]; sections: FeedSection[]; personalized: boolean; recommendationError: boolean; updatedAt: number; featuredTitle?: string; nextUpdateAt?: number }
export const hasPortraitArtwork = (item: MediaItem) => !!item.portraitArtwork && (item.portraitRatio || .75) < .9 && (item.portraitRatio || .75) > .45
const portraitCache = new Map<string, { at: number; task: Promise<Partial<MediaItem>> }>()
async function featuredPortraits(items: MediaItem[], region: string) {
  const resolved = new Map(items.filter(hasPortraitArtwork).map(item => [item.key, item]))
  // Recommendations sometimes omit editorialVideo even when requested. Resolve
  // public metadata for a bounded set; square artwork remains in its own shelf.
  const candidates = items.filter(item => !hasPortraitArtwork(item) && !item.personalMix && ['playlist', 'album'].includes(item.kind) && item.catalogId).slice(0, 24)
  for (let offset = 0; resolved.size < 4 && offset < candidates.length; offset += 8) {
    await Promise.all(candidates.slice(offset, offset + 8).map(async item => {
      const key = `${region}:${item.key}`, cached = portraitCache.get(key)
      let task = cached && Date.now() - cached.at < 15 * 60000 ? cached.task : undefined
      if (!task) {
        task = catalog(`/v1/catalog/${region}/${item.kind === 'album' ? 'albums' : 'playlists'}/${item.catalogId}`, { extend: 'editorialVideo' }).then(response => {
          const raw = response.data?.[0]
          if (!raw?.attributes) return {}
          const detail = mediaItem({ ...raw, id: item.catalogId, type: item.kind === 'album' ? 'albums' : 'playlists' })
          return { portraitArtwork: detail.portraitArtwork, portraitVideo: detail.portraitVideo, portraitRatio: detail.portraitRatio }
        }).catch(() => ({}))
        if (portraitCache.size >= 200) portraitCache.delete(portraitCache.keys().next().value!)
        portraitCache.set(key, { at: Date.now(), task })
      }
      const enriched = { ...item, ...await task }
      if (hasPortraitArtwork(enriched)) resolved.set(item.key, enriched)
    }))
  }
  return items.flatMap(item => resolved.has(item.key) ? [resolved.get(item.key)!] : []).slice(0, 24)
}
export async function homeFeed(region: string, authorized: boolean): Promise<HomeFeed> {
  const minutes = -new Date().getTimezoneOffset()
  const digits = (value: number) => String(value).padStart(2, '0')
  const timezone = (minutes < 0 ? '-' : '+') + digits(Math.floor(Math.abs(minutes) / 60)) + ':' + digits(Math.abs(minutes) % 60)
  const [rankings, recommended] = await Promise.all([
    charts(region).catch(() => ({ songs: [], albums: [] })),
    authorized ? catalog('/v1/me/recommendations', {
      name: 'listen-now', platform: 'web', timezone, 'format[resources]': 'map',
      'include[personal-recommendation]': 'contents,primary-content',
      'include[library-playlists]': 'catalog',
      types: 'albums,artists,library-albums,library-playlists,playlists,songs,stations',
      extend: 'plainEditorialNotes,plainEditorialCard,editorialVideo,editorialArtwork',
      limit: 25,
    }).catch(() => null) : Promise.resolve(null),
  ])
  const unique = (rows: MediaItem[]) => [...new Map(rows.map(row => [row.key, row])).values()]
  const resources = recommended as (CatalogResource & { resources?: Record<string, Record<string, any>> }) | null
  const hydrate = (ref: any) => ref.attributes ? ref : resources?.resources?.[ref.type]?.[ref.id]
  const groups = (recommended?.data || []).map(hydrate).filter(Boolean)
  const sections: FeedSection[] = groups.map((group, index) => {
    const rows = [
      ...(group.relationships?.['primary-content']?.data || []),
      ...(group.relationships?.contents?.data || []),
    ]
    const items = unique(rows.flatMap((ref: any) => {
      const row = hydrate(ref)
      if (!row?.attributes?.name || !/^(songs|albums|playlists|stations|artists|library-albums|library-playlists)$/.test(row.type)) return []
      return [mediaItem(row, row.type.startsWith('library-'))]
    }))
    return {
      id: String(group.id || 'recommendation-' + index),
      kind: group.attributes?.kind,
      title: typeof group.attributes?.title === 'string' ? group.attributes.title :
        group.attributes?.title?.stringForDisplay || 'Apple Music 推荐',
      items,
    }
  }).filter(group => group.items.length)
  const all = unique(sections.flatMap(group => group.items))
  const playlists = all.filter(row => row.kind === 'playlist')
  // Surface the current official recommendation groups, including albums,
  // editorial playlists, artist picks and stations. Personal mixes keep their
  // own shelf instead of permanently occupying the hero on every visit.
  const daily = sections.filter(group => group.kind !== 'recently-played' && !group.items.every(item => item.personalMix))
  const candidates = unique(Array.from({length:Math.max(0,...daily.map(group=>group.items.length))},(_,index) => daily.flatMap(group => group.items[index] ? [group.items[index]] : [])).flat()).filter(item => !item.personalMix)
  const featured = await featuredPortraits(candidates.length ? candidates : rankings.albums, region)
  const updates = groups.map(group => Date.parse(group.attributes?.nextUpdateDate || '')).filter(time => Number.isFinite(time) && time > Date.now())
  if (!sections.length && !rankings.albums.length && !rankings.songs.length) throw new Error('暂时无法同步 Apple Music 内容，请稍后刷新。')
  return { ...rankings, playlists, sections, featured, featuredTitle: sections.length ? 'Apple Music 今日推荐' : '热门专辑', nextUpdateAt: updates.length ? Math.min(...updates) : undefined, personalized: sections.length > 0, recommendationError: authorized && !sections.length, updatedAt: Date.now() }
}
export async function stations(region: string, query = 'Apple Music') {
  const response = await catalog(`/v1/catalog/${region}/search`, { term: query, types: 'stations', limit: 25 })
  return (response.results?.stations?.data || []).map((raw: any) => mediaItem(raw)) as MediaItem[]
}
export async function allPages(path: string, options: Record<string, unknown> = {}, onPage?:(items:any[],next?:string)=>void,maxPages=Infinity) {
  const items: any[] = [], visited = new Set<string>()
  let next: string | undefined = path
  while (next && visited.size<maxPages) {
    const parsed = new URL(next, 'https://api.music.apple.com')
    if (parsed.origin !== 'https://api.music.apple.com' || parsed.pathname !== path || visited.has(parsed.href) || visited.size >= 1000) throw new Error('Apple Music 分页返回异常，请重试。')
    visited.add(parsed.href)
    const response = await catalog(path, { ...options, limit: 100, ...Object.fromEntries(parsed.searchParams) })
    items.push(...(response.data || [])); next = response.next;if(onPage)onPage(items,next)
  }
  return items
}
export async function library() {
  const [songs, playlists, artists] = await Promise.all([allPages('/v1/me/library/songs', { include: 'catalog' }), allPages('/v1/me/library/playlists', { include: 'catalog', extend: 'tags' }), allPages('/v1/me/library/artists', { include: 'catalog' }).catch(() => [])])
  return { songs: songs.map(raw => mediaItem(raw, true)), playlists: playlists.map(raw => ({ ...mediaItem(raw, true), libraryId: raw.id })), artists: artists.map(raw => mediaItem(raw, true)) }
}
export async function collectionTracks(item: MediaItem & { libraryId?: string }, region: string, onPage?:(items:MediaItem[],complete:boolean)=>void,maxPages=Infinity) {
  const route = item.libraryId && item.kind === 'playlist' ? `/v1/me/library/playlists/${item.libraryId}/tracks` : item.kind === 'artist' ? `/v1/catalog/${region}/artists/${item.id}/view/top-songs` : `/v1/catalog/${region}/${item.kind === 'album' ? 'albums' : 'playlists'}/${item.id}/tracks`
  const normalize=(rows:any[])=>rows.map(raw=>{const media=mediaItem(raw,!!item.inLibrary);return item.kind==='album'?{...media,albumId:item.catalogId||item.id}:media})
  return normalize(await allPages(route, route.startsWith('/v1/me/') ? {include:'catalog'} : {extend:'artistUrl'},onPage?(items,next)=>onPage(normalize(items),!next):undefined,maxPages))
}

const relatedCache = new Map<string, { at: number; task: Promise<MediaItem> }>()
export function relatedMedia(item: MediaItem, region: string, kind: 'artist' | 'album'): Promise<MediaItem> {
  if (item.kind === kind) return Promise.resolve(item)
  const key = `${region}:${item.key}:${kind}`, cached = relatedCache.get(key)
  if (cached && Date.now()-cached.at < 15*60000) return cached.task
  const task = (async () => {
    let id = kind === 'artist' ? item.artistId : item.albumId
    if (!id && item.catalogId && ['song','album'].includes(item.kind)) {
      try {
        const response = await catalog(`/v1/catalog/${region}/${item.kind === 'album' ? 'albums' : 'songs'}/${item.catalogId}`, { extend: 'artistUrl' })
        const mapped=response.data?.[0]?mediaItem(response.data[0]):undefined
        id=kind==='artist'?mapped?.artistId:mapped?.albumId
        const related = response.data?.[0]?.relationships?.[`${kind}s`]?.data?.[0]
        if (related?.attributes?.name) return mediaItem(related)
        id ||= related?.id
      } catch { /* Exact catalog search remains available for older metadata. */ }
    }
    const title = kind === 'artist' ? item.artist : item.album
    if (id && /^[a-zA-Z0-9._-]+$/.test(String(id))) return { ...item, kind, id: String(id), key: `${kind}:${id}`, title, duration: 0, catalogId: String(id), libraryId: undefined, libraryGroup: undefined, artwork: kind === 'artist' ? './artwork/placeholder.svg' : item.artwork, video: undefined }
    if (!title) throw new Error(kind === 'artist' ? '这首歌暂时没有可用的艺人信息。' : '这首歌暂时没有可用的专辑信息。')
    const results = await searchCatalog(region, kind === 'artist' ? title : `${title} ${item.artist}`)
    const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/[\s\p{P}]/gu,'')
    const found = (kind === 'artist' ? results.artists : results.albums).find(row => normalize(row.title) === normalize(title) && (kind === 'artist' || normalize(row.artist) === normalize(item.artist)))
    if (!found) throw new Error(kind === 'artist' ? '暂时无法定位这位艺人的官方主页。' : '暂时无法定位这张专辑。')
    return found
  })()
  if (relatedCache.size >= 200) relatedCache.delete(relatedCache.keys().next().value!)
  relatedCache.set(key, { at: Date.now(), task })
  void task.catch(() => { relatedCache.delete(key) })
  return task
}

export const artistViews = ['latest-release', 'top-songs', 'full-albums', 'compilation-albums', 'singles', 'playlists', 'live-albums', 'appears-on-albums', 'similar-artists'] as const
export type ArtistView = typeof artistViews[number]
export type ArtistSection = { id: ArtistView; items: MediaItem[]; next?: string }
export type ArtistProfile = { artist: MediaItem; sections: ArtistSection[]; viewsVersion?: number }
export async function artistProfile(item: MediaItem, region: string): Promise<ArtistProfile> {
  const response = await catalog(`/v1/catalog/${region}/artists/${item.catalogId || item.id}`, { views: artistViews.join(','), extend: 'editorialVideo' })
  const raw = response.data?.[0]
  if (!raw?.attributes?.name) throw new Error('暂时无法读取艺人主页，请稍后重试。')
  return { viewsVersion: 2, artist: { ...item, ...mediaItem(raw), inLibrary: item.inLibrary, libraryId: item.libraryId }, sections: artistViews.map(id => ({ id, items: (raw.views?.[id]?.data || []).filter((row: any) => row.attributes?.name && /^(songs|albums|playlists|artists)$/.test(row.type)).map((row: any) => mediaItem(row)), next: raw.views?.[id]?.next })).filter(section => section.items.length > 0) }
}
export async function artistViewNext(artist: MediaItem, region: string, section: ArtistSection): Promise<ArtistSection> {
  const path = `/v1/catalog/${region}/artists/${artist.catalogId || artist.id}/view/${section.id}`
  const next = new URL(section.next || '', 'https://api.music.apple.com')
  if (!section.next || next.origin !== 'https://api.music.apple.com' || next.pathname !== path) throw new Error('艺人内容分页异常，请重试。')
  const response = await catalog(path, { ...Object.fromEntries(next.searchParams), limit: 25, extend: 'editorialVideo' })
  const rows = (response.data || []).filter((row: any) => row.attributes?.name && /^(songs|albums|playlists|artists)$/.test(row.type)).map((row: any) => mediaItem(row))
  return { ...section, items: [...new Map([...section.items, ...rows].map(row => [row.key, row])).values()], next: response.next === section.next ? undefined : response.next }
}
