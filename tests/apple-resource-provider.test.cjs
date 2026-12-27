const test = require('node:test')
const assert = require('node:assert/strict')
const createProvider = require('../electron/apple-resource-provider.cjs')
const query = { title: 'Fixture Song', artist: 'Fixture Artist — Fixture Album', album: 'Fixture Album', duration: 180 }
const ttml = '<tt xmlns="http://www.w3.org/ns/ttml"><body><p begin="0s" end="10s">Official fixture</p></body></tt>'

test('untimed Apple text cannot be presented as synchronized lyrics', () => {
  assert.equal(createProvider.hasTimedLyrics('<tt><body><p>Static lyrics</p></body></tt>'), false)
  assert.equal(createProvider.hasTimedLyrics(ttml), true)
  assert.equal(createProvider.hasTimedLyrics('<tt><body><p begin="0s">  </p></body></tt>'), false)
  assert.equal(createProvider.hasTimedLyrics('<tt><body><p begin="0s" ttm:role="x-translation">annotation</p></body></tt>'), false)
})

test('official artwork URLs preserve portrait and landscape dimensions', () => {
  const url = 'https://is1-ssl.mzstatic.com/image/{w}x{h}bb.jpg'
  assert.equal(createProvider.artworkURL({ url, width: 2400, height: 3600 }), 'https://is1-ssl.mzstatic.com/image/800x1200bb.jpg')
  assert.equal(createProvider.artworkURL({ url, width: 1600, height: 900 }), 'https://is1-ssl.mzstatic.com/image/1200x675bb.jpg')
})
function account(overrides = {}) {
  const calls = []
  return { calls, status: async () => ({ authorized: true, subscription: true, storefrontId: 'cn', generation: 1, ...overrides.status }), api: async (path, options) => {
    calls.push({ path, options })
    if (overrides.api) { const result = await overrides.api(path, options); if (result) return result }
    if (path === '/v1/me/storefront') return { data: [{ id: 'tr' }] }
    if (path.endsWith('/search')) return { results: { songs: { data: [{ id: '123', attributes: { name: query.title, artistName: 'Fixture Artist', albumName: query.album, durationInMillis: 180000, artwork: { url: 'https://is1-ssl.mzstatic.com/image/{w}x{h}bb.jpg' } } }] } } }
    if (path.endsWith('/songs/123/lyrics')) return { data: [{ attributes: { ttml } }] }
    if (path.endsWith('/songs/123')) return { data: [{ relationships: { albums: { data: [{ id: '456' }] } } }] }
    if (path.endsWith('/albums/456')) return { data: [{ attributes: { artwork: { url: 'https://is1-ssl.mzstatic.com/image/{w}x{h}bb.jpg' }, editorialVideo: { motionSquareVideo1x1: { video: 'https://mvod.itunes.apple.com/fixture.m3u8' } } } }] }
    throw new Error('Unexpected path ' + path)
  } }
}
test('authorized Apple resources use the actual account storefront and return TTML, motion, and square HD artwork', async () => {
  const session = account(), provider = createProvider(session)
  const result = await provider(query, new AbortController().signal)
  assert.equal(result.provider, 'Apple Music'); assert.equal(result.text, ttml)
  assert.equal(result.video, 'https://mvod.itunes.apple.com/fixture.m3u8')
  assert.equal(result.artworkUrl, 'https://is1-ssl.mzstatic.com/image/1200x1200bb.jpg')
  assert.equal(result.storefront, 'tr')
  assert.ok(session.calls.filter(call => call.path.includes('/catalog/')).every(call => call.path.startsWith('/v1/catalog/tr/')))
  assert.ok(session.calls.every(call => !call.path.includes('library') && !call.path.includes('queue')))
})
test('unauthorized sessions do not issue account resource calls', async () => {
  const session = account({ status: { authorized: false } })
  const result = await createProvider(session)(query, new AbortController().signal)
  assert.equal(result.appleStatus, 'not-connected'); assert.equal(session.calls.length, 0)
})

test('the current Apple Music catalog ID is checked without guessing the recording from search results', async () => {
  const session = account({ api: async path => path.endsWith('/songs/987/lyrics') ? { data: [] }
    : path.endsWith('/songs/987') ? { data: [{ attributes: { composerName: 'Exact composer' } }] } : null })
  const result = await createProvider(session)({ ...query, catalogId: '987' }, new AbortController().signal)
  assert.equal(result.appleStatus, 'no-lyrics')
  assert.equal(result.matched.id, '987')
  assert.equal(result.composerName, 'Exact composer')
  assert.ok(session.calls.some(call => call.path.endsWith('/songs/987/lyrics')))
  assert.ok(!session.calls.some(call => call.path.endsWith('/search')))
})

test('word mode uses the exact recording’s syllable lyrics and retains ordinary lyrics when unavailable', async () => {
  const syllables = '<tt xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Word"><body><p begin="0s" end="5s"><span begin="0s" end="400ms">Go</span> <span begin="400ms" end="3s">slow</span></p></body></tt>'
  let available = true
  const session = account({ api: async path => {
    if (!path.endsWith('/syllable-lyrics')) return
    if (!available) throw new Error('permission-denied')
    return { data: [{ attributes: { ttml: syllables } }] }
  } })
  const provider = createProvider(session)
  const current = { ...query, catalogId: '123' }
  const signal = new AbortController().signal
  assert.equal((await provider(current, signal, undefined, true)).text, syllables)
  assert.ok(session.calls.some(call => call.path === '/v1/catalog/tr/songs/123/syllable-lyrics'))
  assert.ok(!session.calls.some(call => call.path.endsWith('/search')))
  available = false
  assert.equal((await provider(current, signal, undefined, true)).text, ttml)
  const calls = session.calls.length
  assert.equal((await provider(current, signal)).text, ttml)
  assert.ok(!session.calls.slice(calls).some(call => call.path.endsWith('/syllable-lyrics')))
})

test('official composer metadata is returned with the matching recording', async () => {
  const session = account({ api: async path => path.endsWith('/songs/123') ? { data: [{ attributes: { composerName: 'Composer A & Composer B' } }] } : null })
  const result = await createProvider(session)(query, new AbortController().signal)
  assert.equal(result.composerName, 'Composer A & Composer B')
  assert.equal(result.text, ttml)
})
test('lyrics start before slow cover metadata and the song request does not expand albums',async()=>{
  let release,metadataStarted=false,lyricsStarted=false;
  const session=account({api:async(path,options)=>{
    if(path.endsWith('/songs/123')){metadataStarted=true;assert.equal(options.include,undefined);return await new Promise(resolve=>{release=()=>resolve({data:[{attributes:{url:'https://music.apple.com/tr/album/fixture/456?i=123'}}]})})}
    if(path.endsWith('/lyrics')){lyricsStarted=true;return {data:[{attributes:{ttml}}]}}
  }});
  const result=createProvider(session)(query,new AbortController().signal)
  while(!metadataStarted)await new Promise(resolve=>setImmediate(resolve))
  assert.equal(lyricsStarted,true);release();const output=await result;assert.equal(output.text,ttml);assert.equal(output.video,'https://mvod.itunes.apple.com/fixture.m3u8')
})
test('lyric permission failures retain the separately fetched official cover and motion video', async () => {
  const session = account({ api: async path => { if (path.endsWith('/lyrics')) throw new Error('permission-denied') } })
  const result = await createProvider(session)(query, new AbortController().signal)
  assert.equal(result.text, ''); assert.equal(result.appleStatus, 'permission-denied')
  assert.ok(result.video); assert.match(result.artworkUrl, /1200x1200/)
})
test('cancellation prevents the next authenticated request from being issued', async () => {
  const session = account(), abort = new AbortController(); abort.abort()
  const result = await createProvider(session)(query, abort.signal)
  assert.equal(result.appleStatus, 'cancelled'); assert.equal(session.calls.length, 0)
})

test('lyrics-only lookups return untimed Apple text without waiting for artwork or requesting syllables', async () => {
  const text = '<tt xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="None"><body><p>Fixture only</p></body></tt>'
  const calls = []
  const provider = require('../electron/apple-resource-provider.cjs')({
    status: async () => ({ authorized: true, generation: 1 }),
    api: async path => {
      calls.push(path)
      if (path === '/v1/me/storefront') return { data: [{ id: 'us' }] }
      if (path.endsWith('/lyrics')) return { data: [{ attributes: { ttml: text } }] }
      throw new Error('Unexpected request')
    },
  })
  const result = await provider({ title: 'Fixture', artist: 'Test', catalogId: '123' }, new AbortController().signal, undefined, false, 'lyrics')
  assert.equal(result.text, text)
  assert.equal(result.appleStatus, 'ready')
  assert.deepEqual(calls, ['/v1/me/storefront', '/v1/catalog/us/songs/123/lyrics'])
})

test('lyrics-only mode requests Apple syllables for the same catalog recording without waiting for line or cover metadata', { timeout: 1000 }, async () => {
  const syllables = '<tt xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Word"><body><p begin="0s" end="5s"><span begin="0s" end="400ms">One</span> <span begin="900ms" end="3s">step</span></p></body></tt>'
  let releaseLine
  const line = new Promise(resolve => { releaseLine = resolve })
  const session = account({ api: async path => {
    if (path.endsWith('/syllable-lyrics')) return { data: [{ attributes: { ttml: syllables } }] }
    if (path.endsWith('/lyrics')) return line
  } })
  try {
    const result = await createProvider(session)({ ...query, catalogId: '123' }, new AbortController().signal, undefined, true, 'lyrics')
    assert.equal(result.text, syllables)
    assert.deepEqual(session.calls.map(call => call.path), [
      '/v1/me/storefront',
      '/v1/catalog/tr/songs/123/lyrics',
      '/v1/catalog/tr/songs/123/syllable-lyrics',
    ])
  } finally { releaseLine({ data: [{ attributes: { ttml } }] }) }
})
