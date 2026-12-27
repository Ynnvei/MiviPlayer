import { clearArtworkCache } from './artworkCache'
// Metadata only. Apple credentials and audio are never written to this store.
type RecordValue<T> = { id: string; scope: string; at: number; data: T }
type Change = { scope: string; key?: string; record?: RecordValue<any> }
const memory = new Map<string,RecordValue<any>>(), pending = new Map<string,Promise<RecordValue<any>|undefined>>()
const cleared = new Set<string>(), listeners = new Set<(change:Change)=>void>()
const remember = (key:string,record:RecordValue<any>) => {memory.delete(key);memory.set(key,record);while(memory.size>80)memory.delete(memory.keys().next().value!)}
export function peekClientCache<T>(scope:string,key:string):RecordValue<T>|undefined {return cleared.has(scope)?undefined:memory.get(`${scope}:${key}`)}
export function observeClientCache(listener:(change:Change)=>void){listeners.add(listener);return()=>{listeners.delete(listener)}}
let opening: Promise<IDBDatabase> | undefined
function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('mivi-client-metadata', 1)
    request.onupgradeneeded = () => { request.result.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('scope', 'scope') }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => { opening = undefined; reject(request.error) }
  })
}
export async function readClientCache<T>(scope: string, key: string): Promise<RecordValue<T> | undefined> {
  if (!scope || cleared.has(scope)) return
  const id=`${scope}:${key}`,saved=memory.get(id);if(saved)return saved
  const existing=pending.get(id);if(existing)return existing
  const task=(async()=>{try {const db=await database();const record=await new Promise<RecordValue<T>|undefined>((resolve,reject)=>{const r=db.transaction('snapshots').objectStore('snapshots').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});if(cleared.has(scope))return;const latest=memory.get(id);if(latest)return latest;if(record)remember(id,record);return record}catch{return}})().finally(()=>{pending.delete(id)})
  pending.set(id,task);return task
}
export async function writeClientCache<T>(scope: string, key: string, data: T) {
  if (!scope || cleared.has(scope)) return
  const record={id:`${scope}:${key}`,scope,data,at:Date.now()};remember(record.id,record);listeners.forEach(listener=>listener({scope,key,record}))
  try { const db = await database();if(cleared.has(scope))return; await new Promise<void>((resolve, reject) => { const tx = db.transaction('snapshots', 'readwrite'); tx.objectStore('snapshots').put(record); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) }) } catch { /* Data stays in memory if local storage is unavailable. */ }
}
export async function clearClientCache(scope: string) {
  if (!scope) return
  cleared.add(scope);for(const [key,record] of memory)if(record.scope===scope)memory.delete(key);listeners.forEach(listener=>listener({scope}))
  await clearArtworkCache(scope)
  try { const db = await database(); await new Promise<void>((resolve, reject) => { const tx = db.transaction('snapshots', 'readwrite'), r = tx.objectStore('snapshots').index('scope').openCursor(IDBKeyRange.only(scope)); r.onsuccess = () => { const c = r.result; if (c) { c.delete(); c.continue() } }; tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) }) } catch {}
}
