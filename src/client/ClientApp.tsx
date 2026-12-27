import ScrollIndicator from './ScrollIndicator'
import PlaybackArtwork from '../PlaybackArtwork'
import { useArtworkTone } from './artworkTone'
import { useDetailArtwork, useDetailCover } from './DetailArtwork'
import LyricControlIcon from '../LyricControlIcon'
import { useSidebar } from './useSidebar'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import PlayerLayoutPicker from '../PlayerLayoutPicker'
import SoftwareUpdate, { useSoftwareUpdate } from './SoftwareUpdate'
import WordLyricsToggle from '../WordLyricsToggle'
import { handlePlaybackSpace } from '../playbackShortcut'
import type { CSSProperties, FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, Clock3, Disc3, Grid2X2, Headphones, Heart, Home, Library, ListMusic, LoaderCircle, Maximize2, MessageSquareText, Mic, Minus, Moon, MoreHorizontal, Music2, PanelLeft, Pause, Play, Plus, Radio, RefreshCw, Repeat, Search, Settings2, Shuffle, SkipBack, SkipForward, Sun, Upload, Volume2, X } from 'lucide-react'
import CompanionLyrics from '../CompanionLyrics'
import ClientLyricsMenu from './ClientLyricsMenu'
import LyricPriority from '../LyricPriority'
import { defaultPrefs, formatTime, parseLyrics, readSaved, save, savedPreferences } from '../library'
import { normalizeLyricPriority } from '../lyricSources'
import { useSongAssets } from '../useSongAssets'
import LyricVersionPicker from '../LyricVersionPicker'
import { useMotionAllowed } from '../useReferenceMotion'
import type { Preferences, Track, WindowState } from '../types'
import { appleClient } from './bridge'
import { artistProfile, artistViewNext, homeFeed, collectionTracks, relatedMedia, searchCatalog, stations, storefront } from './catalog'
import type { ArtistProfile, ArtistSection, HomeFeed } from './catalog'
import { emptySearch, idleItem } from './types'
import type { MediaItem, SearchResult } from './types'
import { useAppleClient } from './useAppleClient'
import { useKaraoke } from './useKaraoke'
import KaraokeButton from './KaraokeButton'
import { useLyricsScene } from './useLyricsScene'
import PlaybackVolume from './PlaybackVolume'
import PlaybackProgress from './PlaybackProgress'
import AirplayPicker from './AirplayPicker'
import { useAirplay } from './useAirplay'
import { version } from '../../package.json'
import { useContentTransition, usePageEntrance } from './useContentTransition'
import { usePageHistory } from './usePageHistory'
import { useSmoothScrolling } from './useSmoothScrolling'
import { CoverCacheContext, CoverMotionContext, CoverRegionContext } from './OfficialCover'
import CollectionHeader from './CollectionHeader'
import HomeView from './HomeView'
import SidebarPlaylists from './SidebarPlaylists'
import PlaylistPicker from './PlaylistPicker'
import { useCloudLibrary } from './useCloudLibrary'
import SearchView from './SearchView'
import SearchBox from './SearchBox'
import ArtistPage from './ArtistPage'
import { useArtworkRatio } from '../useArtworkRatio'
import { useOfficialMotion } from './useOfficialMotion'
import { useLibraryCache } from './useLibraryCache'
import { readClientCache, writeClientCache } from './localCache'
import './client.css'
import './reference-layout.css'
import './client-refinements.css'
import './catalog-pages.css'
import './glass-ui.css'
import './interface-polish.css'
import './cloud-library.css'
import './startup.css'
import './monochrome.css'
import './detail-artwork.css'
import './collection-tracks.css'
import './web-player.css'
import './settings.css'
import { useStartup } from './useStartup'
import { cancelCollectionHint, hintCollection, loadCollection, peekCollection } from './collectionCache'
import type { CollectionData } from './collectionCache'
import { MediaGrid, MediaRows, QueueItems } from './MediaViews'
import GlassDetails from './GlassDetails'
import { changeApplicationMode, SurfaceMotionContext, useStableCallback, useSurfaceMotion } from './useSurfaceMotion'

type Page = 'home' | 'browse' | 'radio' | 'library' | 'playlists' | 'favorites' | 'search' | 'collection' | 'artists' | 'albums' | 'recent'
const labels: Record<Page, string> = { home: '主页', browse: '新发现', radio: '广播', library: '歌曲', playlists: '所有播放列表', favorites: 'Favourite Songs', search: '搜索', collection: '音乐精选', artists: '艺人', albums: '专辑', recent: '最近添加' }

export default function ClientApp() {
  const sidebar = useSidebar()
  const { collapsed } = sidebar
  const [nativeWindow, setNativeWindow] = useState<WindowState>({ maximized: false, fullscreen: false })
  const [browserFullscreen, setBrowserFullscreen] = useState(!!document.fullscreenElement)
  const [prefs, setPrefs] = useState<Preferences>(() => { const stored = savedPreferences(); return { ...defaultPrefs, ...stored, lyricPriority: normalizeLyricPriority(stored.lyricPriority, stored.lyricSource) } })
  const motion = useMotionAllowed(prefs.motion)
  const route = useContentTransition<Page>('home')
  const page = route.page
  const setPage = (next: Page, key = ''): void => history.visit(next, key)
  const [theme, setTheme] = useState(() => readSaved<'light' | 'dark'>('client.theme', 'dark'))
  const [highFrameRate, setHighFrameRate] = useState(() => readSaved('client.highFrameRate', true))
  useSmoothScrolling(motion, highFrameRate ? 120 : 60)
  const [query, setQuery] = useState(''), [searched, setSearched] = useState('')
  const [result, setResult] = useState<SearchResult>(emptySearch), [filter, setFilter] = useState('all')
  const [searching, setSearching] = useState(false), [contentBusy, setContentBusy] = useState(false)
  const [catalogue, setCatalogue] = useState<HomeFeed>({ songs: [], albums: [], playlists: [], featured: [], sections: [], personalized: false, recommendationError: false, updatedAt: 0 })
  const [feedRevision, setFeedRevision] = useState(0)
  const [feedReady, setFeedReady] = useState('')
  const [startupReady, setStartupReady] = useState(false)
  const [homeExpanded, setHomeExpanded] = useState<string[]>([])
  const lastFeedRequest = useRef({ identity: '', revision: -1, at: 0 })
  const liveFeedScope = useRef('')
  const [radio, setRadio] = useState<MediaItem[]>([]), [radioQuery, setRadioQuery] = useState('Apple Music')
  const [collection, setCollection] = useState<MediaItem | null>(null), [collectionSongs, setCollectionSongs] = useState<MediaItem[]>([])
  const [artistDetail, setArtistDetail] = useState<ArtistProfile | null>(null), [artistLoadingMore, setArtistLoadingMore] = useState('')
  const detail = useDetailArtwork()
  const activeDetail = page === 'collection' && collection?.kind === 'artist' ? artistDetail?.artist || collection : page === 'collection' ? collection : null
  const activeKind = activeDetail?.kind
  const kind = activeKind === 'album' || activeKind === 'artist' || activeKind === 'playlist' ? activeKind : undefined
  const detailKind = kind && detail.enabled[kind] ? kind : undefined
  const sidebarTone = kind && !detailKind && (kind === 'artist' || theme === 'light') ? 'light' : undefined
  const [queue, setQueue] = useState<MediaItem[]>([]), [queueOpen, setQueueOpen] = useState(false)
  const [shuffle, setShuffle] = useState(false), [repeat, setRepeat] = useState(0), [radioMode, setRadioMode] = useState(false)
  const [playlistSong,setPlaylistSong] = useState<MediaItem|null>(null)
  const [recent, setRecent] = useState<MediaItem[]>(() => readSaved('client.recent', []))
  const [settings, setSettings] = useState(false), [menu, setMenu] = useState(false)
  const showSettings = () => setSettings(true)
  const [versions, setVersions] = useState(false)
  const [airplayOpen,setAirplayOpen] = useState(false)
  const [notice, setNotice] = useState(''), [contentError, setContentError] = useState(''), [region, setRegion] = useState('')
  const settingsSurface = useSurfaceMotion<HTMLElement>(settings, motion), settingsBackdrop = useSurfaceMotion<HTMLDivElement>(settings, motion, 'fade')
  const queueSurface = useSurfaceMotion<HTMLElement>(queueOpen, motion), toastSurface = useSurfaceMotion<HTMLDivElement>(!!notice, motion)
  const lastNotice = useRef(''); if (notice) lastNotice.current = notice
  const input = useRef<HTMLInputElement>(null), lyricInput = useRef<HTMLInputElement>(null), coverInput = useRef<HTMLInputElement>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const searchRevision = useRef(0), contentRevision = useRef(0), collectionRevision = useRef(0), accountRevision = useRef(0)
  const pendingRelation = useRef<{ media: MediaItem; kind: 'artist' | 'album' } | null>(null)
  const playIntent=useRef(0),confirmedQueue=useRef<MediaItem[]>([])
  const seekIntent=useRef(0)
  const currentPage = useRef(page); currentPage.current = page
  const say = useCallback((message: string) => { if (!message) return; setNotice(message); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setNotice(''), 5000) }, [])
  const client = useAppleClient(say, highFrameRate ? 120 : 60)
  const { cover: detailCover, tone: detailTone } = useDetailCover(kind ? activeDetail || undefined : undefined, client.state.cacheScope || '', region)
  const karaoke = useKaraoke(say, client.clock, highFrameRate ? 120 : 60)
  const currentConnection = useRef(client.state.cacheScope || ''); currentConnection.current = client.state.cacheScope || ''
  const libraryCache = useLibraryCache(client.state.cacheScope || '', client.state.authorized, say, startupReady)
  const { songs: librarySongs, playlists } = libraryCache
  const cloud = useCloudLibrary(client.state.cacheScope || '',client.state.authorized,playlists,say,libraryCache.mergePlaylists,startupReady && libraryCache.ready)
  const loadLibrary = useStableCallback(async () => { await libraryCache.refresh(); await cloud.refreshFavorites().catch(error => say(error.message)) })
  const favorites=cloud.favorites, favorite=cloud.favorite
  const libraryConnected = client.state.authorized || libraryCache.hasCache
  const libraryFirstLoading = libraryCache.busy && !libraryCache.hasCache, libraryPage = ['library','playlists','artists','albums','recent'].includes(page)
  const pagePhase = usePageEntrance(route, motion, contentBusy || searching || (libraryFirstLoading && libraryPage))
  const scene = useLyricsScene(motion)
  const item = client.item || idleItem
  const airplay = useAirplay(item, say)
  const authorized = client.state.authorized
  const feedIdentity = `${client.state.cacheScope || ''}:${region}`
  const homePrepared = !!region && feedReady === feedIdentity
  const startup = useStartup(client.initialized && homePrepared && libraryCache.hydrated && cloud.hydrated, homePrepared ? '' : client.statusError || (client.state.restoring ? client.state.error || '' : '') || contentError, motion)
  const update = useSoftwareUpdate(version, startup.phase === 'ready', say)
  useEffect(() => { if (startup.phase === 'ready') setStartupReady(true) }, [startup.phase])
  useEffect(() => {
    const scope = client.state.cacheScope
    if (!scope) return
    let live = true
    void readClientCache<{ region: string; feed: HomeFeed }>(scope, 'home').then(saved => {
      if (!live || !saved || !/^[a-z]{2}$/.test(saved.data.region) || !saved.data.feed.updatedAt || (client.state.storefront && saved.data.region !== client.state.storefront)) return
      if (Date.now() - saved.at > 24 * 3600000 || liveFeedScope.current === scope) return
      setRegion(saved.data.region); setCatalogue(saved.data.feed); setFeedReady(`${scope}:${saved.data.region}`)
    })
    return () => { live = false }
  }, [client.state.cacheScope])
  const songItem=item.kind==='song'&&!!item.id
  useEffect(()=>{
    if(!scene.open||!authorized||!songItem||karaoke.sessionActive)return
    const timer=setTimeout(karaoke.prepare,60)
    return()=>{clearTimeout(timer);karaoke.unprepare()}
  },[scene.open,authorized,songItem,karaoke.sessionActive,karaoke.prepare,karaoke.unprepare])
  // Closing lyrics hides its controls; the application keeps the audio session.
  const officialVideo = useOfficialMotion(item, region)
  const assets = useSongAssets(songItem ? { id: 'Apple Music · MiviPlayer', catalogId: item.catalogId, title: item.title, artist: item.artist, album: item.album, duration: client.state.duration || item.duration, artwork: item.artwork, artworkWidth: 1200 } : undefined, songItem, `${authorized ? 'connected' : 'disconnected'}:${client.state.generation || 0}`, prefs.lyricSource || 'auto', prefs.lyricPriority, prefs.wordLyrics !== false)
  useEffect(() => setVersions(false), [item.key, scene.open])
  const track: Track = { id: item.key, title: item.title, artist: item.artist, album: item.album, source: 'apple', duration: client.state.duration || item.duration, src: '', artwork: assets.coverCredit === '本地导入封面' ? assets.image || item.artwork : item.artwork || assets.image || idleItem.artwork, video: officialVideo || assets.remoteVideo || assets.video, colors: ['#445368', '#9c7983', '#bb9790', '#504d66'], lyrics: assets.lyrics, lyricText: assets.lyricText, lyricsProvider: assets.lyricsCredit?.startsWith('Apple Music') ? 'apple' : 'local', songCredits: assets.songCredits, genre: [item.genre, assets.lyricGenre].filter(Boolean).join(' / ') }
  const settingsTone = useArtworkTone(item.id ? track.artwork : undefined, item.artworkColor)
  const playing = client.playing
  const barArtwork = useArtworkRatio(track.artwork, track.video)
  const duration = client.state.duration || item.duration
  const isFavorite = favorites.some(row => row.key === item.key)
  const seek = useCallback(async(time:number)=>{const revision=++seekIntent.current;const pendingSeek=client.seek(time);karaoke.markSeek(time);const ok=await pendingSeek;if(ok===false&&revision===seekIntent.current)karaoke.cancelSeek();return ok},[karaoke.markSeek,karaoke.cancelSeek,client.seek])
  const player = { playing, loading: client.loading, buffering: client.buffering || karaoke.busy, position: karaoke.sessionActive ? karaoke.clock.getSnapshot() : client.position, clock: karaoke.sessionActive ? karaoke.clock : client.clock, readPosition: karaoke.sessionActive ? undefined : client.readPosition, duration, setPlaying: client.setPlaying, seek }
  useEffect(() => {
    let live = true
    void window.desktop?.windowState?.().then(value => { if (live) setNativeWindow(value) }).catch(() => {})
    const unsubscribe = window.desktop?.onWindowState?.(setNativeWindow)
    const changed = () => setBrowserFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', changed)
    return () => { live = false; unsubscribe?.(); document.removeEventListener('fullscreenchange', changed) }
  }, [])

  useEffect(() => { document.documentElement.dataset.clientTheme = theme; save('client.theme', theme) }, [theme])
  useEffect(() => { save('client.highFrameRate', highFrameRate) }, [highFrameRate])
  useEffect(() => { save('preferences', prefs) }, [prefs])

  useEffect(() => { save('client.recent', recent) }, [recent])
  useEffect(() => { if (!scene.open) setMenu(false) }, [scene.open])
  useEffect(() => () => clearTimeout(toastTimer.current), [])
  useEffect(() => { if (authorized) void client.command('volume', prefs.volume) }, [authorized])
  const openedBefore = useRef(false)
  useEffect(() => {
    if (scene.open) openedBefore.current = true
    if (scene.phase === 'closed' && openedBefore.current) {
      void window.desktop?.windowState?.().then(state => { if (state.fullscreen) void window.desktop?.control('windowed') }).catch(() => {})
    }
  }, [scene.open, scene.phase])
  const navigate = (next: Page) => { collectionRevision.current++; setContentBusy(false); setPage(next); setQueueOpen(false); setContentError('') }
  useEffect(() => {
    accountRevision.current++
    if (!client.initialized || client.state.restoring) return
    if (!authorized) { if (!client.state.cacheScope) { collectionRevision.current++; setCollection(null); setCollectionSongs([]); setArtistDetail(null) }; setRegion(client.state.storefront || 'us'); return }
    if (/^[a-z]{2}$/.test(client.state.storefront)) { setRegion(client.state.storefront); return }
    const revision = accountRevision.current
    void storefront(client.state.storefront).then(value => { if (revision === accountRevision.current) setRegion(value) }).catch(error => { if (revision === accountRevision.current) setContentError(error.message) })
  }, [authorized, client.initialized, client.state.restoring, client.state.storefront, client.state.cacheScope, feedRevision, say])
  useEffect(() => {
    if (!region || !client.initialized || client.state.restoring || !['home', 'browse'].includes(page)) return
    const last = lastFeedRequest.current
    if (last.identity === feedIdentity && last.revision === feedRevision && Date.now() - last.at < 60_000) return
    lastFeedRequest.current = { identity: feedIdentity, revision: feedRevision, at: Date.now() }
    const revision = ++contentRevision.current
    setContentBusy(true); setContentError('')
    const scope = client.state.cacheScope || ''
    let inFlight = true
    void homeFeed(region, authorized).then(value => {
      if (revision !== contentRevision.current) return
      liveFeedScope.current = scope
      setCatalogue(previous => value.recommendationError && feedReady === feedIdentity && previous.personalized
        ? { ...previous, recommendationError: true, updatedAt: value.updatedAt }
        : value)
      setFeedReady(feedIdentity)
      if (scope && !value.recommendationError) void writeClientCache(scope, 'home', { region, feed: value })
    }).catch(error => {
      if (revision === contentRevision.current) setContentError(error.message)
    }).finally(() => {
      inFlight = false
      if (revision === contentRevision.current) setContentBusy(false)
    })
    return () => {
      if (inFlight) lastFeedRequest.current.at = 0
      contentRevision.current++
    }
  }, [region, page, authorized, feedRevision, client.initialized, client.state.restoring, feedIdentity])
  useEffect(() => {
    if (!['home', 'browse'].includes(page)) return
    const refresh = (force = false) => {
      if (document.hidden || (!force && Date.now() - lastFeedRequest.current.at < 60_000)) return
      setFeedRevision(value => value + 1)
    }
    const focus = () => refresh()
    const next = catalogue.nextUpdateAt
    const delay = next && next > Date.now() ? Math.max(1000, Math.min(300_000, next - Date.now() + 1500)) : 300_000
    const timer = setTimeout(() => refresh(true), delay)
    window.addEventListener('focus', focus)
    document.addEventListener('visibilitychange', focus)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', focus)
      document.removeEventListener('visibilitychange', focus)
    }
  }, [page, catalogue.nextUpdateAt, catalogue.updatedAt, feedRevision])
  useEffect(() => {
    if (!region || page !== 'radio') return
    const revision = ++contentRevision.current
    setContentBusy(true); setContentError('')
    void stations(region, radioQuery).then(value => { if (revision === contentRevision.current) setRadio(value) }).catch(error => { if (revision === contentRevision.current) setContentError(error.message) }).finally(() => { if (revision === contentRevision.current) setContentBusy(false) })
    return () => { contentRevision.current++ }
  }, [region, page, radioQuery])
  const search = async (event?: FormEvent) => {
    event?.preventDefault()
    const term = query.trim()
    if (!term) return
    if (!region) return
    const revision = ++searchRevision.current, account = accountRevision.current
    setSearched(term); setFilter('all'); setPage('search',term); setSearching(true); setContentError('')
    try { const response = await searchCatalog(region, term); if (revision === searchRevision.current && account === accountRevision.current) setResult(response) }
    catch (error) { if (revision === searchRevision.current) { setResult(emptySearch); setContentError((error as Error).message) } }
    finally { if (revision === searchRevision.current) setSearching(false) }
  }
  const play = async (media: MediaItem, context: MediaItem[] = []) => {
    if (client.state.restoring) { say('正在恢复 Apple Music 播放服务，请稍后再试。'); return }
    if (!authorized) { say('先连接 Apple Music，再开始播放。'); void client.connect(); return }
    if (media.kind === 'artist') { void openCollection(media); return }
    const revision=++playIntent.current
    const targetQueue=media.kind==='song'?(context.filter(row=>row.kind==='song').length?context.filter(row=>row.kind==='song'):[media]):collection?.key===media.key?collectionSongs:[]
    setQueue(targetQueue)
    ++seekIntent.current
    karaoke.markTrackChange()
    const success = await client.play(media, context)
    if(revision!==playIntent.current)return
    if(!success){karaoke.cancelSeek();setQueue(confirmedQueue.current);return}
    if (success) {
      setRadioMode(media.kind === 'station');setQueue(targetQueue);confirmedQueue.current=targetQueue
      setRecent(previous => [media, ...previous.filter(row => row.key !== media.key)].slice(0, 24))
    }
  }
  const step = useCallback((direction: number, automatic = false) => {
    if (!queue.length || radioMode) { void client.command(direction > 0 ? 'next' : 'previous'); return }
    const index = Math.max(0, queue.findIndex(row => row.id === item.id))
    if (automatic && repeat === 0 && index === queue.length - 1) return
    const next = automatic && repeat === 2 ? queue[index] : shuffle && direction > 0 ? queue[Math.floor(Math.random() * queue.length)] : queue[(index + direction + queue.length) % queue.length]
    const revision=++playIntent.current
    ++seekIntent.current
    karaoke.markTrackChange()
    void client.play(next, queue).then(success => {
      if (revision !== playIntent.current) return
      if (success) confirmedQueue.current = queue
      else { karaoke.cancelSeek(); setQueue(confirmedQueue.current) }
    })
  }, [queue, radioMode, client.command, client.play, item.id, repeat, shuffle, karaoke.markTrackChange, karaoke.cancelSeek])
  const ended = useRef('')
  useEffect(() => { if (client.state.ended && item.id && ended.current !== item.id) { ended.current = item.id; step(1, true) } else if (playing) ended.current = '' }, [client.state.ended, item.id, playing, step])
  const openCollection = async (media: MediaItem, animate = true) => {
    if (animate) pendingRelation.current = null
    if (media.kind === 'artist' && media.libraryId && !media.catalogId) { media = { ...media, libraryGroup: 'artist' } }
    const revision = ++collectionRevision.current
    const account = currentConnection.current
    const scope = client.state.cacheScope || ''
    const cached = media.libraryGroup ? librarySongs.filter(song => media.libraryGroup === 'artist' ? song.artist === media.title : song.album === media.title && song.artist === media.artist) : peekCollection(scope,media,region)
    const apply = (data:CollectionData) => {
      if (revision !== collectionRevision.current || account !== currentConnection.current) return
      if (Array.isArray(data)) setCollectionSongs(data)
      else { setArtistDetail(data); setCollectionSongs(data.sections.find(section => section.id === 'top-songs')?.items || []) }
    }
    setCollection(media);setArtistDetail(null);setArtistLoadingMore('');setCollectionSongs([]);if(cached)apply(cached);if(animate)setPage('collection',media.key);setContentBusy(!cached);setContentError('')
    try {
      const data = media.libraryGroup ? cached! : await loadCollection(scope,media,region,apply)
      if (revision === collectionRevision.current && account === currentConnection.current) {apply(data);if(Array.isArray(data)&&media.favoritesPlaylist)cloud.recordFavoriteSongs(data,media)}
    }
    catch (error) { if (revision === collectionRevision.current) setContentError((error as Error).message) }
    finally { if (revision === collectionRevision.current) setContentBusy(false) }
  }
  const loadArtistMore = async (section: ArtistSection) => {
    if (!collection || !artistDetail || artistLoadingMore) return
    const revision = collectionRevision.current, account = currentConnection.current, detail = artistDetail
    setArtistLoadingMore(section.id)
    try {
      const next = await artistViewNext(collection, region, section)
      if (revision !== collectionRevision.current || account !== currentConnection.current) return
      const data = { ...detail, sections: detail.sections.map(row => row.id === next.id ? next : row) }
      setArtistDetail(data)
      if (next.id === 'top-songs') setCollectionSongs(next.items)
      if (client.state.cacheScope) void writeClientCache(client.state.cacheScope, `artist:${region}:${collection.key}`, data)
    } catch (error) { if (revision === collectionRevision.current) say((error as Error).message) }
    finally { if (revision === collectionRevision.current) setArtistLoadingMore('') }
  }
  const addLibrary = async (media: MediaItem) => {
    if (!media.catalogId || media.kind !== 'song') return
    try { await appleClient('save', { id: media.catalogId }); say('已加入 Apple Music 资料库') }
    catch (error) { say((error as Error).message) }
  }
  const openSearch = useCallback(() => {
    sidebar.show()
    requestAnimationFrame(() => input.current?.focus())
  }, [sidebar.show])
  const importLyrics = async (file?: File) => {
    if (!file) return
    if (!item.id) { say('播放歌曲后，再导入对应的歌词。'); return }
    try { const text = await file.text(), parsed = parseLyrics(text, duration || 3600); if (!parsed.length) throw new Error('文件中没有有效的歌词时间轴。'); await assets.attachLyrics(parsed, text); say(`已导入 ${parsed.length} 行歌词`) }
    catch (error) { say((error as Error).message) }
    finally { if (lyricInput.current) lyricInput.current.value = '' }
  }
  const importCover = async (file?: File) => { if (file && item.id) { try { await assets.attachCover(file); say('封面已保存') } catch { say('封面导入失败，请重试。') } } }
  useEffect(() => {
    if (startup.locked || !item.id) return
    const onSpace = (event: KeyboardEvent) => handlePlaybackSpace(event, () => client.setPlaying(value => !value))
    window.addEventListener('keydown', onSpace, true)
    return () => window.removeEventListener('keydown', onSpace, true)
  }, [startup.locked, item.id, client.setPlaying])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || startup.locked) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); openSearch(); return }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') { event.preventDefault(); lyricInput.current?.click(); return }
      if (event.key === 'Escape') { if (playlistSong) setPlaylistSong(null); else if (versions) setVersions(false); else if (menu) setMenu(false); else if (settings) setSettings(false); else if (queueOpen) setQueueOpen(false); else if (scene.open) scene.close(); return }
      if ((event.target as HTMLElement).closest('input,textarea,select,button')) return
      if (event.key.toLowerCase() === 'f' && !scene.open) { event.preventDefault(); scene.show() }
      if (event.key === 'ArrowRight' && !scene.open) step(1)
      if (event.key === 'ArrowLeft' && !scene.open) step(-1)
    }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [scene.open, scene.show, scene.close, versions, menu, settings, queueOpen, playlistSong, step, startup.locked, openSearch])

  const cards = (items: MediaItem[], limit = items.length) => <MediaGrid items={items} limit={limit} favorites={favoriteKeys} currentId={item.id} loading={client.loading} actions={mediaActions} />
  const rows = (items: MediaItem[], limit = items.length) => <MediaRows items={items} limit={limit} favorites={favoriteKeys} currentId={item.id} playing={playing} actions={mediaActions} collection={page === 'collection'} />
  const section = (title: string, subtitle: string, content: React.ReactNode, action?: () => void) => <section className="music-section"><div className="section-heading"><div><span>{subtitle}</span><h2>{title}</h2></div>{action && <button onClick={action}>查看全部<ArrowRight size={16} /></button>}</div>{content}</section>
  const connectCard = <div className="connect-banner"><div className="connect-symbol"><img src="./apple-music.png" alt="" /></div><div><h2>连接你的 Apple Music</h2><p>你的歌曲、专辑和电台，在这里继续。</p></div><button className="client-primary" onClick={() => void client.connect()} disabled={client.connecting}>{client.connecting ? <LoaderCircle size={16} className="spin" /> : <Plus size={16} />}连接账户</button></div>
  const empty = (text: string, detail: string) => <div className="client-empty"><Disc3 size={30} strokeWidth={1.2} /><h3>{text}</h3><p>{detail}</p></div>

  const groupedLibrary = useMemo(() => {
    const artists = new Map<string, MediaItem>(), albums = new Map<string, MediaItem>()
    for (const song of librarySongs) {
      if (song.artist && !artists.has(song.artist)) artists.set(song.artist, { ...song, title: song.artist, key: 'group:artist:' + song.artist, kind: 'artist', libraryGroup: 'artist' })
      const key = song.artist + ':' + song.album
      if (song.album && !albums.has(key)) albums.set(key, { ...song, title: song.album, key: 'group:album:' + key, kind: 'album', libraryGroup: 'album' })
    }
    return { artist: [...artists.values()], album: [...albums.values()] }
  }, [librarySongs])
  const libraryGroups = (kind: 'artist' | 'album') => kind === 'artist' && libraryCache.artists.length ? libraryCache.artists : groupedLibrary[kind]
  const changeVolume = (value: number) => { setPrefs(previous => ({ ...previous, volume: value })); if (authorized) void client.command('volume', value) }
  const copyLink = async (media: MediaItem) => {
    if (media.libraryGroup || (media.libraryId && !media.catalogId)) { say('这个资料库项目暂无公开链接。'); return }
    const kind = { song: 'song', album: 'album', artist: 'artist', playlist: 'playlist', station: 'station' }[media.kind]
    try { await navigator.clipboard.writeText(`https://music.apple.com/${region}/${kind}/${media.catalogId || media.id}`); say('已复制 Apple Music 链接') } catch { say('未能复制链接，请重试。') }
  }
  const relatedRevision = useRef(0)
  const openRelated = async (media: MediaItem, kind: 'artist' | 'album') => {
    const ticket = ++relatedRevision.current, account = currentConnection.current, navigation = ++collectionRevision.current, search = searchRevision.current
    pendingRelation.current = {media,kind}
    const id = (kind === 'artist' ? media.artistId : media.albumId) || ''
    setCollection({...media,kind,id,key:`related:${kind}:${media.key}`,catalogId:id || undefined,libraryId:undefined,libraryGroup:undefined,title:kind === 'artist' ? media.artist : media.album,artwork:kind === 'artist' ? './artwork/placeholder.svg' : media.artwork,video:undefined,duration:0})
    setArtistDetail(null); setCollectionSongs([]); setContentBusy(true); setContentError(''); setPage('collection',`related:${kind}:${media.key}`)
    try { const target = await relatedMedia(media, region, kind); if (ticket === relatedRevision.current && account === currentConnection.current && navigation === collectionRevision.current && search === searchRevision.current) { pendingRelation.current = null; void openCollection(target,false) } }
    catch (error) { if (ticket === relatedRevision.current && navigation === collectionRevision.current) { setContentBusy(false); setContentError((error as Error).message) } }
  }
  const retryCollection = () => { const pending = pendingRelation.current; if (pending) void openRelated(pending.media,pending.kind); else if (collection) void openCollection(collection) }
  const favoriteListKey = cloud.favoritesPlaylist?.key
  useEffect(() => { if (collection?.favoritesPlaylist || (favoriteListKey && collection?.key === favoriteListKey)) { setCollectionSongs(favorites.filter(row => row.kind === 'song')); if (collection && client.state.cacheScope) void writeClientCache(client.state.cacheScope, 'tracks:'+region+':'+collection.key, favorites.filter(row => row.kind === 'song')) } },[favorites,favoriteListKey])
  const addToPlaylist = (song:MediaItem) => { if (!authorized) { say('先连接 Apple Music，再加入歌单。'); return }; setPlaylistSong(song) }
  const addedToPlaylist = (playlist:MediaItem,song:MediaItem) => { if (collection?.key === playlist.key) setCollectionSongs(previous => [...previous,song]) }
  const stablePlaylist = useStableCallback(addToPlaylist)
  const prefetchCollection = useStableCallback((media:MediaItem,active=true) => { if (authorized && currentConnection.current) (active?hintCollection:cancelCollectionHint)(currentConnection.current,media,region) })
  const stableArtist = useStableCallback((media: MediaItem) => openRelated(media, 'artist')), stableAlbum = useStableCallback((media: MediaItem) => openRelated(media, 'album'))
  const stablePlay = useStableCallback(play), stableOpen = useStableCallback(openCollection), stableFavorite = useStableCallback(favorite), stableSave = useStableCallback(addLibrary), stableCopy = useStableCallback(copyLink)
  const mediaActions = useMemo(() => ({ play: stablePlay, open: stableOpen, prefetch: prefetchCollection, artist: stableArtist, album: stableAlbum, playlist: stablePlaylist, favorite: stableFavorite, save: stableSave, copy: stableCopy }), [stablePlay, stableOpen, prefetchCollection, stableArtist, stableAlbum, stablePlaylist, stableFavorite, stableSave, stableCopy])
  const favoriteKeys = useMemo(() => new Set(favorites.map(value => value.key)), [favorites])
  const history = usePageHistory(page, route.content, route.change,
    () => ({ query: page === 'search' ? searched : query, searched, result, filter, radioQuery, radio, collection, collectionSongs, artistDetail, contentBusy, contentError, homeExpanded }),
    value => {
      contentRevision.current++; searchRevision.current++; collectionRevision.current++; relatedRevision.current++; pendingRelation.current = null
      setQuery(value.query); setSearched(value.searched); setResult(value.result); setFilter(value.filter); setRadioQuery(value.radioQuery); setRadio(value.radio)
      setCollection(value.collection); setCollectionSongs(value.collectionSongs); setArtistDetail(value.artistDetail); setArtistLoadingMore(''); setContentBusy(false); setSearching(false); setContentError(value.contentError); setHomeExpanded(value.homeExpanded); setQueueOpen(false)
      if (value.contentBusy && value.collection) void openCollection(value.collection, false)
    })
  const historyScope = useRef(client.state.cacheScope)
  useEffect(() => { if (historyScope.current && historyScope.current !== client.state.cacheScope) history.clear(); historyScope.current = client.state.cacheScope }, [client.state.cacheScope, history.clear])
  const enqueueCollection = () => { setQueue(previous => [...new Map([...previous, ...collectionSongs].map(media => [media.key, media])).values()]); say(`已将 ${collectionSongs.length} 首歌曲加入播放队列`) }
  const shuffleCollection = () => {
    const shuffled = [...collectionSongs]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    setShuffle(true)
    if (shuffled[0]) void play(shuffled[0], shuffled)
  }
  const loadingCards = (count: number) => <div className="music-grid skeleton-grid" aria-label="正在加载封面">{Array.from({ length: count }, (_, index) => <div key={index} className="skeleton-card"><img src="./artwork/placeholder.svg" alt="" /><span /><small /></div>)}</div>
  return <SurfaceMotionContext.Provider value={motion}><CoverMotionContext.Provider value={motion && !startup.locked && !scene.open && scene.phase === 'closed' && pagePhase === 'idle'}><CoverCacheContext.Provider value={client.state.cacheScope || ''}><CoverRegionContext.Provider value={region}><div className={`music-client ${scene.open ? 'lyrics-open' : ''} ${collapsed ? 'sidebar-collapsed' : ''}`} data-sidebar-floating={sidebar.floating} data-record={kind} data-sidebar-tone={sidebarTone} style={{ ...detailTone, '--settings-artwork-tone': settingsTone } as CSSProperties} data-theme={theme} data-lyrics-phase={scene.phase} data-motion={motion} data-startup={startup.phase} data-target-fps={highFrameRate ? 120 : 60} data-edge-to-edge={nativeWindow.fullscreen || nativeWindow.maximized || browserFullscreen}>
    <input ref={lyricInput} type="file" accept=".lrc,.ttml,.xml" hidden onChange={event => void importLyrics(event.target.files?.[0])} /><input ref={coverInput} type="file" accept="image/*,video/mp4,video/webm" hidden onChange={event => void importCover(event.target.files?.[0])} />
    <div ref={startup.shell} className="client-shell" aria-hidden={scene.open || startup.locked} inert={scene.open || startup.locked}>
      <aside className="music-sidebar" {...sidebar.sidebarProps}><div className="sidebar-toolbar"><button className="reference-brand" inert={collapsed} onClick={() => showSettings()}><img src="./icon.svg" width="23" height="23" alt="" />MiviPlayer</button><button aria-label="收起或展开侧栏" aria-controls="client-sidebar" aria-expanded={!collapsed} onClick={sidebar.toggle}><PanelLeft size={20} /></button></div>
        {collapsed && <button className="rail-search" aria-label="打开搜索" onClick={openSearch}><Search size={19}/></button>}
        <SearchBox query={query} setQuery={setQuery} region={region} inputRef={input} onArtist={media => void openRelated(media, 'artist')} submit={event => void search(event)} choose={(media,items) => { if (media.kind === 'song' || media.kind === 'station') void play(media,items); else void openCollection(media) }}/>
        <div className="sidebar-navigation"><nav aria-label="音乐导航">{([{ id: 'home', icon: Home }, { id: 'browse', icon: Grid2X2 }, { id: 'radio', icon: Radio }] as const).map(({ id, icon: Icon }) => <button key={id} className={page === id ? 'nav-selected' : ''} aria-current={page === id ? 'page' : undefined} aria-label={labels[id]} onClick={() => navigate(id)}><Icon size={21} /><span>{labels[id]}</span></button>)}</nav>
        <span className="sidebar-caption">资料库</span><nav aria-label="资料库导航">{([{ id: 'recent', icon: Clock3 }, { id: 'artists', icon: Mic }, { id: 'albums', icon: Disc3 }, { id: 'library', icon: Music2 }] as const).map(({ id, icon: Icon }) => <button key={id} className={page === id ? 'nav-selected' : ''} aria-current={page === id ? 'page' : undefined} aria-label={labels[id]} onClick={() => navigate(id)}><Icon size={21} /><span>{labels[id]}</span></button>)}</nav>
        <span className="sidebar-caption">播放列表</span><nav aria-label="播放列表导航"><button className={page === 'playlists' ? 'nav-selected' : ''} aria-current={page === 'playlists' ? 'page' : undefined} aria-label="所有播放列表" onClick={() => navigate('playlists')}><Grid2X2 size={21} /><span>所有播放列表</span></button></nav>
        <div className="sidebar-playlist-area" inert={collapsed}><SidebarPlaylists items={playlists} selected={page === 'collection' ? collection?.key || '' : ''} onOpen={mediaActions.open} onHint={prefetchCollection} /></div>
        </div><div className="sidebar-bottom"><button className="companion-link" aria-label="外部播放器模式" onClick={() => { changeApplicationMode('/?mode=companion', motion) }}><Headphones size={16} /><span>外部播放器模式</span><ArrowRight size={14} /></button><button className="client-account" aria-label={collapsed ? "音乐账户" : undefined} onClick={() => showSettings()}><span className={`account-avatar ${authorized ? 'connected' : ''}`}>{cloud.profile?.artwork ? <img src={cloud.profile.artwork} alt="Apple Music 账号头像"/> : <Music2 size={18}/>}</span><span><strong>{authorized ? cloud.profile?.name || 'Apple Music' : '连接音乐账户'}</strong><small>{authorized ? `${region.toUpperCase() || '已连接'} · 账户与设置` : '让你的音乐来到这里'}</small></span><Settings2 size={15} /></button></div>
      </aside>
      <div className="client-main" data-immersive={detailKind} data-artist-page={kind === 'artist'}><header className="client-topbar"><div className="page-breadcrumb"><button aria-label="返回上一页" disabled={!history.canGoBack} onClick={history.back}><ArrowLeft size={20} /></button><span className="toolbar-location">{page === 'collection' ? collection?.title || labels[page] : labels[page]}</span></div><div className="client-window-buttons"><button aria-label={theme === 'dark' ? '切换浅色外观' : '切换深色外观'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button><button aria-label="账户与设置" onClick={() => showSettings()}><MoreHorizontal size={21} /></button><button aria-label="最小化窗口" onClick={() => void window.desktop?.control('minimize')}><Minus size={20} /></button><button aria-label="最大化窗口" onClick={() => void window.desktop?.control('maximize')}><Maximize2 size={16} /></button><button aria-label="关闭播放器" onClick={() => void window.desktop?.control('close')}><X size={20} /></button></div></header>
        <main className="client-scroll" data-page={page} data-phase={pagePhase} tabIndex={0} aria-label={labels[page]}><div className="client-page" ref={route.content}>
          {page === 'home' && <HomeView feed={catalogue} busy={contentBusy} authorized={authorized} connecting={client.connecting} motion={motion} onRefresh={() => setFeedRevision(value => value + 1)} onConnect={() => void client.connect()} onOpen={media => void openCollection(media)} onPlay={(media, context) => void play(media, context)} cards={cards} rows={rows} recent={recent} onHint={prefetchCollection} expanded={homeExpanded} setExpanded={setHomeExpanded} active={!startup.locked} />}
          {page === 'browse' && <><h1 className="reference-page-title">新发现</h1>{catalogue.playlists.length > 0 && section('精选歌单', '', cards(catalogue.playlists, 10))}{catalogue.albums.length > 0 && section('热门专辑', '', cards(catalogue.albums, 10))}{catalogue.songs.length > 0 && section('热门歌曲', '', rows(catalogue.songs))}</>}
          {page === 'radio' && <><div className="page-intro radio-intro"><h1>广播</h1><div className="radio-topics">{['Apple Music', 'Pop', 'Chill', 'Jazz', 'Electronic', 'Classical'].map((topic, index) => <button key={topic} className={radioQuery === topic ? 'selected' : ''} onClick={() => setRadioQuery(topic)}>{['Apple Music 广播电台', '流行乐电台', '轻松聆听', '爵士乐电台', '电子音乐电台', '古典乐电台'][index]}</button>)}</div></div>{radio.length ? cards(radio) : contentBusy ? loadingCards(10) : !contentError && empty('还没有找到可用电台', '试试其他分类，或在侧栏搜索电台名称。')}</>}
          {page === 'search' && <SearchView query={searched} result={result} filter={filter} setFilter={setFilter} searching={searching} error={!!contentError} onOpen={media => void openCollection(media)} onPlay={(media, context) => void play(media, context)} cards={cards} rows={rows} onArtist={stableArtist} />}
          {(page === 'library' || page === 'playlists' || page === 'favorites') && <><div className="page-intro library-intro"><div><h1>{page === 'favorites' ? cloud.favoritesPlaylist?.title || 'Favourite Songs' : labels[page]}</h1>{libraryConnected && <p>{page === 'playlists' ? `${playlists.length} 个播放列表` : `${page === 'favorites' ? favorites.filter(row => row.kind === 'song').length : librarySongs.length} 首歌曲`}</p>}</div>{authorized && <button className="client-secondary" onClick={() => void loadLibrary()} disabled={libraryCache.busy}><RefreshCw size={15} className={libraryCache.busy ? 'spin' : ''}/>同步资料库</button>}</div>{!libraryConnected ? connectCard : page === 'playlists' ? playlists.length ? cards(playlists) : libraryFirstLoading ? loadingCards(5) : empty('这里还没有播放列表','在 Apple Music 中收藏歌单后，点击同步资料库。') : page === 'favorites' ? rows(favorites.filter(row=>row.kind==='song')) : librarySongs.length ? rows(librarySongs) : libraryFirstLoading ? loadingCards(5) : empty('资料库还很安静','首次连接会缓存收藏；之后由你手动同步更新。')}</>}
          {(page === 'artists' || page === 'albums' || page === 'recent') && <><div className="page-intro library-intro"><h1>{labels[page]}</h1>{authorized && <button className="client-secondary" onClick={() => void loadLibrary()} disabled={libraryCache.busy}><RefreshCw size={15} />同步资料库</button>}</div>{!libraryConnected && page !== 'albums' ? connectCard : page === 'recent' ? librarySongs.length ? rows(librarySongs) : libraryFirstLoading ? loadingCards(5) : empty('还没有最近添加的歌曲', '同步 Apple Music 资料库后显示。') : page === 'artists' ? libraryGroups('artist').length ? cards(libraryGroups('artist')) : libraryFirstLoading ? loadingCards(5) : empty('资料库中还没有艺人', '将歌曲加入 Apple Music 资料库后同步。') : librarySongs.length ? cards(libraryGroups('album')) : libraryFirstLoading ? loadingCards(5) : empty('资料库中还没有专辑', '首次读取完成后会显示在这里，也可点击同步资料库。')}</>}
          {page === 'collection' && collection?.kind === 'artist' && <ArtistPage item={collection} immersive={!!detailKind} backdrop={detailCover} onShuffle={shuffleCollection} profile={artistDetail} songs={collectionSongs} liked={favorites.some(row => row.key === collection.key)} loading={contentBusy} loadingMore={artistLoadingMore} onMore={section => void loadArtistMore(section)} onPlay={() => collectionSongs[0] && void play(collectionSongs[0], collectionSongs)} onFavorite={() => favorite(collection)} onOpen={media => void openCollection(media)} onCopy={() => void copyLink(collection)} cards={cards} rows={rows} />}
          {page === 'collection' && collection && collection.kind !== 'artist' && <div className="collection-page"><CollectionHeader item={collection} immersive={!!detailKind} backdrop={detailCover} count={contentBusy ? undefined : collectionSongs.length} liked={favorites.some(row => row.key === collection.key)} canPlay={collectionSongs.length > 0}
            onPlay={() => (collection.kind === 'artist' || collection.libraryGroup) && collectionSongs.length ? void play(collectionSongs[0], collectionSongs) : void play(collection)}
            onShuffle={shuffleCollection}
            onFavorite={() => favorite(collection)} onCopy={() => void copyLink(collection)} onQueue={enqueueCollection} onArtist={() => void openRelated(collection, 'artist')} />
            {collectionSongs.length > 0 && <><div className="song-table-heading" aria-hidden="true"><span>歌曲</span><span>艺人</span><span>专辑</span><span>时长</span><span /></div>{rows(collectionSongs)}</>}
          </div>}
          {(contentBusy || searching || (libraryFirstLoading && libraryPage)) && <div className="client-loading" role="status"><LoaderCircle size={19} className="spin" /><span>{searching ? '正在搜索 Apple Music…' : libraryFirstLoading && libraryPage ? '正在首次缓存资料库…' : '正在载入音乐…'}</span></div>}{contentError && <div className="client-error" role="alert"><p>{contentError}</p><button onClick={() => page === 'search' ? void search() : page === 'collection' && collection ? retryCollection() : ['home', 'browse'].includes(page) ? setFeedRevision(value => value + 1) : navigate('home')}>重试<RefreshCw size={14} /></button></div>}
          <footer className="page-footer"><img src="./icon.svg" alt="" /><span>MiviPlayer</span><span>让音乐，回到音乐。</span></footer>
        </div></main><ScrollIndicator content={route.content} />
      </div>
      <footer className="client-playerbar mac-playerbar"><div className="bar-track"><button className="bar-art-button" style={{ '--bar-artwork-ratio': barArtwork.ratio } as CSSProperties} onClick={scene.show} aria-label="打开全屏歌词"><PlaybackArtwork artwork={track.artwork} video={track.video} alt="" imageRef={scene.miniature} motion={motion} visible={!startup.locked && scene.phase === 'closed'} onDimensions={barArtwork.videoSize} /><span><Maximize2 size={15} /></span></button><div><strong>{item.title}</strong><span>{item.id ? <><button className="media-text-link" aria-label={`打开艺人 ${item.artist}`} onClick={() => void openRelated(item, 'artist')}>{item.artist}</button>{item.album && <> · <button className="media-text-link" aria-label={`打开专辑 ${item.album}`} onClick={() => void openRelated(item, 'album')}>{item.album}</button></>}</> : item.artist}</span></div></div><div className="bar-center"><div className="bar-transport"><button aria-label="随机播放" aria-pressed={shuffle} className={shuffle ? 'selected' : ''} onClick={() => setShuffle(value => !value)}><Shuffle size={16} /></button><button aria-label="上一首" onClick={() => step(-1)} disabled={!item.id}><LyricControlIcon name="previous" /></button><button className="bar-play" aria-label={playing ? '暂停' : '播放'} disabled={!item.id || client.loading} onClick={() => client.setPlaying(value => !value)}>{client.loading ? <LoaderCircle size={19} className="spin" /> : <LyricControlIcon name={playing ? "pause" : "play"}/>}</button><button aria-label="下一首" onClick={() => step(1)} disabled={!item.id}><LyricControlIcon name="next" /></button><button aria-label={`循环模式：${['关闭', '列表循环', '单曲循环'][repeat]}`} className={repeat ? 'selected' : ''} onClick={() => setRepeat(value => (value + 1) % 3)}><Repeat size={16} />{repeat === 2 && <sup>1</sup>}</button></div><PlaybackProgress player={player} radio={radioMode} active={scene.phase === 'closed'} disabled={!item.id}/></div><div className="bar-tools"><GlassDetails className="bar-song-menu" label="当前歌曲更多操作" summary={<MoreHorizontal size={20} />}>
        <button disabled={!item.id} onClick={() => favorite(item)}><Heart size={15} fill={isFavorite ? 'currentColor' : 'none'} />{isFavorite ? '取消喜欢当前歌曲' : '喜欢当前歌曲'}</button>
        <button disabled={item.kind !== 'song' || !item.id} onClick={() => setPlaylistSong(item)}><ListMusic size={15}/>加入歌单…</button>
        <button disabled={!item.id} onClick={() => void copyLink(item)}>复制链接</button>
      </GlassDetails><AirplayPicker control={airplay} active={!scene.open}/><PlaybackVolume value={prefs.volume} onChange={changeVolume} /><span className="bar-divider" /><button aria-label="全屏歌词" title="全屏歌词 · F" onClick={scene.show}><MessageSquareText size={18} /></button><button aria-label="播放队列" className={queueOpen ? 'selected' : ''} onClick={() => setQueueOpen(value => !value)}><ListMusic size={19} /></button></div></footer>
      {queueSurface.mounted && <aside ref={queueSurface.ref} className="client-queue motion-surface glass-surface" data-open={queueOpen} aria-hidden={!queueOpen} inert={!queueOpen} aria-label="播放队列"><header><div><h2>接下来播放</h2></div><button aria-label="关闭队列" onClick={() => setQueueOpen(false)}><X size={18} /></button></header>{queue.length ? <QueueItems items={queue} currentId={item.id} actions={mediaActions} /> : <p>{radioMode ? '电台会持续为你播放音乐。' : '播放歌曲后，在这里查看接下来的音乐。'}</p>}</aside>}
    </div>
    <div ref={scene.layer} tabIndex={-1} className="client-lyrics-layer companion" data-phase={scene.phase} aria-hidden={!scene.open} inert={!scene.open}>
      <CompanionLyrics karaokeControl={<KaraokeButton state={karaoke.state} vocalLevel={karaoke.vocalLevel} setVocalLevel={karaoke.setVocalLevel} toggle={() => void karaoke.toggle()} disabled={!authorized || !songItem}/>} outputControl={<AirplayPicker control={airplay} active={scene.open} onOpenChange={setAirplayOpen}/>} track={track} prefs={prefs} sceneVisible={scene.open || scene.phase !== 'closed'} player={player} favorite={isFavorite} shuffle={shuffle} repeat={repeat} onClose={scene.close} onNext={() => step(1)} onPrevious={() => step(-1)} onFavorite={() => favorite(item)} onShuffle={() => setShuffle(value => !value)} onRepeat={() => setRepeat(value => (value + 1) % 3)} onVolume={changeVolume} onMenu={() => setMenu(value => !value)} onImport={() => lyricInput.current?.click()} onQueue={() => { scene.close(); setQueueOpen(true) }} onRomanizeLyrics={() => setPrefs(p => ({ ...p, romanizeLyrics: !p.romanizeLyrics }))} onArtist={() => { scene.close(); void openRelated(item, 'artist') }} onAlbum={() => { scene.close(); void openRelated(item, 'album') }} controlsPinned={menu || airplayOpen} credit={assets.lyricsCredit || assets.status} assetStatus={assets.status} active={scene.open} frameRate={highFrameRate ? 120 : 60} />
      <ClientLyricsMenu credit={assets.lyricsCredit} status={item.id ? assets.status : ''} wordLyricsStatus={assets.wordLyricsStatus} open={menu} prefs={prefs} setPrefs={setPrefs} track={track} close={() => setMenu(false)} retry={assets.retry}
        chooseVersion={songItem ? () => { setVersions(true); setMenu(false); void assets.searchVersions() } : undefined}
        settings={() => { setMenu(false); scene.close(); showSettings() }} />
      <LyricVersionPicker open={versions && scene.open} {...assets.versions} retry={() => void assets.searchVersions()} onClose={() => setVersions(false)} onSelect={candidate => {
        setVersions(false)
        void assets.selectCandidate(candidate).catch(() => say('歌曲版本无法保存，请重试。'))
      }} />
    </div>
    {client.contentPermissionNeeded && <div className="client-permission-banner" role="alert"><span>这首歌曲需要允许播放露骨内容</span><button onClick={() => void client.openContentPermission()}>打开 Apple Music 授权窗口</button></div>}
    <PlaylistPicker item={playlistSong} scope={client.state.cacheScope || ''} region={region} playlists={playlists} close={() => setPlaylistSong(null)} notify={say} onAdded={addedToPlaylist} mergePlaylists={libraryCache.mergePlaylists}/>
    {settingsBackdrop.mounted && <div ref={settingsBackdrop.ref} className="client-scrim motion-surface" data-open={settings} aria-hidden={!settings} inert={!settings} onMouseDown={event => { if (event.target === event.currentTarget) setSettings(false) }}><section ref={settingsSurface.ref} className="client-settings motion-surface glass-surface" data-open={settings} role="dialog" aria-modal="true" aria-label="账户与设置"><header><div><h2>账户与设置</h2></div><button aria-label="关闭设置" onClick={() => setSettings(false)}><X size={19} /></button></header><div className="settings-account"><img className={cloud.profile?.artwork ? 'settings-profile-photo' : ''} src={cloud.profile?.artwork || './apple-music.png'} alt={cloud.profile?.artwork ? 'Apple Music 账号头像' : ''}/><div><strong>{cloud.profile?.name || 'Apple Music'}</strong><p>{authorized ? `已连接 · ${region.toUpperCase() || '正在读取地区'}` : '登录你的账户，开始聆听。'}</p></div><button className="client-secondary" onClick={() => authorized ? void client.disconnect() : void client.connect()} disabled={client.connecting}>{authorized ? '退出账户' : '连接'}</button></div><div className="settings-group"><PlayerLayoutPicker value={prefs.playerLayout} change={playerLayout => setPrefs(value => ({ ...value, playerLayout }))} />
    <WordLyricsToggle enabled={prefs.wordLyrics} change={wordLyrics => setPrefs(value => ({ ...value, wordLyrics }))} />
    </div>
    {detail.settings}
    <div className="settings-group"><label className="setting-row"><span><strong>深色外观</strong><small>让音乐在柔和的暗色中展开</small></span><input type="checkbox" checked={theme === 'dark'} onChange={event => setTheme(event.target.checked ? 'dark' : 'light')} /></label><label className="setting-row"><span><strong>自动收起侧栏</strong><small>移开指针后只保留图标，悬停时展开</small></span><input type="checkbox" checked={sidebar.autoHide} onChange={event => sidebar.changeAutoHide(event.target.checked)} /></label>
    <label className="setting-row"><span><strong>界面动画</strong><small>歌词展开、收起与页面转场</small></span><input type="checkbox" checked={prefs.motion} onChange={event => setPrefs(previous => ({ ...previous, motion: event.target.checked }))} /></label><label className="setting-row"><span><strong>高帧率</strong><small>开启后最高 120 帧，关闭使用 60 帧；跟随显示器刷新率</small></span><input aria-label="高帧率" type="checkbox" checked={highFrameRate} onChange={event => setHighFrameRate(event.target.checked)} /></label></div><GlassDetails className="client-advanced-settings" label="歌词与资料库" summary="歌词与资料库" inline><LyricPriority order={normalizeLyricPriority(prefs.lyricPriority, prefs.lyricSource)} onChange={lyricPriority => setPrefs(value => ({ ...value, lyricPriority }))} /><div className="client-advanced-actions"><button onClick={() => lyricInput.current?.click()}>导入歌词</button><button onClick={() => coverInput.current?.click()}>导入封面</button><button disabled={!authorized || libraryCache.busy} onClick={() => void loadLibrary()}>刷新资料库</button></div>{libraryCache.cachedAt > 0 && <p className="library-cache-status">资料库已缓存在本机 · {new Date(libraryCache.cachedAt).toLocaleString()}</p>}</GlassDetails><SoftwareUpdate state={update} /><div className="settings-footer"><span>MiviPlayer {version}</span><button onClick={() => { setSettings(false); scene.show() }}>歌词与背景设置<ChevronRight size={14} /></button></div></section></div>}
    {toastSurface.mounted && <div ref={toastSurface.ref} className="client-toast motion-surface glass-surface" data-open={!!notice} aria-hidden={!notice} inert={!notice} role="status"><span>{notice || lastNotice.current}</span><button aria-label="关闭提示" onClick={() => setNotice('')}><X size={15} /></button></div>}
    {startup.locked && <div ref={startup.overlay} className="startup-screen" data-phase={startup.phase} aria-busy={!startup.error} aria-label="MiviPlayer 启动加载"><div className="startup-window-buttons" data-startup-action><button aria-label="最小化窗口" onClick={() => void window.desktop?.control('minimize')}><Minus size={20}/></button><button aria-label="关闭播放器" onClick={() => void window.desktop?.control('close')}><X size={20}/></button></div><div className="startup-content" role={startup.error ? 'alert' : 'status'}>{!startup.error && <LoaderCircle className="startup-spinner" strokeWidth={1.7}/>}<strong>MiviPlayer</strong><p>{startup.error || '正在准备你的音乐…'}</p>{startup.error && <button className="startup-retry" data-startup-action onClick={() => { startup.retry(); client.retryStatus(); setContentError(''); setFeedRevision(value => value + 1) }}>重新加载</button>}</div></div>}
  </div></CoverRegionContext.Provider></CoverCacheContext.Provider></CoverMotionContext.Provider></SurfaceMotionContext.Provider>
}
