const { test } = require('node:test');
const assert = require('node:assert/strict');
const pageOperation = require('../electron/client/apple-page.cjs');
const { playRequest, catalogRequest } = require('../electron/client/policy.cjs');

test('favorites use real POST and DELETE with the official web request signature', async () => {
  const favorites = new Set(), verbs = [];
  const kit = { isAuthorized: true, api: { async music(path, parameters, options) {
    // Match the real official page: fetchOptions is ignored here.
    const method = options?.method || 'GET'; verbs.push(method);
    if (method === 'POST') favorites.add(parameters['ids[songs]']);
    if (method === 'DELETE') favorites.delete(parameters['ids[songs]']);
    return { status: method === 'GET' ? 200 : 202, data: {} };
  } } };
  global.window = { MusicKit: { getInstance: () => kit } };
  try {
    await pageOperation({kind:'favorite',favorite:{type:'songs',id:'123',value:true}}); assert.equal(favorites.has('123'),true);
    await pageOperation({kind:'favorite',favorite:{type:'songs',id:'123',value:false}}); assert.equal(favorites.has('123'),false);
    assert.deepEqual(verbs,['POST','DELETE']);
    kit.api.music = async () => ({ status:200, data:{errors:[{code:'forbidden'}]} });
    assert.equal((await pageOperation({kind:'favorite',favorite:{type:'songs',id:'123',value:true}})).error,'favorite-unavailable');
  } finally { delete global.window; }
});

test('explicit restrictions identify the selected song before queue mutation including old cached metadata', async () => {
  let queued = false, lookups = 0;
  const kit = {isAuthorized:true,hasMusicSubscription:true,storefrontId:'tr',queue:{isRestricted:true,items:[]},api:{music:async path=>path==='/v1/me/storefront'?{data:{data:[{id:'tr'}]}}:(lookups++,{data:{data:[{attributes:{contentRating:'explicit'}}]}})},setQueue:async()=>{queued=true},play:async()=>{}};
  global.window={MusicKit:{getInstance:()=>kit}};
  try {
    const result=await pageOperation({kind:'play',media:playRequest({kind:'song',id:'6812516294',expectedDuration:230.504})});
    assert.equal(result.error,'explicit-content-restricted');assert.equal(queued,false);assert.equal(lookups,1);
    const known=await pageOperation({kind:'play',media:playRequest({kind:'song',id:'6812516294',explicit:true})});assert.equal(known.error,'explicit-content-restricted');assert.equal(lookups,1);
  }finally{delete global.window}
});

test('content restriction errors from decoding are distinguished from general playback failures', async () => {
  const kit={isAuthorized:true,hasMusicSubscription:true,storefrontId:'tr',api:{music:async()=>({data:{data:[{id:'tr'}]}})},currentPlaybackDuration:210,nowPlayingItem:{id:'123'},setQueue:async()=>{},play:async()=>{throw {reason:'CONTENT_RESTRICTED'}}};
  global.window={MusicKit:{getInstance:()=>kit}};
  try{assert.equal((await pageOperation({kind:'play',media:playRequest({kind:'song',id:'123'})})).error,'explicit-content-restricted')}
  finally{delete global.window}
});

test('compilation album views and their pagination are allowed without opening arbitrary routes', () => {
  assert.equal(catalogRequest({path:'/v1/catalog/tr/artists/20044',options:{views:'full-albums,compilation-albums'}}).options.views,'full-albums,compilation-albums');
  assert.equal(catalogRequest({path:'/v1/catalog/tr/artists/20044/view/compilation-albums',options:{offset:10}}).options.offset,10);
  assert.throws(()=>catalogRequest({path:'/v1/catalog/tr/artists/20044/view/private-data'}));
});

