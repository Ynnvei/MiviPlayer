const validID = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,180}$/.test(value);
const appleURL = value => { try { const url = new URL(value); return url.protocol === 'https:' && (url.hostname === 'apple.com' || url.hostname.endsWith('.apple.com')); } catch { return false; } };

function catalogRequest(input) {
  if (!input || typeof input.path !== 'string' || input.path.length > 500 || /[\\?#\x00-\x20]/.test(input.path)) throw new Error('invalid-request');
  const allowed = /^\/v1\/(?:me\/(?:storefront|recommendations|library\/playlists\/[a-zA-Z0-9._-]+|library\/(?:songs|albums|artists|playlists)(?:\/[a-zA-Z0-9._-]+\/tracks)?)|catalog\/[a-z]{2}\/(?:search|charts|artists\/[a-zA-Z0-9._-]+\/view\/(?:latest-release|top-songs|full-albums|compilation-albums|singles|playlists|live-albums|appears-on-albums|similar-artists)|(?:songs|albums|playlists|artists|stations)\/[a-zA-Z0-9._-]+(?:\/(?:tracks|albums|lyrics))?))$/;
  const syllableLyrics = /^\/v1\/catalog\/[a-z]{2}\/songs\/\d+\/syllable-lyrics$/;
  if ((!allowed.test(input.path) && !syllableLyrics.test(input.path)) || input.path.includes('..')) throw new Error('invalid-request');
  const options = {};
  for (const [key, value] of Object.entries(input.options || {})) {
    if (input.path === '/v1/me/recommendations' &&
        ((key === 'name' && value === 'listen-now') ||
         (key === 'platform' && value === 'web') ||
         (key === 'timezone' && typeof value === 'string' && /^[+-](0[0-9]|1[0-4]):[0-5][0-9]$/.test(value)) ||
         (key === 'format[resources]' && value === 'map') ||
         (key === 'include[personal-recommendation]' && value === 'contents,primary-content') ||
         (key === 'include[library-playlists]' && value === 'catalog'))) {
      options[key] = value;
      continue;
    }
    if (!['term', 'types', 'limit', 'offset', 'include', 'extend', 'l', 'with', 'views'].includes(key)) throw new Error('invalid-request');
    if (key === 'with' && (!input.path.endsWith('/search') || value !== 'topResults')) throw new Error('invalid-request');
    if (key === 'views' && (!/^\/v1\/catalog\/[a-z]{2}\/artists\/[a-zA-Z0-9._-]+$/.test(input.path) || typeof value !== 'string' || !value.split(',').every(view => ['latest-release','top-songs','full-albums','compilation-albums','singles','playlists','live-albums','appears-on-albums','similar-artists'].includes(view)))) throw new Error('invalid-request');
    if (key === 'limit' || key === 'offset') {
      const number = Number(value);
      if (!Number.isInteger(number) || number < 0 || number > (key === 'limit' ? 100 : 100000)) throw new Error('invalid-request');
      options[key] = number;
    } else {
      if (typeof value !== 'string' || value.length > 500 || /[\x00-\x1f]/.test(value)) throw new Error('invalid-request');
      options[key] = value;
    }
  }
  return { path: input.path, options };
}

function playRequest(input) {
  if (!input || !['song', 'album', 'playlist', 'station'].includes(input.kind) || !validID(input.id)) throw new Error('invalid-request');
  const expectedDuration = Number(input.expectedDuration || 0);
  if (!Number.isFinite(expectedDuration) || expectedDuration < 0 || expectedDuration > 86400) throw new Error('invalid-request');
  // MusicKit supports librarySong, but not libraryPlaylist. The playlist
  // option detects p.* library IDs itself and also accepts public pl.* IDs.
  const kind = input.library === true && input.kind === 'song' ? 'librarySong' : input.kind;
  let context;
  if(input.context!==undefined){
    if(input.kind!=='song'||!Array.isArray(input.context)||input.context.length>24||!input.context.length)throw new Error('invalid-request');
    const pattern=kind==='librarySong'?/^i\.[a-zA-Z0-9]+$/:/^\d+$/;
    if(input.context.some(id=>typeof id!=='string'||!pattern.test(id))||!input.context.includes(input.id))throw new Error('invalid-request');
    context=[...new Set(input.context)];
  }
  if(input.explicit!==undefined&&typeof input.explicit!=='boolean')throw new Error('invalid-request');
  return { kind, id: input.id, expectedDuration, ...(context?{context}:{}), ...(input.explicit?{explicit:true}:{}) };
}

function commandRequest(input) {
  if (!input || !['play', 'pause', 'next', 'previous', 'seek', 'volume'].includes(input.operation)) throw new Error('invalid-request');
  if (input.operation === 'seek' || input.operation === 'volume') {
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 0 || value > (input.operation === 'volume' ? 1 : 86400)) throw new Error('invalid-request');
    return { operation: input.operation, value };
  }
  return { operation: input.operation };
}
function favoriteRequest(input) {
  if (!input || !['song','album','artist','playlist'].includes(input.kind) || typeof input.value !== 'boolean' || !validID(input.id)) throw new Error('invalid-request');
  const library = input.library === true;
  if (library ? !(['song','album','playlist'].includes(input.kind) && /^[iap]\.[a-zA-Z0-9]+$/.test(input.id)) : input.kind === 'playlist' ? !/^pl\.[a-zA-Z0-9._-]+$/.test(input.id) : !/^\d+$/.test(input.id)) throw new Error('invalid-request');
  return { id: input.id, type: `${library ? 'library-' : ''}${input.kind}s`, value: input.value };
}
function playlistTrackRequest(input) {
  if (!input || !/^p\.[a-zA-Z0-9]+$/.test(input.playlistId || '') || !validID(input.id)) throw new Error('invalid-request');
  const library = input.library === true;
  if (library ? !/^i\.[a-zA-Z0-9]+$/.test(input.id) : !/^\d+$/.test(input.id)) throw new Error('invalid-request');
  return { playlistId: input.playlistId, track: { id: input.id, type: library ? 'library-songs' : 'songs' } };
}
module.exports = { validID, appleURL, catalogRequest, playRequest, commandRequest, favoriteRequest, playlistTrackRequest };
