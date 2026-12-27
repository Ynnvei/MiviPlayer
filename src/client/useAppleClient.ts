import { usePlaybackToggle } from '../usePlaybackToggle'
import { useCallback, useEffect, useRef, useState } from 'react'
import { appleClient, ClientError } from './bridge'
import { snapshotItem } from './catalog'
import type { ClientSnapshot, MediaItem } from './types'
import { clearClientCache } from './localCache'

const empty: ClientSnapshot = { ready: false, authorized: false, playing: false, position: 0, duration: 0, storefront: '', subscription: null, item: null }
function sameValues(a: object | null, b: object | null, ignore = '') {
  if (a === b) return true
  if (!a || !b) return false
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every(key => key === ignore || left[key] === right[key])
}
function sameRecording(a: MediaItem | null, b: MediaItem | null) {
  if (!a || !b || a.kind !== 'song' || b.kind !== 'song') return false
  if (a.catalogId && b.catalogId) return a.catalogId === b.catalogId
  return a.id === b.id || (!!a.libraryId && a.libraryId === b.libraryId)
}

export function useAppleClient(notify: (message: string) => void, maximumFrameRate = 60) {
  const [state, setState] = useState<ClientSnapshot>(empty)
  const [selected, setSelected] = useState<MediaItem | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [loading, setLoading] = useState(false)
  const [seekPending, setSeekPending] = useState(false)
  const [contentPermissionNeeded, setContentPermissionNeeded] = useState(false)
  const openContentPermission = useCallback(async () => { try { await appleClient('content-permission'); notify('请在 Apple Music 官方窗口的设置中允许露骨内容，再回来重试。') } catch (error) { notify((error as Error).message) } }, [notify])
  const [initialized, setInitialized] = useState(false), [statusError, setStatusError] = useState(''), [pollRevision, setPollRevision] = useState(0)
  const refreshStatus = useRef<() => void>(() => {})
  const retryStatus = useCallback(() => { setStatusError(''); setPollRevision(value => value + 1) }, [])
  const positionValue = useRef(0), positionListeners = useRef(new Set<() => void>())
  const clock = useRef({ getSnapshot: () => positionValue.current, subscribe: (listener: () => void) => { positionListeners.current.add(listener); return () => { positionListeners.current.delete(listener) } } }).current
  const setPosition = useCallback((value: number) => { if (value !== positionValue.current) { positionValue.current = value; positionListeners.current.forEach(listener => listener()) } }, [])
  const epoch = useRef(0), pending = useRef(false), live = useRef(true)
  const latest = useRef(state)
  const selectedRef = useRef(selected); selectedRef.current = selected
  const anchor = useRef({ position: 0, at: performance.now(), playing: false, duration: 0, rate: 1 })
  const seeking = useRef<{ target: number; acknowledgedAt?: number; item: MediaItem; playing: boolean; previous: typeof anchor.current } | null>(null)
  const starting = useRef<{ item: MediaItem; expires: number } | null>(null)
  const clearSeek = useCallback(() => { seeking.current = null; setSeekPending(false) }, [])
  const rollback = useRef<{state:ClientSnapshot;item:MediaItem|null;anchor:typeof anchor.current}|null>(null)
  const actualPosition = useCallback((now = performance.now()) => {
    const { position, at, playing, duration, rate } = anchor.current
    return Math.max(0, Math.min(duration || Infinity, position + (playing ? (now - at) / 1000 * rate : 0)))
  }, [])
  const accept = useCallback((next: ClientSnapshot, source: 'command' | 'poll' | 'logout' = 'command') => {
    if (!live.current) return
    const previous = latest.current
    const explicitLogout = source === 'logout'
    // A raw playback acknowledgment can omit account metadata. Missing scope
    // must never mean logout or erase a previously synchronized library.
    if (!explicitLogout && !next.cacheScope && previous.cacheScope) next = { ...next, cacheScope: previous.cacheScope, generation: next.generation ?? previous.generation }
    if (explicitLogout && previous.cacheScope) void clearClientCache(previous.cacheScope)
    let item = snapshotItem(next.item)
    const selected = selectedRef.current
    if ((!item && next.buffering && next.authorized) || sameRecording(item, selected)) {
      // Queue selection and nowPlayingItem can use different IDs for the same
      // recording. Retain the selected artwork and lyric identity.
      if (selected) item = { ...selected, ...item, id: selected.id, key: selected.key,
        title: selected.title || item?.title || '', artist: selected.artist || item?.artist || '', album: selected.album || item?.album || '',
        artwork: selected.artwork && !selected.artwork.endsWith('/artwork/placeholder.svg') ? selected.artwork : item?.artwork || selected.artwork,
        duration: item?.duration || selected.duration, catalogId: item?.catalogId || selected.catalogId,
        libraryId: item?.libraryId || selected.libraryId, artworkColor: item?.artworkColor || selected.artworkColor }
    }
    if (sameValues(item, previous.item)) item = previous.item
    const now = performance.now(), current = actualPosition(now)
    if (source === 'poll' && starting.current && now < starting.current.expires &&
      !sameRecording(starting.current.item, item) && sameRecording(rollback.current?.item || null, item)) return
    const reported = Math.max(0, next.position || 0)
    const sameItem = !!item && (item.id === previous.item?.id || sameRecording(item, previous.item))
    const pendingSeek = seeking.current
    let confirmedTarget: number | undefined
    if (pendingSeek) {
      if (next.authorized && !next.ended && (!item || sameRecording(item, pendingSeek.item))) {
        if (pendingSeek.acknowledgedAt === undefined) return
        const elapsed = (now - pendingSeek.acknowledgedAt) / 1000
        if (item && !next.buffering && next.playing === pendingSeek.playing && reported >= pendingSeek.target - .15 && reported <= pendingSeek.target + elapsed + .75) {
          confirmedTarget = pendingSeek.target
        } else if (now - pendingSeek.acknowledgedAt < 4500) return
      }
      if (confirmedTarget !== undefined) ++epoch.current
      clearSeek()
    }
    const startingTrack = starting.current
    const waitingForStart = !!startingTrack && !!item && sameRecording(startingTrack.item, item) && now < startingTrack.expires
    if (!waitingForStart || next.ended || !next.authorized) starting.current = null
    const buffering = !!next.authorized && !next.ended && (next.buffering || (waitingForStart && !next.playing))
    const samePlayback = next.playing && anchor.current.playing && sameItem
    const error = reported - current
    // Correct routine clock drift without moving back across a lyric boundary.
    const adjustRate = source === 'poll' && samePlayback && error > -1.2 && error < .4
    const rate = adjustRate ? 1 + Math.max(-.12, Math.min(.12, error / 2)) : 1
    const time = confirmedTarget !== undefined ? Math.max(confirmedTarget, reported)
      : (buffering && sameItem) || adjustRate || (samePlayback && error < 0 && error > -1.2) ? current : reported
    anchor.current = { position: time, at: now, playing: !!next.playing && !buffering, duration: next.duration || item?.duration || 0, rate }
    if (buffering && (previous.playing || waitingForStart)) next = { ...next, playing: true, buffering: true }
    const normalized = { ...next, item }
    latest.current = normalized; setState(previous => sameValues(previous, normalized, 'position') ? previous : normalized); setPosition(time)
    if (item) { selectedRef.current = item; setSelected(previous => sameValues(previous, item) ? previous : item) }
  }, [actualPosition, clearSeek, setPosition])
  useEffect(() => {
    live.current = true
    let disposed = false, polling = false, refreshRequested = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      polling = true
      const revision = epoch.current
      try {
        if (pending.current) return
        const next = await appleClient<ClientSnapshot>('status')
        if (!disposed && live.current && revision === epoch.current && !pending.current) {
          if (next.error === 'engine-closed') { next.playing = false; next.authorized = false }
          accept(next, 'poll')
          setInitialized(true); setStatusError('')
        }
      } catch (error) { if (!disposed && live.current) setStatusError((error as Error).message) }
      finally {
        polling = false
        if (!disposed && live.current) {
          const delay = refreshRequested ? 0 : latest.current.restoring || latest.current.buffering || pending.current || seeking.current ? 180 : 900
          refreshRequested = false
          timer = setTimeout(poll, delay)
        }
      }
    }
    refreshStatus.current = () => {
      if (polling) { refreshRequested = true; return }
      clearTimeout(timer)
      void poll()
    }
    void poll()
    return () => { disposed = true; live.current = false; refreshStatus.current = () => {}; clearTimeout(timer) }
  }, [accept, actualPosition, pollRevision])
  useEffect(() => {
    if (!state.playing) return
    let animation = 0, nextFrameAt = 0
    const tick = (now: number) => {
      if (!live.current) return
      if (!document.hidden && positionListeners.current.size && anchor.current.playing && now + .25 >= nextFrameAt) {
        nextFrameAt = Math.max(nextFrameAt + 1000 / maximumFrameRate, now)
        setPosition(actualPosition())
      }
      animation = requestAnimationFrame(tick)
    }
    animation = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(animation) }
  }, [actualPosition, maximumFrameRate, state.playing])
  const connect = useCallback(async () => {
    setConnecting(true)
    try {
      const state = await appleClient<ClientSnapshot & { awaitingLogin?: boolean }>('connect')
      accept(state)
      if (state.awaitingLogin && !state.authorized) notify('请在已打开的 Apple Music 官方窗口中完成登录。')
    }
    catch (error) { notify((error as Error).message) }
    finally { if (live.current) setConnecting(false) }
  }, [accept, notify])
  const command = useCallback(async (operation: string, value?: number) => {
    if (pending.current && operation !== 'volume') return false
    const currentSeek = seeking.current
    const changesPlayback = operation === 'play' || operation === 'pause'
    const continueSeek = !!currentSeek && changesPlayback
    const revision = pending.current || operation === 'volume' || continueSeek ? epoch.current : ++epoch.current
    if (continueSeek) currentSeek.playing = operation === 'play'
    else if (operation !== 'volume') { clearSeek(); starting.current = null }
    try {
      const next = await appleClient<ClientSnapshot>('command', { operation, value })
      if (revision !== epoch.current || !live.current) return false
      // Volume acknowledgments can arrive alongside ordinary status polls.
      // They provide no new transport intent and must not re-anchor playback.
      if (operation === 'volume' || pending.current) return true
      if ((operation === 'next' || operation === 'previous' || operation === 'play') && next.item && !next.playing) {
        const item = snapshotItem(next.item)
        if (item) starting.current = { item, expires: performance.now() + 3000 }
      }
      accept(operation === 'pause' ? { ...next, buffering: false } : next); return true
    } catch (error) { if (revision === epoch.current) notify((error as Error).message); return false }
  }, [accept, clearSeek, notify])
  const seek = useCallback(async (target: number) => {
    const item = selectedRef.current
    if (pending.current || !item?.id) return false
    const revision = ++epoch.current
    const previous = seeking.current?.previous ?? { ...anchor.current }
    const request: NonNullable<typeof seeking.current> = { target, item, playing: latest.current.playing, previous }
    seeking.current = request
    // Publish the target immediately. Audio and word clocks resume when the
    // playback service reports the requested position.
    anchor.current = { ...anchor.current, playing: false, position: target, at: performance.now(), rate: 1 }
    try {
      const response = appleClient<ClientSnapshot>('command', { operation: 'seek', value: target })
      setSeekPending(true)
      setPosition(target)
      const next = await response
      if (revision !== epoch.current || !live.current || seeking.current !== request) return false
      request.acknowledgedAt = performance.now()
      accept(next)
      if (seeking.current === request) refreshStatus.current()
      return true
    } catch (error) {
      if (revision === epoch.current && seeking.current === request && live.current) {
        clearSeek(); anchor.current = previous; setPosition(actualPosition()); notify((error as Error).message)
      }
      return false
    }
  }, [accept, actualPosition, clearSeek, notify, setPosition])
  const play = useCallback(async (item: MediaItem, context:MediaItem[] = []) => {
    setContentPermissionNeeded(false)
    const previousAnchor = seeking.current?.previous || anchor.current
    clearSeek()
    starting.current = null
    const revision = ++epoch.current
    if(!pending.current)rollback.current={state:latest.current,item:selectedRef.current,anchor:{...previousAnchor}}
    pending.current = true; setLoading(true); setSelected(item); selectedRef.current = item
    const optimistic={...latest.current,item,position:0,duration:item.duration,playing:true,buffering:true,ended:false}
    latest.current=optimistic;setState(optimistic);anchor.current={position:0,at:performance.now(),playing:false,duration:item.duration,rate:1};setPosition(0)
    const library=!!item.libraryId&&!item.catalogId
    const candidates=item.kind==='song'?context.filter(row=>row.kind==='song'&& (!!row.libraryId&&!row.catalogId)===library):[]
    const target=item.catalogId||item.libraryId||item.id,index=candidates.findIndex(row=>(row.catalogId||row.libraryId||row.id)===target)
    const ids=index>=0?candidates.slice(Math.max(0,index-3),Math.max(0,index-3)+20).map(row=>row.catalogId||row.libraryId||row.id):[]
    try {
      const attempts = [{ kind: item.kind, id: target, expectedDuration: item.duration, library, ...(ids.length>1?{context:ids}:{}) }]
      if (ids.length > 1) attempts.push({ kind: item.kind, id: target, expectedDuration: item.duration, library })
      if (item.kind === 'song' && item.libraryId && !library) attempts.push({ kind: item.kind, id: item.libraryId, expectedDuration: item.duration, library: true })
      let next: ClientSnapshot | undefined
      for (let index = 0; index < attempts.length; index++) {
        if (revision !== epoch.current || !live.current) return false
        try { next = await appleClient<ClientSnapshot>('play', { ...attempts[index], ...(item.contentRating === 'explicit' ? { explicit: true } : {}) }); break }
        catch (error) { if (!(error instanceof ClientError) || !['playback-unavailable','target-unavailable'].includes(error.code) || index === attempts.length - 1) throw error }
      }
      if (!next) throw new Error('这首歌曲暂时无法播放。')
      if (revision !== epoch.current || !live.current) return false
      starting.current = { item: snapshotItem(next.item) || item, expires: performance.now() + 3000 }
      accept(next); return true
    } catch (error) {
      if (revision === epoch.current && live.current) {if(error instanceof ClientError && error.code === 'explicit-content-restricted')setContentPermissionNeeded(true);const previous=rollback.current;if(previous){latest.current=previous.state;setState(previous.state);setSelected(previous.item);selectedRef.current=previous.item;anchor.current=previous.anchor;setPosition(actualPosition())};if (!(error instanceof ClientError && error.code === 'superseded')) notify((error as Error).message) }
      return false
    } finally { if (revision === epoch.current && live.current) { pending.current = false; setLoading(false) } }
  }, [accept, clearSeek, notify, actualPosition, setPosition])
  const disconnect = useCallback(async () => {
    clearSeek(); starting.current = null
    ++epoch.current; pending.current = false; setLoading(false)
    try { accept(await appleClient<ClientSnapshot>('disconnect'), 'logout'); setSelected(null); selectedRef.current = null }
    catch (error) { notify((error as Error).message) }
  }, [accept, clearSeek, notify])
  const { playing, setPlaying } = usePlaybackToggle(
    `${state.generation}:${state.cacheScope}:${selected?.key}`,
    state.playing, next => command(next ? 'play' : 'pause'),
  )
  return { state, item: selected, connecting, connect, disconnect, play, command, loading, buffering: seekPending || state.buffering, initialized, statusError, retryStatus, contentPermissionNeeded, openContentPermission, position: positionValue.current, readPosition: actualPosition, clock, playing, setPlaying, seek }
}
