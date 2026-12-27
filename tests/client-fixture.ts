import { expect, type Page } from '@playwright/test'
import path from 'node:path'

export async function clientFixture(page: Page, options: { connected?: boolean; libraryCount?: number; motion?: boolean; cached?: boolean; waitReady?: boolean; startupBlocked?: boolean } = {}) {
  await page.route('https://artwork.mivi.test/**', route => route.fulfill(route.request().url().endsWith('.webm') ? { path: path.resolve('public/artwork/afterglow.webm'), contentType: 'video/webm', headers: { 'Access-Control-Allow-Origin': '*' } } : { path: path.resolve('public/artwork/1122782281.jpg'), contentType: 'image/jpeg', headers: { 'Access-Control-Allow-Origin': '*' } }))
  await page.route('https://artwork.mivi.test/portrait/**', route => route.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#035b8d"/><stop offset="1" stop-color="#03b9a0"/></linearGradient></defs><rect width="300" height="400" fill="url(#g)"/><text x="215" y="25" font-size="16" fill="white">music</text><text x="150" y="210" text-anchor="middle" font-size="37" fill="white">Music</text></svg>' }))
  await page.addInitScript(({ connected, count, motion, startupBlocked }) => {
    const song = (id: number) => ({ id: String(id), type: 'songs', attributes: { name: `歌曲 ${id}`, artistName: '测试艺人', albumName: '测试专辑', artwork: { url: `https://artwork.mivi.test/${id}/{w}x{h}.jpg` }, durationInMillis: 210000, playParams: { id: String(id) } } })
    const collection = (id: string, type: string, name: string) => ({ id, type, attributes: { name, artistName: 'Apple Music', artwork: { url: 'https://artwork.mivi.test/collection/{w}.jpg' }, ...(id.startsWith('featured') ? { editorialVideo: { motionTallVideo3x4: { previewFrame: { url: 'https://artwork.mivi.test/portrait/{w}x{h}.svg', width: 300, height: 400 }, ...(state.motionAvailable ? { video: 'https://artwork.mivi.test/motion.webm' } : {}) } } } : {}), playParams: { id } } })
    const artist = (id = '303', name = '搜索到的艺人') => ({ ...collection(id, 'artists', name), attributes: { name, artwork: { url: `https://artwork.mivi.test/artist-${id}/{w}x{h}{c}.jpg`, width: 2400, height: 2400 } } })
    const state: any = { connected, calls: [], profileName:(window as any).__fixtureProfileName || '', cacheScope: 'fixture-account-1', favoriteIds: ['102'], playlistAdds: [], restoring: false, libraryDelay: 0, playing: false, position: 0, duration: 210, current: null, failLibrary: false, failRecommendations: false, recommendationRevision: 0, motionAvailable: motion, seekDelay: 0, seekError: false, nativeWindowState: { maximized: true, fullscreen: false }, library: Array.from({ length: count }, (_, i) => song(i + 1)), searchDelay: {}, artistDelay: {}, currentRadio: false }
    ;(window as any).__miviClient = state
    state.statusBlocked = startupBlocked; state.feedBlocked = startupBlocked
    const status = (advance = true) => { if (state.playing && advance) state.position += .5; return { ready: !state.restoring, authorized: state.connected && !state.restoring, restoring: state.restoring, cacheScope: state.connected || state.restoring || state.keepCacheScope ? state.cacheScope : undefined, available: true, storefront: 'tr', subscription: true, playing: state.playing, position: state.position, duration: state.current ? state.duration : 0, item: state.current, generation: 1 } }
    const full = (raw: any) => ({ id: raw.id, kind: 'song', title: raw.attributes.name, artist: raw.attributes.artistName, album: raw.attributes.albumName, artwork: raw.attributes.artwork.url, catalogId: raw.id, duration: 210 })
    window.desktop = {
      isDesktop: true, control: async action => { state.calls.push({ window: action }) }, external: () => {}, windowState: async () => state.nativeWindowState, onWindowState: listener => { state.windowListeners ||= []; state.windowListeners.push(listener); return () => { state.windowListeners = state.windowListeners.filter((value: any) => value !== listener) } },
      onKaraokeState: listener => { state.karaokeListeners ||= []; state.karaokeListeners.push(listener); return () => { state.karaokeListeners = state.karaokeListeners.filter((v: any) => v !== listener) } },
      onKaraokeAudio: listener => { state.karaokeAudioListeners ||= []; state.karaokeAudioListeners.push(listener); return () => { state.karaokeAudioListeners = state.karaokeAudioListeners.filter((v: any) => v !== listener) } },
      karaoke: async (action, payload: any) => {
        state.calls.push({ karaoke: action, payload });
        state.karaoke ||= { phase:'idle',token:'',epoch:0,error:'',position:state.position,processingMs:0,enabled:false,modeRevision:0 };
        if (action === 'start') { const token='fixture-karaoke-'+(state.karaokeSequence=(state.karaokeSequence||0)+1); state.karaoke = { ...state.karaoke, phase:'loading',token,position:state.position,enabled:true,modeRevision:0 }; state.karaokeListeners?.forEach((fn:any)=>fn({...state.karaoke})); if(state.karaokeDelay) await new Promise(r=>setTimeout(r,state.karaokeDelay)); if(state.karaoke.token!==token)return {ok:true,data:state.karaoke}; state.karaoke.phase=state.karaokeError?'error':'active'; if(state.karaokeError){state.karaoke.token='';state.karaoke.enabled=false;state.karaoke.error='当前音频无法用于 K 歌，已恢复原声。'} }
        if (action === 'mode' && payload.token===state.karaoke.token && payload.revision>state.karaoke.modeRevision) state.karaoke={...state.karaoke,enabled:payload.enabled,modeRevision:payload.revision};
        if (action === 'stop' || action === 'output-error') state.karaoke={...state.karaoke,phase:'idle',token:'',error:'',enabled:false,modeRevision:0};
        state.karaokeListeners?.forEach((fn:any)=>fn({...state.karaoke}));return {ok:true,data:{...state.karaoke}};
      },
      onAirplayState: listener => {state.airplayListeners ||= [];state.airplayListeners.push(listener);return()=>{state.airplayListeners=state.airplayListeners.filter((value:any)=>value!==listener)}},
      airplay: async(action,payload:any)=>{
        state.calls.push({airplay:action,payload});state.airplay ||= {phase:'local',device:null,devices:[],error:'',scanning:false,volume:35,latencyMs:200,receivedAudio:false,diagnostics:{receiverRenderMs:69,queuedAudioMs:12,flushes:0,lastFlushStatus:null,audioHeld:false}}
        if(action==='scan')state.airplay.devices=[{id:'a'.repeat(24),name:'测试 HomePod',model:'AudioAccessory5,1'}]
        if(action==='connect'){
          state.airplay.phase='connecting';state.airplay.device=state.airplay.devices[0];state.airplayListeners?.forEach((listener:any)=>listener({...state.airplay}));
          if(state.airplayDelay)await new Promise(resolve=>setTimeout(resolve,state.airplayDelay))
          if(state.airplayError){state.airplay.phase='error';state.airplay.error='HomePod 连接失败';return{ok:false,data:{...state.airplay},error:{code:'airplay-unavailable',message:'HomePod 连接失败'}}}
          state.airplay.phase='connected';state.airplay.receivedAudio=true
        }
        if(action==='disconnect'){state.airplay.phase='local';state.airplay.device=null;state.airplay.receivedAudio=false}
        if(action==='volume')state.airplay.volume=payload
        if(action==='latency')state.airplay.latencyMs=payload
        state.airplayListeners?.forEach((listener:any)=>listener({...state.airplay}));return{ok:true,data:{...state.airplay}}
      },
      mediaAssets: async (kind, payload: any) => {
        state.calls.push({ asset: kind, payload })
        if (kind !== 'lyrics') return {}
        const first = payload.lyricPriority?.[0] || 'apple'
        const selected = first === 'apple' && state.appleLyricsUnavailable ? 'qq' : first
        const provider = ({ apple: 'Apple Music', amll: 'AMLL', qq: 'QQ 音乐', netease: '网易云音乐', lrclib: 'LRCLIB' } as any)[selected]
        return { provider, format: 'lrc', appleStatus: state.appleLyricsUnavailable ? 'no-lyrics' : 'ready', text: state.lyricText || (selected === 'apple' ? '[00:00.00]第一句完整歌词\n[00:05.00]第二句完整歌词\n[00:12.00]第三句完整歌词' : `[00:00.00]来自${provider}的完整歌词\n[00:05.00]第二句完整歌词\n[00:12.00]第三句完整歌词`) }
      },
      appleClient: async (action, payload: any) => {
        state.calls.push({ action, payload })
        const ok = (data: any) => ({ ok: true, data })
        if (action === 'status') { while (state.statusBlocked) await new Promise(resolve => setTimeout(resolve, 20)); return ok(status()) }
        if (action === 'connect') { state.connected = true; return ok(status()) }
        if (action === 'disconnect') { state.connected = false; state.playing = false; state.current = null; return ok(status()) }
        if (action === 'play') {
          if (state.contextError && payload.context || state.catalogError && !payload.library) return {ok:false,error:{code:'playback-unavailable',message:'该队列暂时不可用'}}
          if (state.explicitBlocked) return {ok:false,error:{code:'explicit-content-restricted',message:'Apple Music 正在限制露骨内容，请先允许播放。'}}
          if(state.playDelay)await new Promise(resolve=>setTimeout(resolve,state.playDelay))
          if(state.playError)return {ok:false,error:{code:'playback-unavailable',message:'播放失败'}}
          state.currentRadio = payload.kind === 'station'
          state.current = full(song(payload.kind === 'song' ? payload.library ? 101 : Number(payload.id) : 901)); state.position = 0; state.playing = true
          const snapshot=status(); if(state.rawPlaybackSnapshots){delete snapshot.cacheScope;delete snapshot.generation};return ok(snapshot)
        }
        if (action === 'command') {
          if (payload.operation === 'pause') state.playing = false
          if (payload.operation === 'play') state.playing = true
          if (payload.operation === 'seek') { if (state.seekDelay) await new Promise(resolve => setTimeout(resolve, state.seekDelay)); if (state.seekError) return { ok: false, error: { code: 'command-unavailable', message: '跳转失败，请重试。' } }; state.position = payload.value }
          const offset = payload.operation === 'volume' ? state.volumeSnapshotOffset : 0
          const next = status(!offset)
          if (offset) next.position += offset
          return ok(next)
        }
        if (action === 'save') { state.library.push(song(Number(payload.id))); return ok({ saved: true }) }
        if (action === 'content-permission') return ok({opened:true})
        if (action === 'profile') return ok({ name: state.profileName || '', artwork: {url:'https://artwork.mivi.test/account/{w}x{h}.jpg',width:512,height:512} })
        if (action === 'favorite') { if(state.favoriteError)return {ok:false,error:{code:'favorite-unavailable',message:'收藏更新失败'}}; state.favoriteIds=payload.value?[...new Set([...state.favoriteIds,payload.id])]:state.favoriteIds.filter((id:string)=>id!==payload.id);return ok({updated:true,value:payload.value}) }
        if (action === 'playlist-add') { if(state.playlistError)return {ok:false,error:{code:'playlist-write-unavailable',message:'加入歌单失败'}}; state.playlistAdds.push(payload);return ok({added:true,playlistId:payload.playlistId}) }
        if (action !== 'catalog') return ok({})
        if (payload.path === '/v1/me/storefront') return ok({ data: [{ id: 'tr' }] })
        if (payload.path === '/v1/me/recommendations') {
          while (state.feedBlocked) await new Promise(resolve => setTimeout(resolve, 20))
          if (state.failRecommendations) return { ok: false, error: { code: 'catalog-unavailable', message: '推荐暂时不可用' } }
          const featured = Array.from({ length: 10 }, (_, i) => collection(`featured${i}`, ['playlists','albums','artists','stations'][i % 4], `官方推荐 ${state.recommendationRevision}-${i}`))
          return ok({ data: [{ id: 'top', type: 'personal-recommendation', attributes: { title: { stringForDisplay: '为你精选' } }, relationships: { contents: { data: featured } } }, { id: 'more', type: 'personal-recommendation', attributes: { title: { stringForDisplay: '来自 Apple Music 的推荐' } }, relationships: { contents: { data: featured } } }] })
        }
        if (/\/(albums|playlists)\/[^/]+$/.test(payload.path)) return ok({ data: [{ attributes: state.motionAvailable ? { editorialVideo: { motionSquareVideo1x1: { video: 'https://artwork.mivi.test/motion.webm' } } } : {} }] })
        if (payload.path === '/v1/me/library/songs') {
          if (state.libraryDelay) await new Promise(resolve => setTimeout(resolve, state.libraryDelay))
          if (state.failLibrary) return { ok: false, error: { code: 'catalog-unavailable', message: '资料库同步失败，请重试。' } }
          const offset = Number(payload.options.offset || 0)
          return ok({ data: state.library.slice(offset, offset + 100), next: offset + 100 < state.library.length ? `/v1/me/library/songs?offset=${offset + 100}` : undefined })
        }
        if (/\/songs\/[^/]+$/.test(payload.path)) {if(payload.options.extend==='artistUrl'){if(state.relationDelay)await new Promise(resolve=>setTimeout(resolve,state.relationDelay));return ok({data:[{...song(Number(payload.path.split('/').pop())),attributes:{...song(101).attributes,artistUrl:'https://music.apple.com/tr/artist/test/303',url:'https://music.apple.com/tr/album/test/202?i=101'}}]})};return ok({ data: [{ relationships: { albums: { data: [{ id: 'motion-parent', type: 'albums' }] } } }] }) }
        if (payload.path === '/v1/me/library/playlists') return ok({ data: [{ ...collection('p.library', 'library-playlists', '我的云端歌单'), attributes: { ...collection('p.library', 'library-playlists', '我的云端歌单').attributes, canEdit:true, playParams: { id: 'p.library', globalId: 'pl.libraryOfficial', kind: 'playlist', isLibrary: true } } }, {...collection('p.private', 'library-playlists', '我的私人歌单'),attributes:{...collection('p.private', 'library-playlists', '我的私人歌单').attributes,canEdit:true}}, {...collection('p.favorites','library-playlists','Favourite Songs'),attributes:{...collection('p.favorites','library-playlists','Favourite Songs').attributes,canEdit:false,tags:['favorited']}}] })
        if (payload.path === '/v1/me/library/artists') return ok({ data: [{ id: 'r.libraryArtist', type: 'library-artists', attributes: { name: '资料库艺人' }, relationships: { catalog: { data: [artist('303', '资料库艺人')] } } }] })
        if (/\/artists\/[^/]+$/.test(payload.path)) {
          const id = payload.path.split('/').pop()
          if (state.artistDelay[id]) await new Promise(resolve => setTimeout(resolve, state.artistDelay[id]))
          const detail = artist(id, id === '404' ? '相似艺人' : '资料库艺人')
          if (!payload.options.views) return ok({ data: [detail] })
          const views: any = {}
          const sections: any = { 'latest-release': [collection('205', 'albums', '最新专辑')], 'top-songs': Array.from({ length: 10 }, (_, i) => song(101+i)), 'full-albums': [collection('202', 'albums', '艺人的专辑')], 'compilation-albums': [collection('208', 'albums', '艺人的精选集')], singles: [collection('203', 'albums', '艺人的单曲')], playlists: [collection('pl.artist', 'playlists', '艺人代表作')], 'live-albums': [collection('204', 'albums', '现场专辑')], 'appears-on-albums': [collection('206', 'albums', '合作专辑')], 'similar-artists': [artist('404', '相似艺人')] }
          for (const [name, data] of Object.entries(sections)) views[name] = { data, next: name === 'singles' || name === 'top-songs' || name === 'compilation-albums' ? `${payload.path}/view/${name}?offset=10` : undefined }
          return ok({ data: [{ ...detail, views }] })
        }
        if (/\/artists\/[^/]+\/view\/singles$/.test(payload.path)) return ok({ data: [collection('207', 'albums', '更早的单曲')] })
        if (/\/artists\/[^/]+\/view\/compilation-albums$/.test(payload.path)) return ok({ data: [collection('209', 'albums', '更早的精选集')] })
        if (/\/artists\/[^/]+\/view\/top-songs$/.test(payload.path) && payload.options.offset) return ok({ data: [song(111), song(112)] })
        if (payload.path === '/v1/me/library/playlists/p.favorites/tracks') return ok({data:state.favoriteIds.map((id:string)=>song(Number(id)))})
        if (payload.path.endsWith('/tracks') || payload.path.endsWith('/top-songs')) {
          const offset=Number(payload.options.offset||0);const delay=offset?state.trackLaterDelay||state.trackDelay:state.trackDelay;if(delay)await new Promise(resolve=>setTimeout(resolve,delay))
          const count=state.trackCount||3,items=Array.from({length:Math.min(100,count-offset)},(_,index)=>{const item=song(101+offset+index);return {...item,attributes:{...item.attributes,artistUrl:'https://music.apple.com/tr/artist/test/303',url:`https://music.apple.com/tr/album/test/202?i=${item.id}`}}})
          return ok({data:items,next:offset+100<count?`${payload.path}?offset=${offset+100}`:undefined})
        }
        if (payload.path.endsWith('/charts')) return ok({ results: { songs: [{ data: [song(101), song(102), song(103), song(104), song(105)] }], albums: [{ data: [collection('202', 'albums', '新的专辑')] }], playlists: [{ data: [collection('pl.fresh', 'playlists', '此刻的精选')] }] } })
        if (payload.path.endsWith('/search')) {
          const term = payload.options.term
          if (state.searchDelay[term]) await new Promise(resolve => setTimeout(resolve, state.searchDelay[term]))
          return ok({ results: { topResults: { data: term === '艺人优先' ? [artist(), song(102)] : [song(term === '后来的' ? 103 : 102), artist()] }, songs: { data: [song(term === '后来的' ? 103 : 102)] }, albums: { data: [collection('202', 'albums', '搜索到的专辑')] }, playlists: { data: payload.options.types === 'playlists' ? Array.from({length:10}, (_,i) => collection(`pl.featured${i}`, 'playlists', ['编辑精选','流行金曲','轻松聆听','今日新歌','周末时光'][i%5])) : [collection('pl.found', 'playlists', '搜索到的歌单')] }, artists: { data: [artist()] }, stations: { data: [collection('ra.123', 'stations', 'Apple Music 测试电台')] } } })
        }
        return ok({ data: [] })
      },
    }
  }, { connected: options.connected ?? true, count: options.libraryCount ?? 3, motion: options.motion ?? false, startupBlocked: options.startupBlocked ?? false })
  if ((options.connected ?? true) && options.cached !== false) {
    // A normal returning user starts from locally saved metadata. Seed it on
    // a blank same-origin page so the app itself never performs an auto sync.
    await page.route('**/__fixture-metadata', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
    await page.goto('/__fixture-metadata')
    await page.evaluate(async () => {
      const { library } = await import('/src/client/catalog.ts' as string)
      const { writeClientCache } = await import('/src/client/localCache.ts' as string)
      const snapshot=await library();await writeClientCache('fixture-account-1','library',snapshot)
      const {mediaItem}=await import('/src/client/catalog.ts' as string)
      await writeClientCache('fixture-account-1','cloud-library',{favorites:[mediaItem({id:'102',type:'songs',attributes:{name:'歌曲 102',artistName:'测试艺人',albumName:'测试专辑',durationInMillis:210000}})],favoritesPlaylist:snapshot.playlists.find((item:any)=>item.favoritesPlaylist),favoritesAt:Date.now(),favoritesSchema:2,profile:{name:'',artwork:'https://artwork.mivi.test/account/128x128.jpg'},profileAt:Date.now()})
    })
    await page.unroute('**/__fixture-metadata')
  }
  await page.goto('/')
  if (options.waitReady !== false) await expect(page.locator('.music-client')).toHaveAttribute('data-startup', 'ready')
}
