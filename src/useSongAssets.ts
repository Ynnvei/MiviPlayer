import { useCallback, useEffect, useRef, useState } from 'react'
import type { AssetResult, Lyric, LyricProvider, LyricSource, MediaCandidate, MediaQuery } from './types'
import { getMedia, LYRIC_PARSER_VERSION, parseLyrics, storeMedia } from './library'
import { readSongCredits } from './songCredits'
import { singingLyrics } from './lyricPresentation'
import { lyricProviderRank } from './lyricSources'

export const cleanArtist = (value: string) => value.split(/\s+[—–|]\s+/)[0].replace(/\s*-\s*Topic$|\s+VEVO$|\s*Official(?:\s+Artist)?(?:\s+Channel)?$/i, '').trim()
export const songIdentity = (song?: MediaQuery) => song?.title ? `system:${cleanArtist(song.artist || '').normalize('NFKC').toLowerCase().trim()}|${song.title.normalize('NFKC').toLowerCase().trim()}` : ''

export const lyricPolicy = (source: string, selected: LyricSource, priority?: LyricProvider[]) => priority ? `priority-v1:${priority.join(',')}` : `apple-first:${selected !== 'auto' ? selected : /apple.*music/i.test(source) ? 'auto:apple' : /cloudmusic|netease/i.test(source) ? 'auto:netease' : 'auto:qq'}`

export function useSongAssets(song: (MediaQuery & { id?: string; artwork?: string; artworkWidth?: number }) | undefined, enabled: boolean, appleEpoch = 'disconnected', selectedSource: LyricSource = 'auto', priority?: LyricProvider[]) {
  const songKey = enabled ? songIdentity(song) : ''
  const policy = lyricPolicy(song?.id || '', selectedSource, priority)
  const scope = `${songKey}|${policy}`
  type Assets = { key: string; lyrics: Lyric[]; songCredits?: string[]; composerName?: string; image?: string; imageWidth?: number; imageHeight?: number; video?: string; remoteVideo?: string; lyricsCredit?: string; coverCredit?: string; appleStatus?: string }
  const [assets, setAssets] = useState<Assets>({ key: '', lyrics: [] })
  const [status, setStatus] = useState('选择播放源，即可跟随当前歌曲。')
  const [candidates, setCandidates] = useState<MediaCandidate[]>([])
  const [retry, setRetry] = useState(0)
  const lyricRevision = useRef(0), coverRevision = useRef(0)
  const active = useRef('')
  const objectUrls = useRef<string[]>([])
  const requestRef = useRef<{ id: string; query: MediaQuery; lyricSource: LyricSource; lyricPriority?: LyricProvider[]; playbackSource: string } | undefined>(undefined)
  useEffect(() => {
    active.current = scope
    if (!songKey || !song) { setStatus('选择播放源，即可跟随当前歌曲。'); return }
    let live = true
    let bestLyricRank = Infinity
    const appleFirst = !priority || priority[0] === 'apple'
    const rank = (provider: string | undefined) => priority ? lyricProviderRank(provider, priority) : provider === 'Apple Music' ? 0 : 1
    const lyricsAtStart = lyricRevision.current, coverAtStart = coverRevision.current
    const abort = new AbortController(), requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const query = { title: song.title, artist: cleanArtist(song.artist || ''), album: song.album || (song.artist || '').split(/\s+[—–|]\s+/).slice(1).join(' — '), duration: song.duration || 0 }
    const playbackSource = song.id || ''
    requestRef.current = { id: requestId, query, lyricSource: selectedSource, lyricPriority: priority, playbackSource }; active.current = scope
    setStatus('正在匹配歌词与封面…'); setCandidates([])
    const urls: string[] = []
    const patch = (update: Partial<typeof assets>) => { if (live) setAssets(value => ({ ...(value.key === scope ? value : { key: scope, lyrics: [] }), ...update })) }
    const urlFor = (blob: Blob) => { const url = URL.createObjectURL(blob); urls.push(url); return url }
    const applyLyrics = async (result: AssetResult) => {
      if (!live || lyricRevision.current !== lyricsAtStart || !result.text || rank(result.provider) > bestLyricRank) return false
      const lyrics = singingLyrics(parseLyrics(result.text, query.duration || 3600, result.provider === 'Apple Music' ? 'song' : undefined), query)
      if (!lyrics.length) return false
      bestLyricRank = rank(result.provider)
      const credit = `${result.provider || '同步歌词'} · 同步歌词`
      const songCredits = readSongCredits(result.text, result.composerName)
      patch({ lyrics, lyricsCredit: credit, songCredits, ...(result.composerName ? { composerName: result.composerName } : {}) }); setStatus(credit)
      const record = { lyrics, lyricsCredit: credit, songCredits, lyricText: result.text, lyricFormat: result.format, lyricParserVersion: LYRIC_PARSER_VERSION, lyricMatchVersion: 1, lyricPolicy: policy }
      await Promise.all([storeMedia({ id: songKey, ...record }), storeMedia({ id: `${songKey}|lyrics:${policy}`, ...record })]).catch(() => {})
      return true
    }
    const load = async () => {
      let cached = await getMedia(songKey).catch(() => undefined)
      if (!cached) {
        const oldKey = `system:${(song.artist || '').trim().toLowerCase()}|${song.title.trim().toLowerCase()}|${Math.round(song.duration || 0)}`
        const old = await getMedia(oldKey).catch(() => undefined)
        if (old) { cached = { ...old, id: songKey }; await storeMedia(cached).catch(() => {}) }
      }
      if (!live) return
      const savedPolicy = await getMedia(`${songKey}|lyrics:${policy}`).catch(() => undefined)
      if (!live) return
      const manual = cached?.lyricsCredit === '本地导入歌词'
      const legacyCompatible = !cached?.lyricPolicy && selectedSource === 'auto' && (policy === 'auto:apple' ? cached?.lyricsCredit?.startsWith('Apple Music') : /^(QQ 音乐|网易云音乐)/.test(cached?.lyricsCredit || ''))
      const lyricCache = manual ? cached : savedPolicy || cached
      const staleAppleTiming = !!lyricCache?.lyricsCredit?.startsWith('Apple Music') && lyricCache.lyricParserVersion !== LYRIC_PARSER_VERSION
      const invalidRecordingTime = !manual && query.duration > 0 && lyricCache?.lyrics?.some(line => line.start > query.duration + 5 || line.end < line.start)
      const cachedLyrics = staleAppleTiming || invalidRecordingTime ? [] : manual ? lyricCache?.lyrics || [] : singingLyrics(lyricCache?.lyrics || [], query)
      // A preview from another ordering must not block the newly preferred source.
      if (cachedLyrics.length && lyricCache?.lyricPolicy === policy) bestLyricRank = rank(lyricCache.lyricsCredit?.split(' · ')[0])
      patch({ songCredits: lyricCache?.songCredits || readSongCredits(lyricCache?.lyricText || cachedLyrics.map(line => line.text).join('\n')), composerName: cached?.composerName })
      patch({ lyrics: cachedLyrics, lyricsCredit: staleAppleTiming ? undefined : lyricCache?.lyricsCredit, image: cached?.image ? urlFor(cached.image) : undefined, imageWidth: cached?.imageWidth, imageHeight: cached?.imageHeight, video: cached?.video ? urlFor(cached.video) : undefined, remoteVideo: cached?.remoteVideoAt && Date.now() - cached.remoteVideoAt < 2 * 3600000 ? cached.remoteVideo : undefined, coverCredit: cached?.coverCredit })
      if (staleAppleTiming) setStatus('正在更新 Apple Music 歌词时间轴…')
      const candidate = cached?.selectedCandidate
      if (window.desktop?.mediaAssets) {
        const lookup = (kind: string) => window.desktop!.mediaAssets!(kind, { requestId, query, candidate, lyricSource: selectedSource, lyricPriority: priority, playbackSource })
        const appleConnected = appleEpoch.startsWith('connected:')
        const needsLyrics = retry > 0 || !cachedLyrics.length || (!manual && lyricCache?.lyricMatchVersion !== 1) || (!manual && !savedPolicy && !legacyCompatible && cached?.lyricPolicy !== policy) || (appleConnected && appleFirst && !lyricCache?.lyricsCredit?.startsWith('Apple Music') && !manual)
        if (!needsLyrics) setStatus(lyricCache?.lyricsCredit || '已读取保存的歌词')
        const lyricTask = needsLyrics ? lookup('lyrics').then(async result => {
          if (!live) return
          if (result.candidates) setCandidates(result.candidates)
          if (result.appleStatus) patch({ appleStatus: result.appleStatus })
          if (!await applyLyrics(result) && bestLyricRank === Infinity && lyricRevision.current === lyricsAtStart) setStatus(cachedLyrics.length ? '已保留可用的缓存歌词' : '暂未找到这首录音的同步歌词')
        }).catch(() => { if (live) setStatus('歌词源暂时未响应，可重试或选择其他版本。') }) : Promise.resolve()
        const nativeAppleCover = !!song.artwork && /apple.*music|applemusic/i.test(song.id || '')
        const sourceHasHD = !!song.artwork && (song.artworkWidth || 0) >= 1000
        const needsMotion = appleConnected && (retry > 0 || !cached?.appleCheckedAt || Date.now() - cached.appleCheckedAt > 30 * 60000 || cached.motionPolicyVersion !== 2)
        const needsCover = needsMotion || (!nativeAppleCover && (retry > 0 || (!sourceHasHD && (!cached?.image || (cached?.coverCredit !== '本地导入封面' && (cached?.imageWidth || 0) < 800)))))
        const coverTask = needsCover ? lookup('cover').then(async result => {
          if (!live || coverRevision.current !== coverAtStart) return
          if (result.candidates) setCandidates(result.candidates)
          if (result.appleStatus) patch({ appleStatus: result.appleStatus })
          if (result.composerName) {
            patch({ composerName: result.composerName })
            await storeMedia({ id: songKey, composerName: result.composerName }).catch(() => {})
          }
          if (result.provider === 'Apple Music') {
            patch({ remoteVideo: result.video || undefined })
            if (result.text && !manual && appleFirst) await applyLyrics(result)
            await storeMedia({ id: songKey, remoteVideo: result.video || '', remoteVideoAt: Date.now(), appleCheckedAt: Date.now(), motionPolicyVersion: 2 }).catch(() => {})
          }
          if (!result.artwork) return
          const match = result.artwork.match(/^data:(image\/[\w.+-]+);base64,([\s\S]+)$/)
          if (!match) return
          // Decode the native image locally; fetch(data:) is blocked by connect-src.
          const image = new Blob([Uint8Array.from(atob(match[2]), char => char.charCodeAt(0))], { type: match[1] })
          if (!live || coverRevision.current !== coverAtStart) return
          if (result.provider !== 'Apple Music' && cached?.imageWidth && result.width && result.width < cached.imageWidth && !retry) return
          patch({ image: urlFor(image), imageWidth: result.width, imageHeight: result.height, coverCredit: result.provider })
          await storeMedia({ id: songKey, image, imageWidth: result.width, imageHeight: result.height, coverCredit: result.provider }).catch(() => {})
        }).catch(() => {}) : Promise.resolve()
        await Promise.allSettled([lyricTask, coverTask])
      } else if ((!cachedLyrics.length || retry > 0) && (selectedSource === 'auto' || selectedSource === 'lrclib')) {
        // Browser preview has no native networking bridge. Desktop uses the multi-source scheduler.
        const params = new URLSearchParams({ track_name: query.title, artist_name: query.artist, ...(query.album ? { album_name: query.album } : {}), ...(query.duration ? { duration: String(Math.round(query.duration)) } : {}) })
        const response = await fetch('https://lrclib.net/api/get?' + params, { signal: abort.signal })
        const data = response.ok ? await response.json() : null
        if (!await applyLyrics({ text: data?.syncedLyrics, provider: 'LRCLIB', format: 'lrc' }) && live) setStatus('未找到同步歌词，可导入 LRC / TTML。')
      } else setStatus(lyricCache?.lyricsCredit || '此词源请在桌面版中使用')
    }
    void load().catch(() => { if (live) setStatus('读取歌词失败，可重试或导入歌词。') })
    return () => { live = false; abort.abort(); void window.desktop?.mediaAssets?.('cancel', { requestId }).catch(() => {}); urls.forEach(URL.revokeObjectURL) }
  }, [songKey, song?.artist, song?.album, song?.duration, song?.id, retry, appleEpoch, selectedSource, policy, scope])
  const selectCandidate = async (candidate: MediaCandidate) => {
    await storeMedia({ id: songKey, selectedCandidate: { id: candidate.id, provider: candidate.provider } })
    setRetry(v => v + 1)
  }
  const searchVersions = async () => {
    const current = requestRef.current
    if (!current || !window.desktop?.mediaAssets) return
    const key = scope
    const result = await window.desktop.mediaAssets('search', { requestId: current.id, query: current.query, lyricSource: current.lyricSource, lyricPriority: current.lyricPriority, playbackSource: current.playbackSource }).catch(() => ({} as AssetResult))
    if (active.current === key && result.candidates) setCandidates(result.candidates)
  }
  const attachLyrics = useCallback(async (lyrics: Lyric[], raw = '') => {
    lyricRevision.current++
    const songCredits = readSongCredits(raw)
    await storeMedia({ id: songKey, lyrics, songCredits, lyricText: raw, lyricsCredit: '本地导入歌词', lyricParserVersion: LYRIC_PARSER_VERSION })
    if (active.current === scope) { setAssets(v => ({ ...v, key: scope, lyrics, songCredits, lyricsCredit: '本地导入歌词' })); setStatus('已保存本地歌词') }
  }, [songKey, scope])
  const attachCover = useCallback(async (file: File) => {
    coverRevision.current++
    const video = file.type.startsWith('video/'), key = songKey
    await storeMedia({ id: key, ...(video ? { video: file } : { image: file }), coverCredit: '本地导入封面' })
    if (active.current !== scope) return
    const url = URL.createObjectURL(file); objectUrls.current.push(url)
    setAssets(v => ({ ...v, key: scope, ...(video ? { video: url } : { image: url }), coverCredit: '本地导入封面' }))
  }, [songKey, scope])
  useEffect(() => () => { objectUrls.current.forEach(URL.revokeObjectURL); objectUrls.current = [] }, [songKey])
  const current: Assets = assets.key === scope ? assets : { key: scope, lyrics: [] }
  return { ...current, songKey, status, candidates, retry: () => setRetry(v => v + 1), attachLyrics, attachCover, selectCandidate, searchVersions }
}
