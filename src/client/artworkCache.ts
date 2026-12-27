type Entry = { url: string; references: number; at: number }
const memory = new Map<string,Entry>(), pending = new Map<string,Promise<Entry | undefined>>()
const epochs = new Map<string,number>()
const valid = (source: string) => { try { return new URL(source).protocol === 'https:' } catch { return false } }
const keyFor = (scope: string, source: string) => `${scope}:${source}`
function trim(except = '') {
  if (memory.size <= 160) return
  const candidates = [...memory.entries()].filter(([key,item]) => key !== except && !item.references).sort((a,b) => a[1].at-b[1].at)
  for (const [key,item] of candidates) { if (memory.size <= 160) break; memory.delete(key); URL.revokeObjectURL(item.url) }
}
async function lookup(scope: string, source: string, download: boolean): Promise<Entry | undefined> {
  if (!scope || !valid(source)) return
  const key = keyFor(scope,source), current = memory.get(key)
  if (current) { current.at = Date.now(); return current }
  const taskKey = `${key}:${download}`, existing = pending.get(taskKey)
  if (existing) return existing
  const epoch = epochs.get(scope) || 0
  const task = (async () => {
    let cache: Cache | undefined, response: Response | undefined
    try { cache = await caches.open(`mivi-playlist-artwork-${scope}`); response = await cache.match(source) } catch {}
    let fresh = false
    if (!response && download) { try { const reply = await fetch(source, { credentials: 'omit', mode: 'cors', signal: AbortSignal.timeout(7000) }); if (reply.ok) { response = reply; fresh = true } } catch {} }
    if (!response && download && window.desktop?.playlistArtwork) {
      const reply = await window.desktop.playlistArtwork(source).catch(() => undefined)
      if (reply) {
        response = new Response(reply.bytes, { headers: { 'Content-Type': reply.type } })
        fresh = true
      }
    }
    if (!response || (epochs.get(scope) || 0) !== epoch) return
    const blob = await response.blob()
    if (!blob.type.startsWith('image/') || blob.size > 8*1024*1024 || !blob.size) return
    if (fresh && cache && (epochs.get(scope) || 0) === epoch) {
      await cache.put(source,new Response(blob,{headers:{'Content-Type':blob.type}})).catch(() => {})
      const keys = await cache.keys().catch(() => [])
      if (keys.length > 256) await Promise.all(keys.slice(0,keys.length-256).map(key => cache!.delete(key)))
    }
    if ((epochs.get(scope) || 0) !== epoch) return
    const previous = memory.get(key)
    if (previous) return previous
    const entry = { url: URL.createObjectURL(blob), references: 0, at: Date.now() }
    memory.set(key,entry); trim(key); return entry
  })().catch(() => undefined).finally(() => { pending.delete(taskKey) })
  pending.set(taskKey,task)
  return task
}
export function peekArtwork(scope: string, source: string) { return memory.get(keyFor(scope,source))?.url }
export async function acquireArtwork(scope: string, source: string) {
  const entry = await lookup(scope,source,true)
  if (!entry) return
  entry.references++; entry.at = Date.now()
  return { url: entry.url, release: () => { entry.references = Math.max(0,entry.references-1); trim() } }
}
export function warmPlaylistArtwork(scope: string, sources: string[]) { for (const source of sources.slice(0,20)) void lookup(scope,source,false) }
export async function clearArtworkCache(scope: string) {
  epochs.set(scope,(epochs.get(scope) || 0)+1)
  for (const [key,entry] of memory) if (key.startsWith(scope+':')) { memory.delete(key); URL.revokeObjectURL(entry.url) }
  try { await caches.delete(`mivi-playlist-artwork-${scope}`) } catch {}
}
