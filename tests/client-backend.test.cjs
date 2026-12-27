const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { catalogRequest, playRequest, commandRequest, appleURL, favoriteRequest, playlistTrackRequest } = require('../electron/client/policy.cjs');
const createSession = require('../electron/client/session.cjs');
const pageOperation = require('../electron/client/apple-page.cjs');
const accountAPI = { music: async () => ({ data: { data: [{ id: 'tr' }] } }) };

test('successful playback replies retain the connection scope and generation used by library cache', async () => {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'mivi-play-scope-'));
  const raw={ready:true,authorized:true,playing:true,position:0,duration:210,storefront:'tr',item:{id:'101'}};
  const session=createSession({userData:folder,engineFactory:()=>({available:()=>true,connect:async()=>({...raw}),hide:async()=>{},close:async()=>{},execute:async()=>({...raw})})});
  try {
    const connection=await session.handle('connect');
    for(const kind of ['song','playlist','album','station']){
      const result=await session.handle('play',{kind,id:kind==='playlist'?'pl.public':kind==='station'?'ra.123':'101'});
      assert.equal(result.data.cacheScope,connection.data.cacheScope);assert.equal(result.data.generation,connection.data.generation);assert.equal(result.data.available,true);
      assert.equal((await session.status()).cacheScope,connection.data.cacheScope);
    }
  }finally{await session.destroy()}
});

test('cloud writes validate the exact favorite resource and target library playlist', () => {
  assert.deepEqual(favoriteRequest({kind:'song',id:'123',value:true}),{id:'123',type:'songs',value:true});
  assert.deepEqual(favoriteRequest({kind:'song',id:'i.song',library:true,value:false}),{id:'i.song',type:'library-songs',value:false});
  assert.deepEqual(playlistTrackRequest({playlistId:'p.private',id:'123'}),{playlistId:'p.private',track:{id:'123',type:'songs'}});
  for(const input of [{kind:'script',id:'123',value:true},{kind:'song',id:'../123',value:true},{kind:'song',id:'123',value:'yes'},{kind:'song',id:'pl.other',library:true,value:true}])assert.throws(()=>favoriteRequest(input));
  for(const input of [{playlistId:'pl.public',id:'123'},{playlistId:'p../private',id:'123'},{playlistId:'p.private',id:'../2'},{playlistId:'p.private',id:'p.playlist',library:true}])assert.throws(()=>playlistTrackRequest(input));
});

test('official favorite stars and playlist appends use Apple write endpoints and preserve readonly playlists', async () => {
  const calls=[];let editable=true;
  const sdk={isAuthorized:true,api:{music:async(path,options,request)=>{calls.push({path,options,request});if(!request)return {data:{data:[{attributes:{canEdit:editable,tags:editable?[]:['favorited']}}]}};return {data:{}}}}};
  global.window={MusicKit:{getInstance:()=>sdk}};
  try {
    assert.equal((await pageOperation({kind:'favorite',favorite:favoriteRequest({kind:'song',id:'123',value:true})})).updated,true);
    assert.deepEqual(calls[0],{path:'/v1/me/favorites',options:{'ids[songs]':'123'},request:{method:'POST',fetchOptions:{method:'POST'}}});
    await pageOperation({kind:'favorite',favorite:favoriteRequest({kind:'song',id:'123',value:false})});assert.equal(calls[1].request.fetchOptions.method,'DELETE');
    assert.equal((await pageOperation({kind:'playlist-add',playlist:playlistTrackRequest({playlistId:'p.private',id:'123'})})).added,true);
    const write=calls.find(call=>call.path.endsWith('/tracks'));assert.equal(write.path,'/v1/me/library/playlists/p.private/tracks');assert.deepEqual(JSON.parse(write.request.fetchOptions.body),{data:[{id:'123',type:'songs'}]});
    editable=false;const count=calls.filter(call=>call.request).length;assert.equal((await pageOperation({kind:'playlist-add',playlist:playlistTrackRequest({playlistId:'p.favorites',id:'123'})})).error,'playlist-readonly');assert.equal(calls.filter(call=>call.request).length,count);
  } finally{delete global.window}
});

test('account profile exposes only display name and official artwork', async () => {
  global.window={MusicKit:{getInstance:()=>({isAuthorized:true,api:{music:async()=>({data:{data:[{attributes:{name:'Profile',handle:'private-handle',acceptedTerms:true,artwork:{url:'https://is1-ssl.mzstatic.com/profile/{w}x{h}.jpg',width:512,height:512}}}]}})}})}};
  try{const result=await pageOperation({kind:'profile'});assert.equal(result.name,'Profile');assert.equal(result.artwork.width,512);assert.equal(JSON.stringify(result).includes('private-handle'),false);assert.deepEqual(Object.keys(result).sort(),['artwork','name'])}finally{delete global.window}
});

test('catalog policy permits account-region radio and collections and rejects arbitrary web access', () => {
  assert.equal(catalogRequest({ path: '/v1/catalog/tr/search', options: { term: 'Jazz', types: 'stations', limit: 25 } }).options.types, 'stations');
  assert.equal(catalogRequest({ path: '/v1/catalog/us/playlists/pl.123/tracks', options: { offset: '100', limit: 100 } }).options.offset, 100);
  assert.equal(catalogRequest({ path: '/v1/catalog/tr/search', options: { with: 'topResults' } }).options.with, 'topResults');
  assert.equal(catalogRequest({ path: '/v1/catalog/tr/artists/123', options: { views: 'latest-release,top-songs,full-albums,singles,playlists,live-albums,appears-on-albums,similar-artists' } }).options.views.includes('full-albums'), true);
  assert.equal(catalogRequest({ path: '/v1/catalog/tr/artists/123/view/singles', options: { offset: 10 } }).options.offset, 10);
  for (const input of [{ path: '/v1/catalog/tr/search', options: { with: 'privateData' } }, { path: '/v1/catalog/tr/songs/123', options: { views: 'top-songs' } }, { path: '/v1/catalog/tr/artists/123', options: { views: 'credentials' } }, { path: '/v1/catalog/tr/artists/123/view/private-data' }]) assert.throws(() => catalogRequest(input));
  for (const input of [{ path: 'https://example.com/v1/catalog/us/search' }, { path: '/v1/me/account' }, { path: '/v1/catalog/us/songs/../123' }, { path: '/v1/catalog/us/search', options: { headers: 'secret' } }, { path: '/v1/catalog/us/search', options: { limit: 101 } }, { path: '/v1/catalog/us/search?term=unsafe' }]) assert.throws(() => catalogRequest(input));
  assert.equal(appleURL('https://apple.com.evil.test/'), false);
  assert.equal(appleURL('https://idmsa.apple.com/'), true);
});

test('playback policy validates media kinds, IDs and numeric commands before starting an engine', () => {
  assert.deepEqual(playRequest({ kind: 'station', id: 'ra.123' }), { kind: 'station', id: 'ra.123', expectedDuration: 0 });
  assert.equal(playRequest({ kind: 'song', id: 'i.123', library: true }).kind, 'librarySong');
  assert.deepEqual(playRequest({ kind: 'playlist', id: 'p.private', library: true }), { kind: 'playlist', id: 'p.private', expectedDuration: 0 });
  for (const input of [{ kind: 'script', id: '1' }, { kind: 'song', id: '../1' }, { kind: 'album', id: '2', expectedDuration: Infinity }]) assert.throws(() => playRequest(input));
  assert.throws(() => commandRequest({ operation: 'seek', value: -1 }));
  assert.throws(() => commandRequest({ operation: 'volume', value: 1.1 }));
});

test('private and catalog playlist buttons use the supported MusicKit playlist queue option', async () => {
  const queues = [];
  const sdk = { isAuthorized: true, hasMusicSubscription: true, api: accountAPI, currentPlaybackDuration: 210, playbackState: 2, nowPlayingItem: { id: '123' },
    setQueue: async value => { assert.deepEqual(Object.keys(value), ['playlist']); queues.push(value); }, play: async () => {}, pause: async () => {} };
  global.window = { MusicKit: { getInstance: () => sdk } };
  try {
    for (const [id, library] of [['p.private', true], ['pl.public', false]]) {
      const result = await pageOperation({ kind: 'play', media: playRequest({ kind: 'playlist', id, library }) });
      assert.equal(result.playing, true); assert.equal(result.error, undefined);
    }
    assert.deepEqual(queues, [{ playlist: 'p.private' }, { playlist: 'pl.public' }]);
  } finally { delete global.window; }
});

test('the new playback page queues stations as stations and returns no credential fields', async () => {
  let queue;
  const sdk = { isAuthorized: true, hasMusicSubscription: true, storefrontId: 'tr', api: accountAPI, currentPlaybackDuration: 210, currentPlaybackTime: 5, volume: .7, playbackState: 2,
    musicUserToken: 'fixture-only-private-value', nowPlayingItem: { id: '123', title: 'Radio track', artistName: 'Artist', artwork: { url: 'https://example.test/art.jpg' } },
    setQueue: async value => { queue = value; }, play: async () => {}, pause: async () => {} };
  global.window = { MusicKit: { getInstance: () => sdk, PlaybackStates: { playing: 2, completed: 11 } } };
  try {
    const result = await pageOperation({ kind: 'play', media: { kind: 'station', id: 'ra.123', expectedDuration: 0 } });
    assert.deepEqual(queue, { station: 'ra.123' });
    assert.equal(result.playing, true);
    assert.equal(JSON.stringify(result).includes('fixture-only-private-value'), false);
  } finally { delete global.window; }
});

test('a full song that becomes a 30-second preview is stopped and reported', async () => {
  let paused = false;
  const sdk = { isAuthorized: true, hasMusicSubscription: true, api: accountAPI, currentPlaybackDuration: 30, nowPlayingItem: { id: '123', title: 'Song' }, setQueue: async () => {}, play: async () => {}, pause: async () => { paused = true; } };
  global.window = { MusicKit: { getInstance: () => sdk } };
  try { assert.equal((await pageOperation({ kind: 'play', media: { kind: 'song', id: '123', expectedDuration: 210 } })).error, 'full-playback-unavailable'); assert.equal(paused, true); }
  finally { delete global.window; }
});

test('async subscription checks align playback with the actual Turkish account and disable client preview mode', async () => {
  let calls = 0;
  const sdk = { isAuthorized: true, hasMusicSubscription: async () => { calls++; return true; }, api: accountAPI, storefrontId: 'cn', previewOnly: true, currentPlaybackDuration: 210, playbackState: 2, nowPlayingItem: { id: '123' }, setQueue: async () => {}, play: async () => {}, pause: async () => {} };
  global.window = { MusicKit: { getInstance: () => sdk } };
  try { const result = await pageOperation({ kind: 'play', media: { kind: 'song', id: '123', expectedDuration: 210 } }); assert.equal(result.subscription, true); assert.equal(result.storefront, 'tr'); assert.equal(sdk.storefrontId, 'tr'); assert.equal(sdk.previewOnly, false); assert.equal(result.playing, true); assert.equal(calls, 1); }
  finally { delete global.window; }
});

test('a rejected subscription does not enable full playback or enqueue a song', async () => {
  let queued = false;
  const sdk = { isAuthorized: true, hasMusicSubscription: async () => false, api: accountAPI, previewOnly: true, setQueue: async () => { queued = true; } };
  global.window = { MusicKit: { getInstance: () => sdk } };
  try { assert.equal((await pageOperation({ kind: 'play', media: { kind: 'song', id: '123' } })).error, 'subscription-required'); assert.equal(queued, false); assert.equal(sdk.previewOnly, true); }
  finally { delete global.window; }
});

test('playback waits through the old preview state while the full encrypted stream loads', async () => {
  let paused = false;
  const sdk = { isAuthorized: true, hasMusicSubscription: async () => true, api: accountAPI, currentPlaybackDuration: 90, nowPlayingItem: { id: '123' }, setQueue: async () => {}, play: async () => { setTimeout(() => { sdk.currentPlaybackDuration = 210; }, 50); }, pause: async () => { paused = true; } };
  global.window = { MusicKit: { getInstance: () => sdk } };
  try { const result = await pageOperation({ kind: 'play', media: { kind: 'song', id: '123', expectedDuration: 210 } }); assert.equal(result.duration, 210); assert.equal(paused, false); }
  finally { delete global.window; }
});

test('a 90-second preview is rejected rather than presented as a complete track', async () => {
  let paused = false;
  const sdk = { isAuthorized: true, hasMusicSubscription: async () => true, api: accountAPI, currentPlaybackDuration: 90, nowPlayingItem: { id: '123' }, setQueue: async () => {}, play: async () => {}, pause: async () => { paused = true; } };
  global.window = { MusicKit: { getInstance: () => sdk } };
  try { assert.equal((await pageOperation({ kind: 'play', media: { kind: 'song', id: '123', expectedDuration: 210 } })).error, 'full-playback-unavailable'); assert.equal(paused, true); }
  finally { delete global.window; }
});

test('a genuine short song is not misclassified solely because its length is under 95 seconds', async () => {
  const sdk = { isAuthorized: true, hasMusicSubscription: true, api: accountAPI, currentPlaybackDuration: 82, nowPlayingItem: { id: '123' }, setQueue: async () => {}, play: async () => {}, pause: async () => {} };
  global.window = { MusicKit: { getInstance: () => sdk } };
  try { assert.equal((await pageOperation({ kind: 'play', media: { kind: 'song', id: '123', expectedDuration: 82 } })).duration, 82); }
  finally { delete global.window; }
});

test('rapid song changes are serialized and queued superseded songs never reach the engine', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mivi-client-order-'));
  const started = [];
  let release;
  const state = { ready: true, authorized: true, playing: true, storefront: 'tr', position: 0, duration: 210 };
  const session = createSession({ userData: folder, engineFactory: () => ({ available: () => true, connect: async () => {}, hide: async () => {}, close: async () => {}, execute: async request => {
    if (request.kind === 'play') { started.push(request.media.id); if (request.media.id === '1') await new Promise(resolve => { release = resolve; }); return { ...state, item: { id: request.media.id } }; }
    return state;
  } }) });
  const first = session.handle('play', { kind: 'song', id: '1' });
  await new Promise(resolve => setImmediate(resolve));
  const second = session.handle('play', { kind: 'song', id: '2' });
  const third = session.handle('play', { kind: 'song', id: '3' });
  release();
  const results = await Promise.all([first, second, third]);
  assert.deepEqual(started, ['1', '3']);
  assert.equal(results[0].error.code, 'superseded');
  assert.equal(results[1].error.code, 'superseded');
  assert.equal(results[2].data.item.id, '3');
  await session.destroy();
});

test('a late status response cannot reconnect an account after logout', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mivi-client-logout-'));
  let delayed = false, release;
  const state = { ready: true, authorized: true, playing: false, storefront: 'tr', position: 0, duration: 0 };
  const session = createSession({ userData: folder, engineFactory: () => ({ available: () => true, connect: async () => {}, hide: async () => {}, close: async () => {}, execute: async request => {
    if (request.kind === 'status' && delayed) return new Promise(resolve => { release = () => resolve(state); });
    return request.kind === 'disconnect' ? { ...state, authorized: false } : state;
  } }) });
  await session.handle('connect'); delayed = true;
  const old = session.status();
  await session.handle('disconnect'); release(); await old;
  assert.equal((await session.status()).authorized, false);
  assert.equal(fs.existsSync(path.join(folder, 'apple-client-enabled.json')), false);
  await session.destroy();
});

test('the local cache scope survives restart without waiting for the account service and rotates on logout', async () => {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'mivi-cache-scope-'));
  let delayed=false, release;
  const factory=()=>({available:()=>true,connect:async()=>({ready:true,authorized:true,storefront:'tr'}),hide:async()=>{},close:async()=>{},execute:async request=>request.kind==='disconnect'?{ready:true,authorized:false}:delayed?new Promise(resolve=>{release=resolve}):{ready:true,authorized:true,storefront:'tr'}});
  const first=createSession({userData:folder,engineFactory:factory});
  const login=await first.handle('connect'),scope=login.data.cacheScope;
  assert.equal(typeof scope,'string'); assert.ok(scope.length>10);await first.destroy();
  delayed=true;
  const second=createSession({userData:folder,engineFactory:factory});
  const pending=await second.status();assert.equal(pending.cacheScope,scope);assert.equal(pending.restoring,true);
  release({ready:true,authorized:true,storefront:'tr'});await new Promise(resolve=>setImmediate(resolve));
  await second.handle('disconnect');delayed=false;
  const another=await second.handle('connect');assert.notEqual(another.data.cacheScope,scope);
  await second.destroy();
});

test('a temporary unauthorized MusicKit snapshot retains offline cache until explicit logout', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(),'mivi-passive-cache-'));
  let authorized = true;
  const state = () => ({ready:true,authorized,storefront:'tr',playing:false,position:0,duration:0});
  const session = createSession({userData:folder,engineFactory:()=>({available:()=>true,connect:async()=>state(),hide:async()=>{},close:async()=>{},execute:async()=>state()})});
  try {
    const loggedIn = await session.handle('connect'), scope = loggedIn.data.cacheScope;
    authorized = false;
    const unavailable = await session.status();
    assert.equal(unavailable.authorized,false); assert.equal(unavailable.cacheScope,scope);
    assert.equal(JSON.parse(fs.readFileSync(path.join(folder,'apple-client-enabled.json'),'utf8')).cacheScope,scope);
    authorized = true; assert.equal((await session.status()).cacheScope,scope);
    await session.handle('disconnect'); assert.equal((await session.status()).cacheScope,undefined);
    assert.equal(fs.existsSync(path.join(folder,'apple-client-enabled.json')),false);
  } finally {await session.destroy()}
});

test('a valid capability snapshot is reused across song changes without repeated account requests',async()=>{
  let subscriptions=0,regions=0;
  const sdk={isAuthorized:true,storefrontId:'cn',hasMusicSubscription:async()=>{subscriptions++;return true},api:{music:async()=>{regions++;return {data:{data:[{id:'tr'}]}}}},currentPlaybackDuration:210,playbackState:2,nowPlayingItem:{id:'1'},setQueue:async options=>{sdk.nowPlayingItem={id:options.song}},play:async()=>{},pause:async()=>{}};
  global.window={MusicKit:{getInstance:()=>sdk}};
  try{await pageOperation({kind:'status'});sdk.storefrontId='cn';for(const id of ['2','3'])assert.equal((await pageOperation({kind:'play',media:{kind:'song',id,expectedDuration:210}})).item.id,id);assert.equal(subscriptions,1);assert.equal(regions,1);assert.equal(sdk.storefrontId,'tr')}finally{delete global.window}
});

test('existing MusicKit queue tracks switch directly instead of rebuilding the queue',async()=>{
  let rebuilt=0,changed=-1;
  const sdk={isAuthorized:true,hasMusicSubscription:true,api:accountAPI,currentPlaybackDuration:210,playbackState:2,nowPlayingItem:{id:'1'},queue:{items:[{id:'1'},{id:'2'}]},changeToMediaAtIndex:async index=>{changed=index;sdk.nowPlayingItem={id:sdk.queue.items[index].id}},setQueue:async()=>{rebuilt++},play:async()=>{},pause:async()=>{}};
  global.window={MusicKit:{getInstance:()=>sdk}};
  try{const result=await pageOperation({kind:'play',media:{kind:'song',id:'2',expectedDuration:210,context:['1','2']}});assert.equal(result.item.id,'2');assert.equal(changed,1);assert.equal(rebuilt,0)}finally{delete global.window}
});

test('a bounded song context starts at the requested song and validates every queue id',async()=>{
  assert.deepEqual(playRequest({kind:'song',id:'2',context:['1','2']}),{kind:'song',id:'2',expectedDuration:0,context:['1','2']});
  for(const input of [{kind:'song',id:'2',context:['1']},{kind:'song',id:'2',context:['2','../1']},{kind:'station',id:'ra.1',context:['2']},{kind:'song',id:'2',context:Array(25).fill('2')}])assert.throws(()=>playRequest(input));
  let queue;
  const sdk={isAuthorized:true,hasMusicSubscription:true,api:accountAPI,currentPlaybackDuration:210,playbackState:2,nowPlayingItem:{id:'2'},setQueue:async value=>{queue=value},play:async()=>{},pause:async()=>{}};
  global.window={MusicKit:{getInstance:()=>sdk}};
  try{await pageOperation({kind:'play',media:{kind:'song',id:'2',context:['1','2']}});assert.deepEqual(queue,{songs:['1','2'],startWith:'2'})}finally{delete global.window}
});

test('a newer song can start while an older audio confirmation is still pending',async()=>{
  let release,started=false;
  const sdk={isAuthorized:true,hasMusicSubscription:true,api:accountAPI,currentPlaybackDuration:210,playbackState:1,nowPlayingItem:{id:'1'},setQueue:async value=>{sdk.nowPlayingItem={id:value.song};sdk.playbackState=1},play:()=>{if(sdk.nowPlayingItem.id==='1'){started=true;return new Promise(resolve=>{release=resolve})};sdk.playbackState=2;return Promise.resolve()},pause:async()=>{}};
  global.window={MusicKit:{getInstance:()=>sdk}};
  try{const first=pageOperation({kind:'play',media:{kind:'song',id:'1',expectedDuration:210}});while(!started)await new Promise(resolve=>setImmediate(resolve));const second=await Promise.race([pageOperation({kind:'play',media:{kind:'song',id:'2',expectedDuration:210}}),new Promise((_,reject)=>setTimeout(()=>reject(Error('new selection blocked')),300))]);assert.equal(second.item.id,'2');assert.equal((await first).error,'superseded');release();assert.equal(sdk.nowPlayingItem.id,'2')}finally{release?.();delete global.window}
});

test('session dispatch does not hold the latest intent behind an older confirmation',async()=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'mivi-latest-fast-'));let release,started=false;
  const session=createSession({userData:folder,engineFactory:()=>({available:()=>true,hide:async()=>{},close:async()=>{},execute:async request=>{if(request.media.id==='1'){started=true;await new Promise(resolve=>{release=resolve})};return {ready:true,authorized:true,playing:true,position:0,duration:210,storefront:'tr',item:{id:request.media.id}}}})});
  try{const first=session.handle('play',{kind:'song',id:'1'});while(!started)await new Promise(resolve=>setImmediate(resolve));const second=await Promise.race([session.handle('play',{kind:'song',id:'2'}),new Promise((_,reject)=>setTimeout(()=>reject(Error('latest intent blocked')),300))]);assert.equal(second.data.item.id,'2');release();assert.equal((await first).error.code,'superseded')}finally{release?.();await session.destroy()}
});

test('a library queue alias still starts the exact requested resource after queue preparation',async()=>{
  let changed=-1,played=0;
  const sdk={isAuthorized:true,hasMusicSubscription:true,api:accountAPI,currentPlaybackDuration:210,playbackState:2,nowPlayingItem:{id:'111',playParams:{id:'i.first'}},queue:{position:-1,items:[]},setQueue:async()=>{sdk.queue.items=[{id:'111',playParams:{id:'i.first'}},{id:'222',playParams:{id:'i.second'}}]},changeToMediaAtIndex:async index=>{changed=index;sdk.queue.position=index;sdk.nowPlayingItem=sdk.queue.items[index]},play:async()=>{played++},pause:async()=>{}};
  global.window={MusicKit:{getInstance:()=>sdk}};
  try{const result=await pageOperation({kind:'play',media:{kind:'librarySong',id:'i.second',context:['i.first','i.second'],expectedDuration:210}});assert.equal(changed,1);assert.equal(played,0);assert.equal(result.item.id,'i.second')}finally{delete global.window}
});

test('an unresolved subscription is retried instead of being treated as a valid warm capability',async()=>{
  let active=false,calls=0;
  const sdk={isAuthorized:true,hasMusicSubscription:async()=>{calls++;return active?true:undefined},api:accountAPI,currentPlaybackDuration:210,playbackState:2,nowPlayingItem:{id:'1'},setQueue:async()=>{},play:async()=>{},pause:async()=>{}};
  global.window={MusicKit:{getInstance:()=>sdk}};
  try{await pageOperation({kind:'status'});active=true;assert.equal((await pageOperation({kind:'play',media:{kind:'song',id:'1',expectedDuration:210}})).playing,true);assert.equal(calls,2)}finally{delete global.window}
});

test('a reported track change completes playback confirmation without waiting for the fallback poll', async () => {
  let release, confirmed = false
  const listeners = new Map()
  const sdk = {
    isAuthorized: true, hasMusicSubscription: true, api: accountAPI, currentPlaybackDuration: 210,
    playbackState: 1, nowPlayingItem: { id: '1' },
    setQueue: async () => {}, play: () => new Promise(resolve => { release = resolve }),
    addEventListener: (event, listener) => listeners.set(event, listener),
    removeEventListener: event => listeners.delete(event),
  }
  global.window = { MusicKit: { getInstance: () => sdk } }
  try {
    const reply = pageOperation({ kind: 'play', media: { kind: 'song', id: '2', expectedDuration: 210 } })
    void reply.then(() => { confirmed = true })
    await new Promise(resolve => setImmediate(resolve))
    sdk.nowPlayingItem = { id: '2' }
    sdk.playbackState = 2
    listeners.get('nowPlayingItemDidChange')()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(confirmed, true)
    assert.equal((await reply).item.id, '2')
    assert.equal(listeners.size, 0)
  } finally { release?.(); delete global.window }
})
