import type { Track, Lyric, Preferences } from './types'

export const defaultPrefs: Preferences = { theme: 'light', fluid: true, motion: true, fontSize: 36, lyricOffset: 0, volume: 0.7, eq: Array(10).fill(0), eqEnabled: false, appleAssets: true, lyricSource: 'auto', lyricPreferenceVersion: 1 }
export function savedPreferences() {
  const saved = readSaved<Partial<Preferences>>('preferences', {})
  const allowed = [...Object.keys(defaultPrefs), 'lyricPriority']
  return Object.fromEntries(Object.entries(saved).filter(([key]) => allowed.includes(key))) as Partial<Preferences>
}
export function readSaved<T>(key: string, fallback: T): T {
  try { const value = localStorage.getItem('sequoia.' + key); return value ? JSON.parse(value) : fallback } catch { return fallback }
}
export function save(key: string, value: unknown) { try { localStorage.setItem('sequoia.' + key, JSON.stringify(value)) } catch { /* storage may be unavailable in private mode */ } }

let database: Promise<IDBDatabase> | undefined
function db() {
  return database ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('sequoia-music', 3)
    req.onupgradeneeded = () => {
      const store = req.result.objectStoreNames.contains('media') ? req.transaction!.objectStore('media') : req.result.createObjectStore('media', { keyPath: 'id' })
      const scan = store.openCursor()
      scan.onsuccess = () => { const cursor = scan.result; if (cursor) { cursor.update(lineRecord(cursor.value)); cursor.continue() } }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
type Stored = { id: string; track?: Track; file?: Blob; lyrics?: Lyric[]; songCredits?: string[]; composerName?: string; lyricParserVersion?: number; lyricMatchVersion?: number; lyricText?: string; lyricFormat?: string; lyricPolicy?: string; video?: Blob; image?: Blob; imageWidth?: number; imageHeight?: number; remoteVideo?: string; remoteVideoAt?: number; appleCheckedAt?: number; motionPolicyVersion?: number; lyricsCredit?: string; coverCredit?: string; selectedCandidate?: { provider: string; id: string } }
// Keep only original sentence text and sentence boundaries at every cache edge.
export const lyricLines = (lines: Lyric[]) => lines.map(({ text, start, end }) => ({ text, start, end }))
function lineRecord(record: Stored): Stored {
  const credit = record.lyricsCredit?.split(' · ')[0]
  return { ...record,
    ...(record.lyrics ? { lyrics: lyricLines(record.lyrics) } : {}),
    ...(record.track?.lyrics ? { track: { ...record.track, lyrics: lyricLines(record.track.lyrics) } } : {}),
    ...(credit && record.lyricsCredit?.includes(' · ') ? { lyricsCredit: `${credit} · 同步歌词` } : {}),
  }
}
export async function storeMedia(record: Stored) {
  const database = await db()
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction('media', 'readwrite'); const store = tx.objectStore('media'); const get = store.get(record.id)
    get.onsuccess = () => store.put(lineRecord({ ...get.result, ...record }))
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error)
  })
}
export async function loadMedia(): Promise<Stored[]> {
  const database = await db()
  return new Promise((resolve, reject) => {
    const req = database.transaction('media').objectStore('media').getAll()
    req.onsuccess = () => resolve(req.result.map(lineRecord)); req.onerror = () => reject(req.error)
  })
}
export async function getMedia(id: string): Promise<Stored | undefined> {
  const database = await db()
  return new Promise((resolve, reject) => {
    const request = database.transaction('media').objectStore('media').get(id)
    request.onsuccess = () => resolve(request.result ? lineRecord(request.result) : undefined); request.onerror = () => reject(request.error)
  })
}
export function formatTime(time: number) { return `${Math.floor((time || 0) / 60)}:${String(Math.floor((time || 0) % 60)).padStart(2, '0')}` }
export const LYRIC_PARSER_VERSION = 4
export function parseLyrics(text: string, duration: number, timing?: 'song' | 'relative'): Lyric[] {
  if (/<(?:tt|tt:tt)[\s>]/i.test(text)) return parseTTML(text, duration, timing)
  const offset = Number(text.match(/\[offset:([+-]?\d+)\]/)?.[1] || 0) / 1000
  const lines: Lyric[] = []
  for (const line of text.split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]
    const content = line.replace(/\[[^\]]+\]/g, '').trim()
    for (const match of stamps) if (content) lines.push({ text: content, start: Math.max(0, +match[1] * 60 + +match[2] - offset), end: duration })
  }
  lines.sort((a, b) => a.start - b.start)
  return lines.map((line, i) => ({ ...line, end: lines[i + 1]?.start ?? Math.max(duration, line.start + 5) }))
}
function parseTTML(text: string, duration: number, timing?: 'song' | 'relative'): Lyric[] {
  const xml = new DOMParser().parseFromString(text, 'application/xml')
  if (xml.querySelector('parsererror')) throw new Error('TTML 文件格式不正确')
  const fps = Number(xml.documentElement.getAttribute('ttp:frameRate') || 30)
  const absolute = timing === 'song' || (timing !== 'relative' && /music\.apple\.com\/lyric-ttml|itunes:timing\s*=/.test(text))
  const time = (s: string | null): number => {
    if (!s) return 0
    if (s.endsWith('ms')) return parseFloat(s) / 1000
    if (s.endsWith('s')) return parseFloat(s)
    if (s.endsWith('m')) return parseFloat(s) * 60
    if (s.endsWith('h')) return parseFloat(s) * 3600
    if (s.endsWith('f')) return parseFloat(s) / fps
    const parts = s.split(':').map(Number)
    if (parts.length === 4) return parts[0] * 3600 + parts[1] * 60 + parts[2] + parts[3] / fps
    return parts.reduce((total, part) => total * 60 + part, 0)
  }
  const role = (element: Element) => element.getAttribute('ttm:role') || element.getAttribute('role') || ''
  const annotated = (element: Element) => {
    for (let node: Element | null = element; node; node = node.parentElement) if (role(node).startsWith('x-')) return true
    return false
  }
  const paragraphs = [...xml.getElementsByTagNameNS('*', 'p')]
  return paragraphs.filter(p => !annotated(p)).map((p) => {
    let base = 0; let parent = p.parentElement
    while (parent && !absolute) { base += time(parent.getAttribute('begin')); parent = parent.parentElement }
    const start = base + time(p.getAttribute('begin'))
    const end = p.hasAttribute('end') ? base + time(p.getAttribute('end')) : start + (time(p.getAttribute('dur')) || 6)
    const content = p.cloneNode(true) as Element
    for (const element of [...content.querySelectorAll('*')]) if (role(element).startsWith('x-')) element.remove()
    return { text: content.textContent?.trim() || '', start, end: Math.min(end, duration || end) }
  }).filter(l => l.text).sort((a, b) => a.start - b.start)
}

export async function searchCatalog(query: string, signal: AbortSignal): Promise<Track[]> {
  const response = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({ term: query, entity: 'song', limit: '24', country: 'us' }), { signal })
  if (!response.ok) throw new Error('暂时无法连接音乐目录，请稍后重试')
  const data = await response.json()
  return data.results.filter((s: Record<string, unknown>) => s.previewUrl).map((s: Record<string, any>) => ({
    id: String(s.trackId), title: s.trackName, artist: s.artistName, album: s.collectionName,
    artwork: s.artworkUrl100.replace('100x100bb', '600x600bb'), src: s.previewUrl, duration: 30,
    fullDuration: Math.round(s.trackTimeMillis / 1000), source: 'preview', genre: s.primaryGenreName,
    year: s.releaseDate?.slice(0, 4), url: s.trackViewUrl, colors: ['#334155', '#927e94', '#ba9d88', '#414357'],
  }))
}
