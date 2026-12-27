// Runs only inside Apple's own page. Returns player data, never session credentials.
module.exports = async function appleClientOperation(request) {
  const kit = window.MusicKit?.getInstance?.();
  if (!kit) return { error: 'page-loading' };
  let transport=window.__miviClientTransport;
  if(!transport||transport.kit!==kit)window.__miviClientTransport=transport={kit,revision:0,tail:Promise.resolve()};
  const intent=request.kind==='play'?++transport.revision:transport.revision;
  if(request.kind==='disconnect')transport.revision++;
  const current=()=>request.kind!=='play'||intent===transport.revision;
  const authorized = kit.isAuthorized === true;
  const capabilities = async (fresh = false) => {
    if (!authorized) { delete window.__miviClientCapabilities; return { subscription: null, storefront: String(kit.storefrontId || '').toLowerCase() }; }
    const cached = window.__miviClientCapabilities;
    if (!fresh && cached?.kit === kit && cached.value && typeof cached.value.subscription==='boolean' && !cached.value.error && Date.now() - cached.at < 60000) {if(kit.storefrontId!==cached.value.storefront)kit.storefrontId=cached.value.storefront;return cached.value;}
    if (!fresh && cached?.kit === kit && cached.pending) return cached.pending;
    const record = { kit, at: 0, value: null, pending: null };
    const load = (async () => {
      let subscription = null, storefront = '', error;
      try {
        const result = await (typeof kit.hasMusicSubscription === 'function' ? kit.hasMusicSubscription() : kit.hasMusicSubscription);
        subscription = typeof result === 'boolean' ? result : typeof result?.isActive === 'boolean' ? result.isActive : null;
      } catch { error = 'subscription-unavailable'; }
      try {
        const response = await kit.api.music('/v1/me/storefront');
        storefront = String(response?.data?.data?.[0]?.id || response?.data?.[0]?.id || '').toLowerCase();
        if (!/^[a-z]{2}$/.test(storefront)) throw new Error('invalid-region');
        kit.storefrontId = storefront;
      } catch { error = 'account-region-unavailable'; }
      const value = { subscription, storefront, error };
      record.value = value; record.at = Date.now(); record.pending = null;
      return value;
    })();
    record.pending = load; window.__miviClientCapabilities = record;
    return load;
  };
  let account = { subscription: null, storefront: String(kit.storefrontId || '').toLowerCase() };
  const snapshot = () => {
    const item = kit.nowPlayingItem;
    const attributes = item?.attributes || item || {};
    const artwork = attributes.artwork || item?.artwork;
    const params = attributes.playParams || item?.playParams || {};
    const rawDuration = Number(kit.currentPlaybackDuration);
    const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;
    const id = String(params.catalogId || params.id || item?.id || '');
    const playbackState = kit.playbackState, states = window.MusicKit?.PlaybackStates;
    const buffering = playbackState !== undefined && ['loading', 'seeking', 'waiting', 'stalled'].some(name => playbackState === states?.[name] || playbackState === name);
    return {
      ready: true, authorized: kit.isAuthorized === true,
      storefront: account.storefront || String(kit.storefrontId || '').toLowerCase(),
      subscription: account.subscription,
      playing: (states?.playing !== undefined && playbackState === states.playing) || playbackState === 2,
      buffering,
      ended: kit.playbackState === window.MusicKit?.PlaybackStates?.completed && kit.playbackState !== undefined,
      position: Math.max(0, Number(kit.currentPlaybackTime) || 0), duration,
      volume: Math.max(0, Math.min(1, Number(kit.volume) || 0)),
      item: item ? { id, kind: 'song', title: attributes.name || attributes.title || item?.title || '',
        artist: attributes.artistName || item?.artistName || '', album: attributes.albumName || item?.albumName || '',
        genre: Array.isArray(attributes.genreNames) ? attributes.genreNames.filter(name => typeof name === 'string' && name !== 'Music').join(' / ') : undefined,
        artwork: typeof artwork === 'string' ? artwork : artwork?.url || '',
        artworkWidth: Number(artwork?.width) || undefined, artworkHeight: Number(artwork?.height) || undefined,
        duration: (Number(attributes.durationInMillis) || duration * 1000) / 1000,
        libraryId: [item?.id, params.id].find(value => typeof value === 'string' && value.startsWith('i.')),
        catalogId: params.catalogId || (/^\d+$/.test(id) ? id : undefined) } : null,
    };
  };
  if (request.kind === 'catalog') {
    if (request.path.startsWith('/v1/me/') && !authorized) return { error: 'sign-in-required' };
    try { const response = await kit.api.music(request.path, request.options); return { resource: response.data }; }
    catch (error) { const code = error?.status || error?.statusCode; return { error: code === 401 || code === 403 ? 'permission-denied' : 'catalog-unavailable' }; }
  }
  if (['favorite','playlist-add','profile'].includes(request.kind)) {
    if (!authorized) return { error: 'sign-in-required' };
    if (request.kind === 'profile') {
      try {
        const response = await kit.api.music('/v1/me/social/profile');
        const attributes = response.data?.data?.[0]?.attributes || {};
        const art = attributes.artwork;
        let artwork;
        try { const url = new URL(art?.url); if (url.protocol === 'https:' && (url.hostname.endsWith('.mzstatic.com') || url.hostname.endsWith('.apple.com'))) artwork = { url: art.url, width: Number(art.width) || 0, height: Number(art.height) || 0 }; } catch {}
        return { name: String(attributes.name || '').slice(0,100), artwork };
      } catch { return { name: '' }; }
    }
    if (request.kind === 'favorite') {
      try {
        const favorite = request.favorite;
        const options = { method: favorite.value ? 'POST' : 'DELETE' };
        // Apple's web client reads method/body directly; public MusicKit v3
        // reads fetchOptions. Supply both forms to preserve real write verbs.
        const response = await kit.api.music('/v1/me/favorites', { [`ids[${favorite.type}]`]: favorite.id }, { ...options, fetchOptions: options });
        const status = response?.status || response?.response?.status;
        if ((status && (status < 200 || status >= 300)) || response?.data?.errors?.length) throw Error('write-rejected');
        return { updated: true, value: favorite.value };
      } catch { return { error: 'favorite-unavailable' }; }
    }
    try {
      const { playlistId, track } = request.playlist;
      const response = await kit.api.music(`/v1/me/library/playlists/${playlistId}`, { extend: 'tags' });
      const attributes = response.data?.data?.[0]?.attributes;
      if (!attributes?.canEdit || attributes.tags?.includes('favorited')) return { error: 'playlist-readonly' };
      const options = { method: 'POST', body: JSON.stringify({ data: [track] }) };
      await kit.api.music(`/v1/me/library/playlists/${playlistId}/tracks`, {}, { ...options, fetchOptions: options });
      return { added: true, playlistId };
    } catch { return { error: 'playlist-write-unavailable' }; }
  }
  if (request.kind === 'command' && request.command.operation === 'seek') {
    const cached = window.__miviClientCapabilities;
    if (cached?.kit === kit && cached.value) account = cached.value;
  } else account = await capabilities();
  if (request.kind === 'status') return snapshot();
  if (!authorized) return { error: 'sign-in-required' };
  if (request.kind === 'play') {
    if(!current())return {error:'superseded'};
    if (account.subscription === false) return { error: 'subscription-required' };
    if (account.error) return { error: account.error };
    if (account.subscription !== true) return { error: 'subscription-unavailable' };
    const restrictionError = error => /CONTENT_RESTRICTED|explicit|restricted/i.test(String(error?.reason || error?.code || error?.message || '')) ? 'explicit-content-restricted' : 'playback-unavailable';
    if (['song','librarySong'].includes(request.media.kind) && kit.queue?.isRestricted === true) {
      let explicit = request.media.explicit === true;
      const ratings = transport.ratings ||= new Map(), ratingKey = `${account.storefront}:${request.media.kind}:${request.media.id}`;
      if (!explicit && ratings.has(ratingKey)) explicit = ratings.get(ratingKey);
      else if (!explicit) {
        // Existing cached library records predate contentRating. Repair only
        // the selected song while restrictions are enabled, without resyncing.
        try {
          const path = request.media.kind === 'librarySong' ? `/v1/me/library/songs/${request.media.id}` : `/v1/catalog/${account.storefront}/songs/${request.media.id}`;
          const response = await kit.api.music(path);
          explicit = response.data?.data?.[0]?.attributes?.contentRating === 'explicit';
          if (response.data?.data?.length) { if (ratings.size >= 100) ratings.delete(ratings.keys().next().value); ratings.set(ratingKey,explicit); }
        } catch {}
      }
      if (!current()) return { error: 'superseded' };
      if (explicit) return { error: 'explicit-content-restricted' };
    }
    try {
      // This is a client playback option. Apple's license checks still decide access.
      kit.previewOnly = false;
      const matches=(item,id)=>[item?.id,item?.playParams?.id,item?.playParams?.catalogId,item?.attributes?.playParams?.id,item?.attributes?.playParams?.catalogId].includes(id);
      const queued=transport.tail.catch(()=>{}).then(async()=>{
        if(!current())return null;
        const media=request.media,items=Array.isArray(kit.queue?.items)?kit.queue.items:[];
        const index=['song','librarySong'].includes(media.kind)?items.findIndex(item=>matches(item,media.id)):-1;
        const position=media.context?.indexOf(media.id),next=position>=0?media.context[position+1]:undefined;
        const compatible=index>=0&&(next?matches(items[index+1],next):!media.context||index===items.length-1);
        let playing;
        if(compatible&&typeof kit.changeToMediaAtIndex==='function'){await kit.changeToMediaAtIndex(index);if(!current())return null;playing=Promise.resolve();}
        else {
          const options=media.context?.length>1?{[media.kind==='librarySong'?'librarySongs':'songs']:media.context,startWith:media.id}:{[media.kind]:media.id};
          await kit.setQueue(options);
          if(!current())return null;
          const loaded=Array.isArray(kit.queue?.items)?kit.queue.items:[];
          if(media.context&&loaded.length&&!loaded.some(item=>matches(item,media.id)))throw Error('target-unavailable');
          const target=media.context?loaded.findIndex(item=>matches(item,media.id)):-1;
          if(target>=0&&Number.isInteger(kit.queue?.position)&&kit.queue.position!==target&&typeof kit.changeToMediaAtIndex==='function'){await kit.changeToMediaAtIndex(target);if(!current())return null;playing=Promise.resolve();}
          else playing=Promise.resolve(kit.play());
        }
        // Audio decoding/DRM may outlive this transport command. Retain its
        // promise for this intent while allowing a newer queue edit to proceed.
        void playing.catch(()=>{});return {playing};
      });
      transport.tail=queued.then(()=>{},()=>{});
      const setup=await queued;
      if(!setup||!current())return {error:'superseded'};
      let settled = false, failed = false, playError, wake;
      const notify = () => wake?.();
      const events = ['nowPlayingItemDidChange', 'playbackStateDidChange'];
      void setup.playing.then(() => { settled = true; notify(); }, error => { failed = true; settled = true; playError = error; notify(); });
      await Promise.resolve();
      const until = Date.now() + 8000;
      let state = snapshot();
      const targeted = () => !['song','librarySong'].includes(request.media.kind) || matches(kit.nowPlayingItem, request.media.id) || state.item?.id === request.media.id;
      const previewState = () => {
        const activeAudio = typeof document === 'undefined' ? [] : [...document.querySelectorAll('audio')].filter(audio => !audio.paused && audio.currentSrc);
        const previewSource = activeAudio.some(audio => /\/AudioPreview[^/]*\//i.test(audio.currentSrc));
        const shortened = request.media.expectedDuration > 0 && state.duration > 0 && state.duration + 5 < request.media.expectedDuration && state.duration <= 95;
        return kit.previewOnly === true || kit.nowPlayingItem?.isPreview === true || previewSource || shortened;
      };
      for (const event of events) kit.addEventListener?.(event, notify);
      try {
        while (Date.now() < until && (!state.duration || !state.item || !targeted() || previewState() || (!settled && !state.playing))) {
          if (!current()) return { error: 'superseded' };
          if (failed) throw playError || new Error('playback-failed');
          await new Promise(resolve => {
            const finish = () => { clearTimeout(timer); wake = undefined; resolve(); };
            const timer = setTimeout(finish, 45);
            wake = finish;
          });
          state = snapshot();
        }
      } finally {
        for (const event of events) kit.removeEventListener?.(event, notify);
      }
      if(!current())return {error:'superseded'};
      if(failed||(!settled&&!state.playing))throw playError || new Error('playback-failed');
      if (!targeted() || !state.duration || !state.item) return { error: 'playback-unavailable' };
      if (previewState()) {
        delete window.__miviClientCapabilities;await kit.pause(); return { error: 'full-playback-unavailable' };
      }
      return state;
    } catch (error) {if(!current())return {error:'superseded'};delete window.__miviClientCapabilities;return { error: restrictionError(error) }; }
  }
  if (request.kind === 'command') {
    try {
      const command = request.command;
      if (command.operation === 'play') await kit.play();
      if (command.operation === 'pause') await kit.pause();
      if (command.operation === 'next') await kit.skipToNextItem();
      if (command.operation === 'previous') await kit.skipToPreviousItem();
      if (command.operation === 'seek') await kit.seekToTime(command.value);
      if (command.operation === 'volume') kit.volume = command.value;
      return snapshot();
    } catch { return { error: 'command-unavailable' }; }
  }
  if (request.kind === 'save') {
    try { await kit.api.music('/v1/me/library', { 'ids[songs]': request.id }, { method: 'POST', fetchOptions: { method: 'POST' } }); return { saved: true }; }
    catch { return { error: 'library-unavailable' }; }
  }
  if (request.kind === 'disconnect') { await kit.pause(); await kit.unauthorize(); delete window.__miviClientCapabilities; return snapshot(); }
  return { error: 'invalid-request' };
};
