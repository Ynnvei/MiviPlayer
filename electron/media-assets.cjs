const { setMaxListeners } = require('node:events')
const { simplify } = require('./chinese-normalize.cjs')
const { hasWordTiming, neteaseWordTTML } = require('./lyric-timing.cjs')
const { version } = require('../package.json')
const normalize = value => simplify(value).normalize('NFKC').toLowerCase()
  .replace(/\([^)]*(?:official|audio|video|lyrics)[^)]*\)|\[[^\]]*(?:official|audio|video|lyrics)[^\]]*\]/gi, '')
  .replace(/[^\p{L}\p{N}]/gu, '')
const cleanArtist = value => String(value || '').split(/\s+[—–|]\s+/)[0].replace(/\s*-\s*Topic$|\s+VEVO$|\s*Official(?:\s+Artist)?(?:\s+Channel)?$/i, '').trim()
function recordingTags(title, album = '') {
  const value = simplify(title).toLowerCase(), extra = simplify(album).toLowerCase(), tags = []
  if (/\blive\b|现场|演唱会|巡演/.test(value) || /演唱会|现场|\blive (?:at|in|from)\b/.test(extra)) tags.push('live')
  for (const [tag, pattern] of [['remix',/\bremix\b|混音/],['instrumental',/\binstrumental\b|伴奏|纯音乐/],['karaoke',/\bkaraoke\b|卡拉ok/],['acoustic',/\bacoustic\b|不插电/],['sped',/\bsped\b/],['slowed',/\bslowed\b/],['cover',/\bcover\b|翻唱|原唱/],['firsttake',/the first take/]]) if (pattern.test(value)) tags.push(tag)
  return tags.sort().join(',')
}
function matchTitle(value) {
  const original = simplify(value)
  const cleaned = original.replace(/\s[-–—]\s.*(?:\blive\b|现场|演唱会|巡演|remix|acoustic|the first take).*$/gi, '').replace(/[（(][^）)]*(?:\blive\b|现场|演唱会|remix|acoustic|the first take)[^）)]*[）)]/gi, '').replace(/\s+live$/i, '').trim()
  return cleaned || original
}
function similarity(a, b) {
  a = normalize(a); b = normalize(b)
  if (!a || !b) return 0
  if (a === b) return 1
  if (Math.min(a.length, b.length) > 3 && (a.includes(b) || b.includes(a))) return .9
  const pairs = s => Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2))
  const left = pairs(a), right = pairs(b); let matches = 0
  for (const pair of left) { const at = right.indexOf(pair); if (at >= 0) { matches++; right.splice(at, 1) } }
  return 2 * matches / Math.max(1, left.length + b.length - 1)
}
function scoreCandidate(query, item) {
  const title = similarity(matchTitle(query.title), matchTitle(item.title)), artist = similarity(cleanArtist(query.artist), cleanArtist(item.artist))
  const delta = query.duration && item.duration ? Math.abs(query.duration - item.duration) : 0
  const wrongVersion = recordingTags(query.title, query.album) !== recordingTags(item.title, item.album)
  const compatible = title >= .78 && (!query.artist || artist >= .55) && delta <= Math.max(18, (query.duration || 0) * .09) && !wrongVersion
  const score = title * .58 + artist * .3 + (query.album ? similarity(query.album, item.album) : .5) * .06 + Math.max(0, 1 - delta / 16) * .06
  return { ...item, score: Math.round(score * 100), compatible }
}
const decodeEntities = text => String(text || '').replace(/&#(x[\da-f]+|\d+);/gi, (_, n) => String.fromCodePoint(n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n))).replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const lyricContent = text => {
  const value = String(text || '').replace(/<[^>]*>/g,'').replace(/&(?:nbsp|#32|#160);/g,' ').trim()
  return !!value && !/^(?:纯音乐(?:[，,]?请欣赏)?|暂无歌词|无歌词|此歌曲为没有填词的纯音乐[，,]?请欣赏|instrumental|no lyrics(?: available)?|lyrics unavailable)[。.!！\s]*$/i.test(value) && !/^(?:作词|作曲|编曲|制作人|演唱|词|曲|written by|lyrics by|composed by)\s*[:：]/i.test(value)
}
const hasLrc = text => String(text || '').split(/\r?\n/).some(line => /\[\d+:\d+(?:\.\d+)?\]/.test(line) && lyricContent(line.replace(/\[[^\]]*\]/g,'')))
const hasTimedSentences = (text, allowUntimed = false) => typeof text === 'string' && [...text.matchAll(/<(?:\w+:)?p\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?p\s*>/gi)].some(([,attributes,body]) => (allowUntimed || /\bbegin\s*=\s*["']\d[\d:.]*(?:ms|s|m|h|f)?["']/i.test(attributes)) && !/\b(?:ttm:)?role\s*=\s*["']x-/i.test(attributes) && lyricContent(body))
const catalogProviders = ['itunes', 'netease', 'qq']

module.exports = function createMediaAssets(fetcher = fetch, options = {}) {
  const jobs = new Map(), searchCache = new Map()
  async function request(url, { signal, timeout = 5500, json = true, headers = {} } = {}) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout)
    const abort = () => stop.abort(); signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) stop.abort()
    try {
      const response = await fetcher(url, { signal: stop.signal, headers: { 'User-Agent': `MiviPlayer/${version}`, ...headers } })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return json ? await response.json() : await response.text()
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
  }
  function queryKey(q) { return [normalize(q.title), normalize(cleanArtist(q.artist)), normalize(q.album), Math.round(q.duration || 0), q.catalogId || ''].join('|') }
  const qqArtwork = id => id ? `https://y.gtimg.cn/music/photo_new/T002R800x800M000${id}.jpg` : ''
  async function searchQQ(term, signal) {
    const headers = { Referer: 'https://y.qq.com/' }
    try {
      const parameters = { data: JSON.stringify({
        comm: { ct: 19, cv: 1859, uin: '0' },
        search: { module: 'music.search.SearchCgiService', method: 'DoSearchForQQMusicDesktop', param: { query: term, search_type: 0, page_num: 1, num_per_page: 12 } },
      }) }
      const data = await request('https://u.y.qq.com/cgi-bin/musicu.fcg?' + new URLSearchParams(parameters), { signal, headers })
      const songs = data.search?.data?.body?.song?.list
      if (data.code !== 0 || data.search?.code !== 0 || !Array.isArray(songs)) throw new Error('qq-search-unavailable')
      return songs.map(song => ({ provider: 'qq', id: song.mid, title: decodeEntities(song.name || song.title), artist: (song.singer || []).map(a => decodeEntities(a.name)).join(' / '), album: decodeEntities(song.album?.name), duration: song.interval || 0, artwork: qqArtwork(song.album?.mid) }))
    } catch {
      if (signal.aborted) throw new Error('cancelled')
      const data = await request('https://c.y.qq.com/soso/fcgi-bin/client_search_cp?' + new URLSearchParams({ format: 'json', w: term, p: '1', n: '12' }), { signal, headers })
      return (data.data?.song?.list || []).map(song => ({ provider: 'qq', id: song.songmid, title: decodeEntities(song.songname), artist: (song.singer || []).map(a => decodeEntities(a.name)).join(' / '), album: decodeEntities(song.albumname), duration: song.interval || 0, artwork: qqArtwork(song.albummid) }))
    }
  }
  async function searchCatalog(provider, term, signal) {
    if (provider === 'qq') return searchQQ(term, signal)
    if (provider === 'netease') {
      const data = await request('https://music.163.com/api/search/get/web?' + new URLSearchParams({ s: term, type: '1', limit: '12' }), { signal, headers: { Referer: 'https://music.163.com/' } })
      return (data.result?.songs || []).map(s => ({ provider, id: String(s.id), title: s.name, artist: (s.artists || []).map(a => a.name).join(' / '), album: s.album?.name || '', duration: (s.duration || 0) / 1000, artwork: (s.album?.picUrl || '').replace(/^http:/, 'https:') }))
    }
    const data = await request('https://itunes.apple.com/search?' + new URLSearchParams({ term, entity: 'song', limit: '12' }), { signal })
    return (data.results || []).map(s => ({ provider, id: String(s.trackId), title: s.trackName, artist: s.artistName, album: s.collectionName || '', genre: typeof s.primaryGenreName === 'string' ? s.primaryGenreName : undefined, duration: (s.trackTimeMillis || 0) / 1000, artwork: (s.artworkUrl100 || '').replace(/100x100[^/]*$/, '1200x1200bb.jpg') }))
  }
  async function catalog(q, provider, signal) {
    const key = `${provider}:${queryKey(q)}`, cached = searchCache.get(key)
    if (cached && cached.until > Date.now()) return cached.items
    const title = simplify(matchTitle(q.title)), artist = simplify(cleanArtist(q.artist))
    const score = list => list.filter(item => item.id && item.title).map(item => scoreCandidate(q, item)).sort((a, b) => b.score - a.score)
    let items = score(await searchCatalog(provider, `${title} ${artist}`.trim(), signal))
    // Apple Music can list several performers while another catalog indexes only one.
    if (artist && !items.some(item => item.compatible) && !signal.aborted) {
      const byTitle = await searchCatalog(provider, title, signal).catch(() => [])
      items = score([...new Map([...items, ...byTitle].map(item => [item.id, item])).values()])
    }
    if (signal.aborted) throw new Error('cancelled')
    if (items.some(item => item.compatible)) {
      if (searchCache.size > 100) searchCache.delete(searchCache.keys().next().value)
      searchCache.set(key, { until: Date.now() + 600000, items })
    }
    return items
  }
  async function amll(item, signal) {
    const folder = { itunes: 'am-lyrics', netease: 'ncm-lyrics', qq: 'qq-lyrics' }[item.provider]
    if (!folder || !/^[\w-]+$/.test(item.id)) return null
    const file = `${folder}/${item.id}.ttml`
    const read = url => request(url, { signal, timeout: 3500, json: false }).then(text => {
      if (!/<(?:tt|tt:tt)[\s>]/i.test(text) || !hasTimedSentences(text)) throw new Error('no-timed-lyrics')
      return { text, format: 'ttml', provider: 'AMLL TTML DB', matched: item }
    })
    // Community mirrors are listed by the AMLL database itself. Raw GitHub may
    // be unavailable even while the catalog and music services are reachable.
    const result = await Promise.any([
      `https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/${file}`,
      `https://amlldb.bikonoo.com/${file}`,
    ].map(read)).catch(() => Promise.any([
      `https://amll.mirror.dimeta.top/api/db/${file}`,
      `https://cdn.jsdelivr.net/gh/amll-dev/amll-ttml-db@main/${file}`,
    ].map(read))).catch(() => null)
    return result
  }
  async function lrc(item, signal, preferWordTiming = false) {
    if (item.provider === 'netease') {
      if (preferWordTiming) {
        const params = new URLSearchParams({ id: item.id, lv: '-1', yv: '-1' })
        const result = await request(`https://music.163.com/api/song/lyric/v1?${params}`, { signal, timeout: 3000, headers: { Referer: 'https://music.163.com/' } }).catch(() => null)
        const text = neteaseWordTTML(result?.yrc?.lyric)
        if (text) return { text, format: 'ttml', provider: '网易云音乐', matched: item }
        if (hasLrc(result?.lrc?.lyric)) return { text: result.lrc.lyric, format: 'lrc', provider: '网易云音乐', matched: item }
        if (signal.aborted) return null
      }
      const data = await request(`https://music.163.com/api/song/lyric?id=${encodeURIComponent(item.id)}&lv=-1`, { signal, headers: { Referer: 'https://music.163.com/' } })
      if (hasLrc(data.lrc?.lyric)) return { text: data.lrc.lyric, format: 'lrc', provider: '网易云音乐', matched: item }
    }
    if (item.provider === 'qq') {
      const data = await request('https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?' + new URLSearchParams({ songmid: item.id, format: 'json', nobase64: '1' }), { signal, headers: { Referer: 'https://y.qq.com/' } })
      const text = decodeEntities(data.lyric)
      if (hasLrc(text)) return { text, format: 'lrc', provider: 'QQ 音乐', matched: item }
    }
    return null
  }
  async function lrclib(q, signal) {
    const artist = cleanArtist(q.artist)
    const params = new URLSearchParams({ track_name: q.title, artist_name: artist, ...(q.album ? { album_name: q.album } : {}), ...(q.duration > 0 ? { duration: String(Math.round(q.duration)) } : {}) })
    const exact = await request('https://lrclib.net/api/get?' + params, { signal, timeout: 3500 }).catch(() => null)
    if (hasLrc(exact?.syncedLyrics)) return { text: exact.syncedLyrics, format: 'lrc', provider: 'LRCLIB' }
    const results = await request('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: q.title, artist_name: artist }), { signal }).catch(() => [])
    const matches = (Array.isArray(results) ? results : []).map(item => scoreCandidate(q, { provider: 'lrclib', id: String(item.id), title: item.trackName, artist: item.artistName, album: item.albumName, duration: item.duration, syncedLyrics: item.syncedLyrics })).filter(s => s.compatible && hasLrc(s.syncedLyrics)).sort((a, b) => b.score - a.score)
    return matches[0] ? { text: matches[0].syncedLyrics, format: 'lrc', provider: 'LRCLIB', matched: matches[0] } : null
  }
  async function cover(items, signal) {
    let best = null
    for (const item of items.slice(0, 4)) {
      try {
        let artwork = item.artwork
        if (!artwork && item.provider === 'netease') {
          const detail = await request('https://music.163.com/api/song/detail/?ids=' + encodeURIComponent(JSON.stringify([Number(item.id)])), { signal })
          artwork = detail.songs?.[0]?.album?.picUrl?.replace(/^http:/, 'https:') || ''
        }
        if (!artwork) continue
        const image = await fetcher(artwork, { signal })
        const type = image.headers.get('content-type') || ''
        if (!image.ok || !type.startsWith('image/')) continue
        const bytes = Buffer.from(await image.arrayBuffer())
        if (bytes.length > 6 * 1024 * 1024) continue
        const size = options.imageSize ? options.imageSize(bytes) : null
        if (size && (!size.width || !size.height)) continue
        const result = { artwork: `data:${type};base64,${bytes.toString('base64')}`, width: size?.width, height: size?.height, provider: { apple: 'Apple Music', itunes: 'Apple 公开目录', qq: 'QQ 音乐', netease: '网易云音乐' }[item.provider], matched: item }
        if (!size || Math.min(size.width, size.height) >= 800) return result
        if (!best || result.width > best.width) best = result
      } catch { if (signal.aborted) break }
    }
    return best
  }
  return {
    async lookup(kind, payload) {
      const { requestId, query, candidate, preferCandidate = false, playbackSource = '', lyricSource = 'auto', lyricPriority, motionOnly = false, preferWordTiming = false } = payload || {}
      if (typeof requestId !== 'string' || requestId.length > 180) throw new Error('invalid-request')
      if (kind === 'cancel') { jobs.get(requestId)?.stop.abort(); jobs.delete(requestId); return { ok: true } }
      if (!['cover', 'lyrics', 'search'].includes(kind) || !query || typeof query.title !== 'string' || query.title.length > 500 || String(query.artist || '').length > 500) throw new Error('invalid-query')
      if (query.catalogId !== undefined && (typeof query.catalogId !== 'string' || !/^\d{1,20}$/.test(query.catalogId))) throw new Error('invalid-catalog-id')
      if (!['auto','apple','qq','netease','amll','lrclib'].includes(lyricSource)) throw new Error('invalid-lyric-source')
      if (lyricPriority !== undefined && (!Array.isArray(lyricPriority) || lyricPriority.length !== 5 || new Set(lyricPriority).size !== 5 || lyricPriority.some(source => !['apple','qq','netease','amll','lrclib'].includes(source)))) throw new Error('invalid-lyric-priority')
      const selectedVersion = kind === 'lyrics' && preferCandidate === true && (candidate?.provider === 'apple' || catalogProviders.includes(candidate?.provider)) && typeof candidate.id === 'string' && /^[\w-]{1,80}$/.test(candidate.id) ? candidate : null
      const wordsPreferred = kind === 'lyrics' && preferWordTiming === true
      let lineFallback = null
      const preferred = result => {
        if (!result?.text) return null
        if (!wordsPreferred || hasWordTiming(result.text)) return result
        lineFallback ||= result
        return null
      }
      const fallbackPolicy = lyricSource !== 'auto' ? lyricSource : !playbackSource || /apple.*music/i.test(playbackSource) ? 'auto:apple' : /cloudmusic|netease/i.test(playbackSource) ? 'auto:netease' : 'auto:qq'
      const policy = lyricPriority ? `apple-first-v2:${lyricPriority.filter(provider => provider !== 'apple').join(',')}` : `apple-first-v2:${fallbackPolicy}`
      let job = jobs.get(requestId)
      if (!job) {
        const stop = new AbortController(), timer = setTimeout(() => stop.abort(), lyricPriority ? 45000 : 23000)
        setMaxListeners(32, stop.signal)
        job = { stop, timer, apple: new Map(), catalog: new Map(), candidates: new Map(), key: queryKey(query) }; jobs.set(requestId, job)
        stop.signal.addEventListener('abort', () => { clearTimeout(timer); jobs.delete(requestId) }, { once: true })
      }
      if (job.key !== queryKey(query)) throw new Error('query-changed')
      const signal = job.stop.signal
      const getCatalog = provider => {
        if (!job.catalog.has(provider)) {
          const result = catalog(query, provider, signal).catch(() => []).then(items => {
            job.candidates.set(provider, items)
            return items
          })
          job.catalog.set(provider, result)
        }
        return job.catalog.get(provider)
      }
      const collectCatalog = async () => {
        const lists = await Promise.all(catalogProviders.map(getCatalog))
        if (signal.aborted) throw new Error('cancelled')
        return lists.flat().sort((a, b) => b.score - a.score)
      }
      const getOfficial = (mode, choice) => {
        const wordTiming = mode === 'lyrics' && wordsPreferred
        const key = [mode, wordTiming ? 'word' : 'line', choice?.id].join(':')
        if (!job.apple.has(key)) {
          const appleQuery = mode === 'versions' ? { ...query, catalogId: undefined } : query
          job.apple.set(key, options.apple ? options.apple(appleQuery, signal, choice, wordTiming, mode).catch(() => ({ appleStatus: 'request-failed' })) : Promise.resolve({ appleStatus: 'not-connected' }))
        }
        return job.apple.get(key)
      }
      const boundedOfficial = async (mode, choice) => { let timer; try { return await Promise.race([getOfficial(mode, choice), new Promise(resolve => { timer = setTimeout(() => resolve({ appleStatus: 'request-timeout' }), 4500) })]) } finally { clearTimeout(timer) } }
      let publicFallback
      const publicLyrics = () => publicFallback ||= lrclib(query, signal).catch(() => null)
      if (kind === 'search') {
        const [items, official] = await Promise.all([collectCatalog(), boundedOfficial('versions')])
        const current = query.catalogId ? [scoreCandidate(query, { ...query, provider: 'apple', id: query.catalogId, artwork: '' })] : []
        return { candidates: [...new Map([...current, ...(official?.candidates || []), ...items].map(item => [`${item.provider}:${item.id}`, item])).values()] }
      }
      const official = kind === 'cover' ? await getOfficial('cover', candidate?.provider === 'apple' ? candidate : undefined) : await boundedOfficial('lyrics')
      if (signal.aborted) throw new Error('cancelled')
      if (kind === 'lyrics') {
        if (official?.text) return { ...official, lyricPolicy: policy }
        if (official?.appleStatus && !['no-lyrics', 'no-timed-lyrics', 'not-found', 'not-connected', 'subscription-required'].includes(official.appleStatus)) return { ...official, lyricPolicy: policy }
      }
      if (kind === 'cover' && motionOnly) return { video: official?.video || '', composerName: official?.composerName, provider: 'Apple Music', appleStatus: official?.appleStatus, candidates: official?.candidates || [], matched: official?.matched }
      if (kind === 'cover' && (official?.artworkUrl || official?.video)) {
        const image = official.artworkUrl ? await cover([{ ...official.matched, provider: 'apple', artwork: official.artworkUrl }], signal) : null
        if (image?.artwork || official.video) return { ...image, video: official.video, composerName: official.composerName, provider: 'Apple Music', appleStatus: official.appleStatus, candidates: official.candidates }
      }
      const candidateAllowed = !!lyricPriority || !['qq','netease'].includes(fallbackPolicy) || candidate?.provider === fallbackPolicy
      const compatible = items => {
        const verified = items.filter(item => item.compatible)
        const chosen = candidate && candidateAllowed && verified.find(item => item.provider === candidate.provider && item.id === candidate.id)
        return chosen ? [chosen, ...verified.filter(item => item !== chosen)] : verified
      }
      if (kind === 'cover') {
        const items = await collectCatalog()
        return { ...(await cover(compatible(items), signal)), candidates: [...(official?.candidates || []), ...items], appleStatus: official?.appleStatus }
      }
      const reply = result => ({ ...result, lyricPolicy: policy, candidates: [...(official?.candidates || []), ...[...job.candidates.values()].flat().sort((a, b) => b.score - a.score)], appleStatus: official?.appleStatus })
      const plain = async provider => {
        let firstLine = null
        for (const item of compatible(await getCatalog(provider)).slice(0, 2)) {
          const result = await lrc(item, signal, wordsPreferred).catch(() => null)
          if (signal.aborted) throw new Error('cancelled')
          if (result && (!wordsPreferred || hasWordTiming(result.text))) return result
          firstLine ||= result
        }
        return firstLine
      }
      const databaseLyrics = async () => {
        let exactLine
        if (query.catalogId) {
          const exact = scoreCandidate(query, { ...query, provider: 'itunes', id: query.catalogId, artwork: '' })
          const result = await amll(exact, signal)
          if (signal.aborted || result && (!wordsPreferred || hasWordTiming(result.text))) return result
          exactLine = result
        }
        const selected = compatible(await collectCatalog()).filter(item => item.provider !== 'itunes' || item.id !== query.catalogId)
        const best = selected.filter((item, i) => selected.slice(0, i).filter(other => other.provider === item.provider).length < 2).slice(0, 5)
        const results = (await Promise.allSettled(best.map(item => amll(item, signal))))
          .flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : [])
        return (wordsPreferred ? results.find(result => hasWordTiming(result.text)) : results[0]) || exactLine || results[0]
      }
      if (selectedVersion) {
        let result
        if (selectedVersion.provider === 'apple') {
          const chosen = await boundedOfficial('lyrics', selectedVersion)
          if (chosen?.text && chosen.matched?.id === selectedVersion.id) result = chosen
        } else {
          const version = (await getCatalog(selectedVersion.provider)).find(item => item.id === selectedVersion.id)
          if (version) {
            if (version.provider !== 'itunes') result = await lrc(version, signal, wordsPreferred).catch(() => null)
            if ((!result || wordsPreferred && !hasWordTiming(result.text)) && !signal.aborted) {
              const timed = await amll(version, signal)
              if (!result || timed && hasWordTiming(timed.text)) result = timed
            }
          }
        }
        if (signal.aborted) throw new Error('cancelled')
        if (result) return reply({ ...result, selectedVersion: true })
      }
      if (lyricPriority) {
        for (const provider of lyricPriority) {
          let result
          if (provider === 'apple') continue
          if (provider === 'lrclib') result = await publicLyrics()
          else if (provider === 'amll') result = await databaseLyrics()
          else result = await plain(provider)
          if (signal.aborted) throw new Error('cancelled')
          if (preferred(result)) return reply(result)
        }
        return reply(lineFallback)
      }
      if (fallbackPolicy === 'lrclib') { const result = await publicLyrics(); if (preferred(result)) return reply(result) }
      if (fallbackPolicy === 'amll' || fallbackPolicy === 'auto:apple') { const result = await databaseLyrics(); if (preferred(result)) return reply(result) }
      const order = fallbackPolicy === 'auto:netease' || fallbackPolicy === 'netease' ? ['netease','qq'] : ['qq','netease']
      for (const provider of order) { const result = await plain(provider); if (preferred(result)) return reply(result) }
      if (fallbackPolicy !== 'auto:apple' && fallbackPolicy !== 'amll') { const result = await databaseLyrics(); if (preferred(result)) return reply(result) }
      return reply(lineFallback || await publicLyrics())
    },
    close() { for (const job of jobs.values()) { clearTimeout(job.timer); job.stop.abort() }; jobs.clear() },
  }
}
module.exports.cleanArtist = cleanArtist
module.exports.scoreCandidate = scoreCandidate
module.exports.hasTimedSentences = hasTimedSentences
