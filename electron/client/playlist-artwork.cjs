const maxBytes = 8 * 1024 * 1024;

module.exports = async function readPlaylistArtwork(source, fetchImage) {
  try {
    if (typeof source !== 'string' || source.length > 4000) return;
    const url = new URL(source);
    const cdnImage = url.hostname.endsWith('.mzstatic.com') && url.pathname.startsWith('/image/');
    const uploadedImage = /^store-\d+\.blobstore\.apple\.com$/.test(url.hostname);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || (!cdnImage && !uploadedImage)) return;
    const response = await fetchImage(url.href, {
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10_000)
    });
    const type = response.headers.get('content-type')?.split(';')[0].toLowerCase();
    if (!response.ok || !response.body || !/^image\/(jpeg|png|webp|avif|gif|heic|heif)$/.test(type || '') ||
        Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel();
      return;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) { await reader.cancel(); return; }
      chunks.push(value);
    }
    if (!length) return;
    return { type, bytes: new Uint8Array(Buffer.concat(chunks, length)) };
  } catch { return undefined; }
};
