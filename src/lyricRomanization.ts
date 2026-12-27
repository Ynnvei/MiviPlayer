import { parseTimedTTML, ttmlRole } from './ttmlLyrics'
import type { Lyric, Track } from './types'

const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const hangul = /\p{Script=Hangul}/u
const han = /\p{Script=Han}/u
const xmlNamespace = 'http://www.w3.org/XML/1998/namespace'
const iTunesNamespace = 'http://music.apple.com/lyric-ttml-internal'
const romanRole = /^(?:x-roman(?:ization)?|x-transliteration)$/i
const cantoneseWords = /[佢喺嘅哋冇咗唔嚟嗰嘢乜啲咁噉搵嬲諗啱睇]/u
const mandarinWords = /怎[么麼]|什[么麼]|咱[们們]|[这這那哪][儿兒]/u

export const romanizationLanguages = { yue: '粤语 · 粤拼', zh: '普通话 · 拼音', ja: '日语 · 罗马字', ko: '韩语 · 罗马字' }
export type RomanizationLanguage = keyof typeof romanizationLanguages
export function isRomanizationLanguage(value: unknown): value is RomanizationLanguage {
  return typeof value === 'string' && Object.hasOwn(romanizationLanguages, value)
}
export const romanizationSongKey = (track: Pick<Track, 'id' | 'album'>) => `${track.id}\n${track.album}`
export type RomanizationInput = { text: string; language: RomanizationLanguage }
export type RomanizationRequest = { id: number; inputs: (RomanizationInput | undefined)[] }
export type RomanizationResult = { id: number; readings: string[] }
type SuppliedReading = { text: string; language: string }

function romanText(element: Element) {
  const copy = element.cloneNode(true) as Element
  for (const child of copy.querySelectorAll('*')) if (ttmlRole(child).startsWith('x-')) child.remove()
  const text = copy.textContent?.trim().replace(/\s+/g, ' ') || ''
  return /\p{Script=Latin}/u.test(text) && !/(?=\p{L})\P{Script=Latin}/u.test(text) ? text : ''
}

function inheritedLanguage(element: Element) {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const language = node.getAttributeNS(xmlNamespace, 'lang')
    if (language) return language
  }
  return ''
}

function languageOf(tag: string): RomanizationLanguage | undefined {
  const value = tag.trim().toLowerCase().replaceAll('_', '-')
  if (/^(?:yue|zh-yue|zh-(?:(?:hant|hans)-)?(?:hk|mo)|cantonese|[粤粵][语語]|[广廣][东東][话話])(?:-|$)/.test(value)) return 'yue'
  if (/^(?:cmn|zh-cmn|zh-(?:(?:hant|hans)-)?(?:cn|tw|sg)|mandarin|普通[话話]|[国國][语語])(?:-|$)/.test(value)) return 'zh'
  if (/^(?:ja|jpn)(?:-|$)/.test(value)) return 'ja'
  if (/^(?:ko|kor)(?:-|$)/.test(value)) return 'ko'
}

const matchKey = ({ start, text }: Pick<Lyric, 'start' | 'text'>) => `${start}\n${text}`

function readSource(track: Pick<Track, 'lyricText' | 'lyricsProvider'>) {
  const raw = track.lyricText || ''
  const matches = new Map<string, { language: string; readings: SuppliedReading[] }[]>()
  if (!/<(?:tt|tt:tt)[\s>]/i.test(raw)) {
    return { matches, language: raw.match(/^\[(?:la|lang|language):\s*([^\]\r\n]+)\]/im)?.[1] || '' }
  }

  const { xml, sentences } = parseTimedTTML(raw, track.lyricsProvider === 'apple' ? 'song' : undefined)
  const sidecar = new Map<string, SuppliedReading[]>()
  for (const group of xml.getElementsByTagNameNS('*', 'transliteration')) {
    for (const entry of group.getElementsByTagNameNS('*', 'text')) {
      const key = entry.getAttribute('for')
      const reading = romanText(entry)
      if (!key || !reading) continue
      const readings = sidecar.get(key) || []
      readings.push({ text: reading, language: inheritedLanguage(entry) })
      sidecar.set(key, readings)
    }
  }
  for (const sentence of sentences) {
    const { element } = sentence
    const key = matchKey(sentence)
    const entries = matches.get(key) || []
    const lineID = element.getAttributeNS(iTunesNamespace, 'key') || element.getAttribute('itunes:key') || element.getAttributeNS(xmlNamespace, 'id') || ''
    const inline = [...element.children].filter(child => romanRole.test(ttmlRole(child)))
      .map(child => ({ text: romanText(child), language: child.getAttributeNS(xmlNamespace, 'lang') || '' })).filter(reading => reading.text)
    entries.push({ language: inheritedLanguage(element), readings: [...inline, ...(sidecar.get(lineID) || [])] })
    matches.set(key, entries)
  }
  return { matches, language: inheritedLanguage(xml.documentElement) }
}

export function prepareRomanization(track: Pick<Track, 'lyrics' | 'lyricText' | 'lyricsProvider' | 'title' | 'album' | 'artist' | 'genre'>, override?: RomanizationLanguage) {
  const lines = track.lyrics || []
  let source: ReturnType<typeof readSource> | undefined
  try { source = readSource(track) } catch { /* The original sentences may still be available from cache. */ }
  const songDescription = `${track.title} ${track.album} ${track.genre || ''}`
  const markedMandarin = /普通[话話]|[国國][语語](?:版|流行)|mandarin|mandopop/i.test(songDescription)
  const markedCantonese = /[粤粵][语語]|[广廣][东東][话話]|cantonese|cantopop|hk[- ]pop/i.test(songDescription)
  const hasKana = lines.some(line => kana.test(line.text))
  const hasHangul = lines.some(line => hangul.test(line.text))
  const hasCantoneseWords = lines.some(line => cantoneseWords.test(line.text))
  const songLanguage = languageOf(source?.language || '') || (markedMandarin ? 'zh' : markedCantonese ? 'yue' : undefined)
    || (hasCantoneseWords ? 'yue' : hasKana && !hasHangul ? 'ja' : undefined)
    || (lines.some(line => mandarinWords.test(line.text)) ? 'zh' : undefined)
  const supplied: string[] = []
  let needsLanguage = false
  const inputs = lines.map((line, index): RomanizationInput | undefined => {
    const fromSource = source?.matches.get(matchKey(line))?.shift()
    const text = line.text.normalize('NFKC')
    const tag = fromSource?.language || ''
    const lineLanguage = languageOf(tag)
    const hasHan = han.test(text)
    const taggedReading = fromSource?.readings.map(reading => languageOf(reading.language)).find(Boolean)
    const language = hangul.test(text) ? 'ko' : kana.test(text) ? 'ja'
      : hasHan ? override || lineLanguage || taggedReading || songLanguage : undefined
    const readings = fromSource?.readings.filter(reading => reading.text !== text.trim()) || []
    const matching = language && readings.find(reading => languageOf(reading.language) === language)
    // Plain Chinese tags also occur on Cantonese songs. With a Cantonese hint or an explicit override, an unlabelled supplied reading is ambiguous.
    const unlabelled = language && language !== 'yue' && !override ? readings.find(reading => !languageOf(reading.language)) : undefined
    supplied[index] = matching?.text || unlabelled?.text || ''
    if (supplied[index]) return
    if (language) return { text, language }
    if (hasHan) needsLanguage = true
  })
  return { supplied, inputs, needsLanguage }
}
