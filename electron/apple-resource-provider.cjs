const { scoreCandidate, cleanArtist, hasTimedSentences } = require('./media-assets.cjs')
const { hasWordTiming } = require('./lyric-timing.cjs')
const artworkURL = artwork => {
  if (typeof artwork?.url !== 'string') return ''
  const longest = Math.max(Number(artwork.width) || 0, Number(artwork.height) || 0)
  const width = longest && artwork.width > 0 && artwork.height > 0 ? Math.max(1, Math.round(1200 * artwork.width / longest)) : 1200
  const height = longest && artwork.width > 0 && artwork.height > 0 ? Math.max(1, Math.round(1200 * artwork.height / longest)) : 1200
  return artwork.url.replace(/\{w\}/g, String(width)).replace(/\{h\}/g, String(height)).replace(/\{f\}/g, 'jpg').replace(/\{c\}/g, 'bb')
}
const hasTimedLyrics = text => typeof text === 'string' && !/itunes:timing\s*=\s*["'](?:None|Untimed)["']/i.test(text) && hasTimedSentences(text)
function motionURL(editorial) {
  for (const key of ['motionSquareVideo1x1', 'motionDetailSquare', 'motionSquareVideo', 'motionDetailTall']) {
    const item = editorial?.[key]
    const value = typeof item?.video === 'string' ? item.video : item?.video?.url || item?.url
    if (typeof value === 'string' && value.startsWith('https://')) return value
  }
  return ''
}
module.exports = function createAppleResourceProvider(account) {
  let storefront = '', generation
  return async (query, signal, chosen, preferWordTiming = false, mode = 'all') => {
    const state = await account.status()
    if (!state.authorized) return { appleStatus: 'not-connected' }
    if (generation !== state.generation) { storefront = ''; generation = state.generation }
    if (state.subscription === false) return { appleStatus: 'subscription-required' }
    const read = async (url, options) => { if (signal.aborted) throw new Error('cancelled'); const result = await account.api(url, options); if (signal.aborted) throw new Error('cancelled'); return result }
    try {
      // Storefront comes from the authorized account, never from UI language.
      if (!storefront) { const data = await read('/v1/me/storefront'); storefront = data?.data?.[0]?.id || '' }
      if (!/^[a-z]{2}$/.test(storefront)) return { appleStatus: 'storefront-unavailable' }
      const root = `/v1/catalog/${storefront}`
      const exact = typeof query.catalogId === 'string' && /^\d{1,20}$/.test(query.catalogId) && (chosen?.provider !== 'apple' || chosen.id === query.catalogId) ? query.catalogId : ''
      const result = exact ? null : await read(`${root}/search`, { term: `${query.title} ${cleanArtist(query.artist)}`, types: 'songs', limit: 25 })
      const candidates = exact ? [scoreCandidate(query, { ...query, provider: 'apple', id: exact, artwork: '' })] : (result?.results?.songs?.data || []).map(song => {
        const a = song.attributes || {}
        const genre = Array.isArray(a.genreNames) ? a.genreNames.filter(name => typeof name === 'string' && name !== 'Music').join(' / ') : undefined
        return scoreCandidate(query, { provider: 'apple', id: song.id, title: a.name || '', artist: a.artistName || '', album: a.albumName || '', genre, duration: (a.durationInMillis || 0) / 1000, artwork: artworkURL(a.artwork) })
      }).sort((a, b) => b.score - a.score)
      const matched = exact ? candidates[0] : chosen?.provider === 'apple' ? candidates.find(item => item.id === chosen.id) : candidates.find(item => item.compatible)
      if (!matched) return { appleStatus: 'not-found', candidates }
      if (mode === 'versions') return { candidates }
      const lyricResult = async (task, word = '') => {
        if (word) return { appleStatus: 'ready', text: word, format: 'ttml' }
        const reply = await task
        if (reply.error) {
          const status = String(reply.error.message || 'request-failed')
          return { appleStatus: /^(?:not-found|(?:HTTP\s+)?404)$/.test(status) ? 'no-lyrics' : status, text: '', format: 'ttml' }
        }
        const ttml = reply.data?.data?.[0]?.attributes?.ttml || ''
        const hasLyrics = typeof ttml === 'string' && hasTimedSentences(ttml, true)
        return { appleStatus: hasLyrics ? 'ready' : 'no-lyrics', text: hasLyrics ? ttml : '', format: 'ttml' }
      }
      const lyricsTask = mode === 'cover' ? null : read(`${root}/songs/${matched.id}/lyrics`).then(data => ({ data }), error => ({ error }))
      const base = { provider: 'Apple Music', matched, candidates, storefront }
      const wordTask = lyricsTask && preferWordTiming ? (async () => {
        let timeout
        try {
          const result = await Promise.race([
            read(`${root}/songs/${matched.id}/syllable-lyrics`).catch(() => null),
            new Promise(resolve => { timeout = setTimeout(() => resolve(null), 3200) }),
          ])
          const text = result?.data?.[0]?.attributes?.ttml
          return hasTimedLyrics(text) && hasWordTiming(text) ? text : ''
        } finally { clearTimeout(timeout) }
      })() : Promise.resolve('')
      if (mode === 'lyrics') return { ...base, ...await lyricResult(lyricsTask, await wordTask) }
      const song = (await read(`${root}/songs/${matched.id}`, { extend: 'editorialVideo' }).catch(()=>null))?.data?.[0]
      let albumId = song?.relationships?.albums?.data?.[0]?.id
      if(!albumId)try{const url=new URL(song?.attributes?.url);if(url.hostname==='music.apple.com')albumId=url.pathname.match(/\/album\/(?:[^/]+\/)?(\d+)(?:\/|$)/)?.[1]}catch{}
      const [albumResult, wordResult] = await Promise.allSettled([
        albumId ? read(`${root}/albums/${albumId}`, { extend: 'editorialVideo' }) : Promise.resolve(null),
        wordTask,
      ])
      const album = albumResult.status === 'fulfilled' ? albumResult.value?.data?.[0] : null
      if (signal.aborted) throw new Error('cancelled')
      const lyrics = lyricsTask ? await lyricResult(lyricsTask, wordResult.status === 'fulfilled' ? wordResult.value : '') : {}
      return {
        ...base, ...lyrics,
        composerName: song?.attributes?.composerName || '',
        artworkUrl: artworkURL(album?.attributes?.artwork || song?.attributes?.artwork) || matched.artwork,
        video: motionURL(album?.attributes?.editorialVideo) || motionURL(song?.attributes?.editorialVideo),
        storefront,
      }
    } catch (error) { return { appleStatus: error.message || 'request-failed' } }
  }
}
module.exports.artworkURL = artworkURL
module.exports.motionURL = motionURL
module.exports.hasTimedLyrics = hasTimedLyrics
