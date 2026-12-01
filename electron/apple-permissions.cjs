function appleHTTPS(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && (url.hostname === 'apple.com' || url.hostname.endsWith('.apple.com')) } catch { return false }
}

// Apple's embedded account page can need Storage Access to finish its own sign-in.
// This exception does not grant unrelated device permissions or access for other sites.
function allowAppleStorage(permission, requestingOrigin, topLevelOrigin, embeddingOrigin) {
  return ['storage-access', 'top-level-storage-access', 'mediaKeySystem'].includes(permission)
    && appleHTTPS(requestingOrigin) && appleHTTPS(topLevelOrigin)
    && (!embeddingOrigin || appleHTTPS(embeddingOrigin))
}
module.exports = { allowAppleStorage }
