const test = require('node:test')
const assert = require('node:assert/strict')
const createAssets = require('../electron/media-assets.cjs')
const { cleanArtist, scoreCandidate } = createAssets
const query = { title: 'Fixture Song', artist: 'Fixture Artist', album: 'Fixture Album', duration: 180 }
const json = value => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })
const qqSearch = () => json({ code: 0, search: { code: 0, data: { body: { song: { list: [{ mid: 'qq-fixture', name: query.title, singer: [{ name: query.artist }], album: { name: query.album }, interval: 180 }] } } } } })
const qqSearchParams = url => JSON.parse(new URL(url).searchParams.get('data')).search.param
function fixture(overrides = {}) {
  const calls = []
  const fetcher = async (url, options) => {
    calls.push(String(url))
    if (options.signal?.aborted) throw new Error('aborted')
    if (overrides.fetch) { const value = await overrides.fetch(String(url), options); if (value) return value }
    if (url.includes('itunes.apple.com/search')) return json({ results: [{ trackId: 123, trackName: query.title, artistName: query.artist, collectionName: query.album, trackTimeMillis: 180000, artworkUrl100: 'https://artwork.invalid/100x100bb.jpg' }] })
    if (url.includes('/api/search/get/web')) return json({ result: { songs: [{ id: 456, name: query.title, artists: [{ name: query.artist }], album: { name: query.album }, duration: 180000 }] } })
    if (url.includes('/client_search_cp')) return json({ data: { song: { list: [] } } })
    if (url.includes('artwork.invalid')) return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } })
    if (url.includes('/api/song/lyric')) return json({ lrc: { lyric: '[00:01.00]line' } })
    if (url.includes('lrclib.net/api/get')) return json({ syncedLyrics: '[00:01.00]fallback' })
    return new Response('', { status: 404 })
  }
  return { service: createAssets(fetcher), calls }
}
test('cleans channel taglines before matching and rejects a different recording', () => {
  assert.equal(cleanArtist('Charli xcx — Music, Fashion, Film'), 'Charli xcx')
  assert.equal(cleanArtist('Artist - Topic'), 'Artist')
  assert.equal(scoreCandidate(query, { ...query, title: 'Fixture Song (Live)' }).compatible, false)
  assert.equal(scoreCandidate(query, { ...query, artist: 'Different Singer' }).compatible, false)
  assert.equal(scoreCandidate(query, { ...query, duration: 230 }).compatible, false)
  assert.equal(scoreCandidate(query, { ...query }).compatible, true)
})
test('cover and lyrics share searches and resolve even when TTML is missing', async () => {
  const { service, calls } = fixture()
  try {
    const [cover, lyrics] = await Promise.all(['cover', 'lyrics'].map(kind => service.lookup(kind, { requestId: 'song-a', query })))
    assert.match(cover.artwork, /^data:image\/jpeg;base64,/)
    assert.equal(lyrics.provider, '网易云音乐')
    assert.equal(calls.filter(url => url.includes('itunes.apple.com/search')).length, 1)
    assert.equal(calls.filter(url => url.includes('/api/search/get/web')).length, 1)
    assert.ok(calls.some(url => url.endsWith('1200x1200bb.jpg')), 'Both dimensions request high resolution')
  } finally { service.close() }
})
test('a verified AMLL match takes priority over ordinary LRC', async () => {
  const { service } = fixture({ fetch: async url => url.includes('/am-lyrics/123.ttml') ? new Response('<tt xmlns="http://www.w3.org/ns/ttml"><body><p begin="1s" end="2s"><span begin="1s" end="2s">Word</span></p></body></tt>') : null })
  try {
    const result = await service.lookup('lyrics', { requestId: 'word-song', query })
    assert.equal(result.provider, 'AMLL TTML DB'); assert.equal(result.format, 'ttml')
  } finally { service.close() }
})
test('failed exact LRCLIB lookup searches normalized metadata instead', async () => {
  const { service } = fixture({ fetch: async url => {
    if (url.includes('itunes.apple.com/search') || url.includes('/api/search/get/web') || url.includes('/client_search_cp') || url.includes('lrclib.net/api/get')) return new Response('', { status: 404 })
    if (url.includes('lrclib.net/api/search')) return json([{ id: 1, trackName: query.title, artistName: query.artist, albumName: query.album, duration: 180, syncedLyrics: '[00:02.00]found' }])
  } })
  try {
    const result = await service.lookup('lyrics', { requestId: 'fallback-song', query })
    assert.equal(result.provider, 'LRCLIB'); assert.match(result.text, /found/)
  } finally { service.close() }
})
test('cancelling an old song aborts its outstanding requests', async () => {
  let aborted = 0
  const service = createAssets((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { aborted++; reject(new Error('cancelled')) }, { once: true })
  }))
  try {
    const pending = service.lookup('cover', { requestId: 'old-song', query })
    await new Promise(resolve => setImmediate(resolve))
    await service.lookup('cancel', { requestId: 'old-song' })
    await assert.rejects(pending, /cancelled/)
    assert.equal(aborted, 3)
  } finally { service.close() }
})

test('authorized Apple TTML and motion artwork take priority over community resources', async () => {
  const service = createAssets(async () => new Response('', { status: 404 }), { apple: async () => ({ provider: 'Apple Music', text: '<tt><body><p>Official</p></body></tt>', format: 'ttml', video: 'https://mvod.itunes.apple.com/motion.m3u8', appleStatus: 'ready', candidates: [] }) })
  try {
    const [lyrics, cover] = await Promise.all(['lyrics', 'cover'].map(kind => service.lookup(kind, { requestId: 'official', query })))
    assert.equal(lyrics.provider, 'Apple Music'); assert.match(lyrics.text, /Official/)
    assert.equal(cover.video, 'https://mvod.itunes.apple.com/motion.m3u8')
  } finally { service.close() }
})

test('decoded thumbnail dimensions cannot masquerade as a high resolution cover', async () => {
  const service = createAssets(async url => {
    if (url.includes('itunes.apple.com/search')) return json({ results: [1, 2].map(id => ({ trackId: id, trackName: query.title, artistName: query.artist, collectionName: query.album, trackTimeMillis: 180000, artworkUrl100: `https://artwork.invalid/${id}/100x100bb.jpg` })) })
    if (url.includes('artwork.invalid')) return new Response(new Uint8Array([url.includes('/1/') ? 1 : 2]), { headers: { 'content-type': 'image/jpeg' } })
    return new Response('', { status: 404 })
  }, { imageSize: bytes => ({ width: bytes[0] === 1 ? 100 : 1200, height: bytes[0] === 1 ? 100 : 1200 }) })
  try {
    const result = await service.lookup('cover', { requestId: 'decoded-size', query })
    assert.equal(result.matched.id, '2'); assert.equal(result.width, 1200)
  } finally { service.close() }
})

test('Apple lyrics are first for every playback app and the chosen fallback applies when Apple is unavailable', async () => {
  let appleCalls = 0, officialAvailable = true
  const service = createAssets(async url => {
    if (url.includes('itunes.apple.com')) return json({ results: [] })
    if (url.includes('/client_search_cp')) return json({ data: { song: { list: [{ songmid: 'qq-id', songname: query.title, singer: [{ name: query.artist }], albumname: query.album, interval: 180 }] } } })
    if (url.includes('/api/search/get/web')) return json({ result: { songs: [{ id: 456, name: query.title, artists: [{ name: query.artist }], album: { name: query.album }, duration: 180000 }] } })
    if (url.includes('fcg_query_lyric_new')) return json({ lyric: '[00:01]QQ优先' })
    if (url.includes('/api/song/lyric')) return json({ lrc: { lyric: '[00:01]网易云备选' } })
    return new Response('', { status: 404 })
  }, { apple: async () => { appleCalls++; return officialAvailable ? { text: '<tt><body><p begin="0s">Apple</p></body></tt>', provider: 'Apple Music' } : { appleStatus: 'no-lyrics' } } })
  try {
    const result = await service.lookup('lyrics', { requestId: 'spotify-policy', query, playbackSource: 'Spotify.exe', lyricSource: 'auto' })
    assert.equal(result.provider, 'Apple Music'); assert.equal(appleCalls, 1)
    assert.equal(result.lyricPolicy, 'apple-first-v2:auto:qq')
    for (const source of ['QQMusic.exe', 'cloudmusic.exe']) {
      const other = await service.lookup('lyrics', { requestId: source, query, playbackSource: source, lyricSource: 'auto' })
      assert.equal(other.provider, 'Apple Music')
    }
    officialAvailable = false
    const switched = await service.lookup('lyrics', { requestId: 'switched-policy', query, playbackSource: 'Spotify.exe', lyricSource: 'netease', candidate: { provider: 'qq', id: 'qq-id' } })
    assert.equal(switched.provider, '网易云音乐', 'A selection from a different provider cannot override the new manual source')
  } finally { service.close() }
})

test('Apple overrides a fallback preference and legacy motion-only callers can retain their poster', async () => {
  let appleCalls = 0
  const service = createAssets(async url => {
    if (url.includes('/api/search/get/web')) return json({ result: { songs: [{ id: 456, name: query.title, artists: [{ name: query.artist }], album: { name: query.album }, duration: 180000 }] } })
    if (url.includes('/api/song/lyric')) return json({ lrc: { lyric: '[00:01]网易云选择' } })
    return new Response('', { status: 404 })
  }, { apple: async () => { appleCalls++; return { text: '<tt><body><p begin="0s">Apple</p></body></tt>', provider: 'Apple Music', video: 'https://mvod.itunes.apple.com/motion.m3u8', artworkUrl: 'https://artwork.invalid/image.jpg' } } })
  try {
    const payload = { requestId: 'manual-netease', query, playbackSource: 'AppleMusic', lyricSource: 'netease' }
    const lyrics = await service.lookup('lyrics', payload)
    assert.equal(lyrics.provider, 'Apple Music'); assert.equal(appleCalls, 1)
    const motion = await service.lookup('cover', { ...payload, motionOnly: true })
    assert.equal(motion.video, 'https://mvod.itunes.apple.com/motion.m3u8')
    assert.equal(motion.artwork, undefined); assert.equal(appleCalls, 2)
  } finally { service.close() }
})

test('shipping native scripts contain no window-activation or UI-invocation fallback', () => {
  const fs = require('node:fs'), path = require('node:path')
  for (const name of ['media-session.ps1','apple-background-seek.ps1']) {
    const script = fs.readFileSync(path.join(__dirname, '../electron', name), 'utf8')
    assert.doesNotMatch(script, /SetForegroundWindow|BringWindowToTop|SendInput|SetCursorPos|ShowWindow|InvokePattern|TogglePattern|SetFocus/)
  }
})

test('an unavailable preferred Apple source falls back automatically and NetEase auto still uses NetEase first', async () => {
  let publicCalls = 0
  const service = createAssets(async url => {
    publicCalls++
    if (url.includes('/api/search/get/web')) return json({ result: { songs: [{ id: 456, name: query.title, artists: [{ name: query.artist }], album: { name: query.album }, duration: 180000 }] } })
    if (url.includes('/api/song/lyric')) return json({ lrc: { lyric: '[00:01]网易云优先' } })
    return new Response('', { status: 404 })
  }, { apple: async () => ({ appleStatus: 'not-connected' }) })
  try {
    const manual = await service.lookup('lyrics', { requestId: 'apple-only', query, lyricSource: 'apple', playbackSource: 'Spotify' })
    assert.equal(manual.provider, '网易云音乐'); assert.ok(publicCalls > 0)
    const automatic = await service.lookup('lyrics', { requestId: 'native-netease', query, lyricSource: 'auto', playbackSource: 'cloudmusic.exe' })
    assert.equal(automatic.provider, '网易云音乐'); assert.equal(automatic.lyricPolicy, 'apple-first-v2:auto:netease')
  } finally { service.close() }
})

test('missing Apple lyrics and an empty QQ placeholder continue to the next available provider', async () => {
  const service = createAssets(async url => {
    if (url.includes('itunes.apple.com/search')) return json({ results: [] })
    if (url.includes('/client_search_cp')) return json({ data: { song: { list: [{ songmid: 'qq-id', songname: query.title, singer: [{ name: query.artist }], albumname: query.album, interval: 180 }] } } })
    if (url.includes('/api/search/get/web')) return json({ result: { songs: [{ id: 456, name: query.title, artists: [{ name: query.artist }], album: { name: query.album }, duration: 180000 }] } })
    if (url.includes('fcg_query_lyric_new')) return json({ lyric: '[00:00.00]暂无歌词' })
    if (url.includes('/api/song/lyric')) return json({ lrc: { lyric: '[00:01.00]其他来源的完整歌词' } })
    return new Response('', { status: 404 })
  }, { apple: async () => ({ appleStatus: 'no-lyrics' }) })
  try {
    const result = await service.lookup('lyrics', { requestId: 'missing-apple-next-provider', query, playbackSource: 'Apple Music', lyricPriority: ['apple','amll','qq','netease','lrclib'] })
    assert.equal(result.provider,'网易云音乐'); assert.equal(result.appleStatus,'no-lyrics'); assert.match(result.text,/其他来源/)
  } finally { service.close() }
})

test('the built-in player can select QQ through its current web search without waiting on other catalogs', async () => {
  const calls = []
  const service = createAssets(async url => {
    calls.push(url)
    if (url.includes('musicu.fcg')) {
      assert.deepEqual(qqSearchParams(url), { query: `${query.title} ${query.artist}`, search_type: 0, page_num: 1, num_per_page: 12 })
      return qqSearch()
    }
    if (url.includes('songmid=qq-fixture')) return json({ lyric: '[00:01]The selected source' })
    return new Response('', { status: 500 })
  }, { apple: async () => ({ appleStatus: 'no-lyrics' }) })
  try {
    const result = await service.lookup('lyrics', { requestId: 'internal-qq', query: { ...query, catalogId: '123' }, playbackSource: 'Apple Music · MiviPlayer', lyricPriority: ['qq','apple','amll','netease','lrclib'] })
    assert.equal(result.provider, 'QQ 音乐')
    assert.equal(calls.length, 2)
    assert.ok(!calls.some(url => url.includes('/client_search_cp')))
  } finally { service.close() }
})

test('a selected fallback recording is used only when Apple has no lyrics', async () => {
  let appleCalls = 0, appleAvailable = false
  const service = createAssets(async url => {
    if (url.includes('musicu.fcg')) return qqSearch()
    if (url.includes('songmid=qq-fixture')) return json({ lyric: '[00:01]The chosen QQ recording' })
    return new Response('', { status: 404 })
  }, { apple: async () => { appleCalls++; return appleAvailable ? { text: '[00:01]Apple fallback', provider: 'Apple Music' } : { appleStatus: 'no-lyrics' } } })
  try {
    const payload = { query: { ...query, catalogId: '123' }, lyricPriority: ['apple','amll','qq','netease','lrclib'], candidate: { provider: 'qq', id: 'qq-fixture' } }
    const selected = await service.lookup('lyrics', { ...payload, requestId: 'selected-recording', preferCandidate: true })
    assert.equal(selected.provider, 'QQ 音乐')
    assert.equal(selected.selectedVersion, true)
    assert.equal(appleCalls, 1)
    appleAvailable = true
    const ordinary = await service.lookup('lyrics', { ...payload, requestId: 'ordinary-recording' })
    assert.equal(ordinary.provider, 'Apple Music')
    assert.equal(appleCalls, 2)
    const unavailable = await service.lookup('lyrics', { ...payload, requestId: 'unverified-recording', preferCandidate: true, candidate: { provider: 'qq', id: 'unverified' } })
    assert.equal(unavailable.provider, 'Apple Music')
    assert.equal(unavailable.selectedVersion, undefined)
  } finally { service.close() }
})

test('Apple Music tracks with no official lyrics can find AMLL by their catalog ID even with public searches down', async () => {
  const calls = []
  const service = createAssets(async url => {
    calls.push(url)
    if (url.endsWith('/am-lyrics/987.ttml')) return new Response('<tt><body><p begin="1s">Exact recording fixture</p></body></tt>')
    return new Response('', { status: 503 })
  }, { apple: async () => ({ appleStatus: 'no-lyrics' }) })
  try {
    const result = await service.lookup('lyrics', { requestId: 'internal-amll', query: { ...query, catalogId: '987' }, playbackSource: 'Apple Music · MiviPlayer', lyricPriority: ['apple','amll','qq','netease','lrclib'] })
    assert.equal(result.appleStatus, 'no-lyrics')
    assert.equal(result.provider, 'AMLL TTML DB')
    assert.equal(result.matched.id, '987')
    assert.ok(calls.every(url => url.endsWith('/am-lyrics/987.ttml')))
  } finally { service.close() }
})

test('switching sources retries a failed catalog and can search by title while still verifying the recording', async () => {
  let qqAvailable = false
  const searches = []
  const service = createAssets(async url => {
    if (url.includes('musicu.fcg')) {
      if (!qqAvailable) return new Response('', { status: 503 })
      const term = qqSearchParams(url).query
      searches.push(term)
      if (term === query.title) return qqSearch()
      return json({ code: 0, search: { code: 0, data: { body: { song: { list: [] } } } } })
    }
    if (url.includes('/api/search/get/web')) return json({ result: { songs: [{ id: 456, name: query.title, artists: [{ name: query.artist }], duration: 180000 }] } })
    if (url.includes('/api/song/lyric')) return json({ lrc: { lyric: '[00:01]Fallback fixture' } })
    if (url.includes('songmid=qq-fixture')) return json({ lyric: '[00:01]Recovered fixture' })
    return new Response('', { status: 503 })
  })
  try {
    const payload = { query, playbackSource: 'Apple Music · MiviPlayer', lyricPriority: ['qq','netease','apple','amll','lrclib'] }
    const first = await service.lookup('lyrics', { ...payload, requestId: 'qq-unavailable' })
    assert.equal(first.provider, '网易云音乐')
    qqAvailable = true
    const second = await service.lookup('lyrics', { ...payload, requestId: 'qq-recovered' })
    assert.equal(second.provider, 'QQ 音乐')
    assert.deepEqual(searches, [`${query.title} ${query.artist}`, query.title])
  } finally { service.close() }
})

test('traditional artist names and synonymous live tags match the actual live recording', () => {
  const live = { title: '秋天蒙太奇 - 時間的歌巡迴演唱會 Live', artist: '陳綺貞', album: '時間的歌巡迴演唱會現場錄音', duration: 204.4 }
  assert.equal(scoreCandidate(live, { title: '秋天蒙太奇 (Live)', artist: '陈绮贞', album: '时间的歌巡回演唱会现场录音', duration: 204 }).compatible, true)
  assert.equal(scoreCandidate(live, { title: '秋天蒙太奇', artist: '陈绮贞', album: '太阳', duration: 253 }).compatible, false)
})

test('Apple leads any saved order and cover lookup remains independent', async () => {
  const service = createAssets(async url => {
    if (url.includes('itunes.apple.com/search')) return json({ results: [] })
    if (url.includes('/client_search_cp')) return json({ data: { song: { list: [{ songmid: 'qq-id', songname: query.title, singer: [{ name: query.artist }], albumname: query.album, interval: 180 }] } } })
    if (url.includes('/api/search/get/web')) return json({ result: { songs: [{ id: 456, name: query.title, artists: [{ name: query.artist }], album: { name: query.album }, duration: 180000 }] } })
    if (url.includes('fcg_query_lyric_new')) return json({ lyric: '[00:01]QQ' })
    if (url.includes('/api/song/lyric')) return json({ lrc: { lyric: '[00:01]NetEase' } })
    if (url.endsWith('.ttml')) return new Response('<tt><body><p begin="1s" end="2s">AMLL</p></body></tt>')
    if (url.includes('lrclib.net/api/get')) return json({ syncedLyrics: '[00:01]LRCLIB' })
    return new Response('', { status: 404 })
  }, { apple: async () => ({ text: '[00:01]Apple', provider: 'Apple Music', video: 'https://mvod.itunes.apple.com/motion.m3u8' }) })
  const providers = { apple: 'Apple Music', qq: 'QQ 音乐', netease: '网易云音乐', amll: 'AMLL TTML DB', lrclib: 'LRCLIB' }
  try {
    for (const first of Object.keys(providers)) {
      const lyricPriority = [first, ...Object.keys(providers).filter(source => source !== first)]
      const payload = { requestId: `ordered-${first}`, query, lyricPriority, candidate: { provider: 'qq', id: 'qq-id' } }
      const result = await service.lookup('lyrics', payload)
      assert.equal(result.provider, 'Apple Music')
      assert.equal(result.lyricPolicy, `apple-first-v2:${lyricPriority.filter(source => source !== 'apple').join(',')}`)
      const cover = await service.lookup('cover', payload)
      assert.equal(cover.provider, 'Apple Music'); assert.match(cover.video, /motion/)
    }
  } finally { service.close() }
})

test('missing and failed lyric providers fall through in order without a lower provider winning early', async () => {
  const attempts = []
  const service = createAssets(async url => {
    if (url.includes('/api/search/get/web')) return json({ result: { songs: [{ id: 456, name: query.title, artists: [{ name: query.artist }], album: { name: query.album }, duration: 180000 }] } })
    if (url.includes('/client_search_cp')) return json({ data: { song: { list: [{ songmid: 'qq-id', songname: query.title, singer: [{ name: query.artist }], albumname: query.album, interval: 180 }] } } })
    if (url.includes('/api/song/lyric')) { attempts.push('netease'); return json({ lrc: {} }) }
    if (url.includes('fcg_query_lyric_new')) { attempts.push('qq'); throw new Error('network failure') }
    if (url.includes('lrclib.net')) { attempts.push('lrclib'); return json({ syncedLyrics: '[00:01]Later public lyrics' }) }
    return new Response('', { status: 404 })
  }, { apple: async () => { attempts.push('apple'); return { appleStatus: 'no-lyrics' } } })
  try {
    const result = await service.lookup('lyrics', { requestId: 'ordered-failure', query, lyricPriority: ['netease', 'qq', 'apple', 'lrclib', 'amll'] })
    assert.equal(result.provider, 'LRCLIB')
    assert.deepEqual(attempts, ['apple', 'netease', 'qq', 'lrclib'])
    await assert.rejects(service.lookup('lyrics', { requestId: 'invalid-order', query, lyricPriority: ['apple', 'apple', 'qq', 'netease', 'lrclib'] }), /invalid-lyric-priority/)
  } finally { service.close() }
})

test('lyrics replies contain only original text when providers include auxiliary language data', async () => {
  const { service, calls } = fixture({ fetch: async url => {
    if (url.includes('/client_search_cp')) return json({ data: { song: { list: [{ songmid: 'qq-id', songname: query.title, singer: [{ name: query.artist }], albumname: query.album, interval: 180 }] } } })
    if (url.includes('/api/song/lyric')) return json({ lrc: { lyric: '[00:01]Original NetEase' }, tlyric: { lyric: '[00:01]Must not return' } })
    if (url.includes('fcg_query_lyric_new')) return json({ lyric: '[00:01]Original QQ', trans: '[00:01]Must not return' })
  } })
  try {
    for (const first of ['qq', 'netease']) {
      const result = await service.lookup('lyrics', { requestId: `original-${first}`, query, lyricPriority: [first, ...['apple', 'amll', 'qq', 'netease', 'lrclib'].filter(source => source !== first)] })
      assert.match(result.text, /Original/)
      assert.equal(Object.hasOwn(result, 'translation'), false)
      assert.equal(JSON.stringify(result).includes('Must not return'), false)
    }
    const endpoint = new URL(calls.find(url => url.includes('/api/song/lyric')))
    assert.equal(endpoint.searchParams.has('tv'), false)
    assert.equal(endpoint.searchParams.has('kv'), false)
  } finally { service.close() }
})

test('Apple line lyrics stop the search even when word timing is requested', async () => {
  const wordLyrics = '<tt><body><p begin="1s" end="4s"><span begin="0s" end="300ms">go</span> <span begin="300ms" end="3s">slow</span></p></body></tt>'
  const lineLyrics = '<tt xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Line"><body><p begin="1s" end="4s">go slow</p></body></tt>'
  const calls = []
  let appleAvailable = true
  const service = createAssets(async url => {
    calls.push(url)
    return url.endsWith('/am-lyrics/123.ttml') ? new Response(wordLyrics) : new Response('', { status: 404 })
  }, { apple: async () => appleAvailable ? { text: lineLyrics, provider: 'Apple Music', appleStatus: 'ready' } : { appleStatus: 'no-lyrics' } })
  try {
    const payload = { query: { ...query, catalogId: '123' }, lyricPriority: ['apple', 'amll', 'qq', 'netease', 'lrclib'] }
    const result = await service.lookup('lyrics', { ...payload, requestId: 'prefer-real-cues', preferWordTiming: true })
    assert.equal(result.provider, 'Apple Music')
    assert.equal(result.text, lineLyrics)
    assert.deepEqual(calls, [])
    assert.equal((await service.lookup('lyrics', { ...payload, requestId: 'preserve-order' })).text, lineLyrics)
    appleAvailable = false
    const fallback = await service.lookup('lyrics', { ...payload, requestId: 'exact-fallback', preferWordTiming: true })
    assert.equal(fallback.text, wordLyrics)
    assert.ok(calls.every(url => url.endsWith('/am-lyrics/123.ttml')))
  } finally { service.close() }
})

test('NetEase word metadata becomes relative TTML with its original unequal intervals and rests', async () => {
  const { service, calls } = fixture({ fetch: async url => {
    if (url.includes('/api/song/lyric/v1?')) return json({ yrc: { lyric: '[1000,3500](1000,250,0)行(1700,1900,0)进 & 停' }, lrc: { lyric: '[00:01]Fallback line' } })
  } })
  try {
    const result = await service.lookup('lyrics', { requestId: 'netease-real-cues', query, preferWordTiming: true, lyricPriority: ['netease','apple','amll','qq','lrclib'] })
    assert.equal(result.provider, '网易云音乐')
    assert.equal(result.format, 'ttml')
    assert.match(result.text, /<p begin="1000ms" end="4500ms"><span begin="0ms" end="250ms">行<\/span><span begin="700ms" end="2600ms">进 &amp; 停<\/span>/)
    const endpoint = new URL(calls.find(url => url.includes('/api/song/lyric/v1?')))
    assert.equal(endpoint.searchParams.get('yv'), '-1')
    assert.equal(endpoint.searchParams.has('ytv'), false)
  } finally { service.close() }
})

test('the production lyrics lookup forwards the timing preference and keeps line and word requests distinct', async t => {
  const calls = []
  const line = '<tt><body><p begin="1s" end="3s">One step</p></body></tt>'
  const word = '<tt><body><p begin="1s" end="3s"><span begin="1s" end="1.4s">One</span> <span begin="2s" end="3s">step</span></p></body></tt>'
  const service = createAssets(async () => new Response('', { status: 404 }), {
    apple: async (query, _signal, _chosen, preferWords, mode) => {
      calls.push({ id: query.catalogId, preferWords, mode })
      return { provider: 'Apple Music', text: preferWords ? word : line }
    },
  })
  t.after(() => service.close())
  const payload = { requestId: 'same-song', query: { ...query, catalogId: '123' } }
  assert.equal((await service.lookup('lyrics', payload)).text, line)
  assert.equal((await service.lookup('lyrics', { ...payload, preferWordTiming: true })).text, word)
  assert.deepEqual(calls, [
    { id: '123', preferWords: false, mode: 'lyrics' },
    { id: '123', preferWords: true, mode: 'lyrics' },
  ])
})
