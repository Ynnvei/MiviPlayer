import { parseTimedTTML, ttmlRole } from './ttmlLyrics'
import type { Lyric } from './types'

const spoken = /[\p{L}\p{N}]/u
const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const words = new Intl.Segmenter(undefined, { granularity: 'word' })
const key = (start: number, text: string) => `${start.toFixed(3)}\n${text.trim()}`
const lrcTime = (stamp: string) => stamp.split(':').reduce((time, part) => time * 60 + Number(part), 0)

function readCues(raw: string, absolute: boolean) {
  const result = new Map<string, Lyric[]>()
  if (/<(?:tt:)?tt[\s>]/i.test(raw)) {
    let parsed: ReturnType<typeof parseTimedTTML>
    try { parsed = parseTimedTTML(raw, absolute ? 'song' : undefined) }
    catch { return result }

    for (const { element, start: lineStart, text: sentence } of parsed.sentences) {
      for (const child of element.querySelectorAll('*')) {
        if (ttmlRole(child).startsWith('x-')) child.remove()
      }
      const cues: Lyric[] = []
      const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      let prefix = ''
      let previousSpan: Element | undefined
      let missingWordTiming = false
      while (walk.nextNode()) {
        const text = walk.currentNode.textContent || ''
        const span = walk.currentNode.parentElement?.closest('[begin]')
        if (!span || span === element || !element.contains(span) || !text.trim()) {
          if (spoken.test(text)) missingWordTiming = true
          if (cues.length) cues[cues.length - 1].text += text
          else prefix += text
          continue
        }
        if (span === previousSpan) cues[cues.length - 1].text += text
        else cues.push({ text: prefix + text, ...parsed.timingOf(span) })
        previousSpan = span
        prefix = ''
      }
      if (!missingWordTiming && cues.length) result.set(key(lineStart, sentence), cues)
    }
  } else if (raw.includes('<')) {
    const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/)?.[1] || 0) / 1000
    for (const row of raw.split(/\r?\n/)) {
      const stamp = row.match(/\[(\d+:\d+(?:\.\d+)?)\]/)
      if (!stamp) continue
      const marks = [...row.matchAll(/<(\d+:\d+(?:\.\d+)?)>([^<]*)/g)]
      const cues = marks.map((mark, index) => ({
        text: mark[2], start: lrcTime(mark[1]) - offset,
        end: marks[index + 1] ? lrcTime(marks[index + 1][1]) - offset : 0,
      })).filter(cue => cue.text)
      if (cues.length) result.set(key(Math.max(0, lrcTime(stamp[1]) - offset), cues.map(cue => cue.text).join('')), cues)
    }
  }
  return result
}

function matchCues(line: Lyric, cues: Lyric[] | undefined) {
  if (!cues?.length || !cues.every((cue, index) => Number.isFinite(cue.start) &&
    cue.start >= line.start - .05 && cue.start < line.end && (!index || cue.start >= cues[index - 1].start))) return

  const sung = cues.filter(cue => spoken.test(cue.text))
  const singleWord = sung.length === 1 && (eastAsian.test(line.text)
    ? Array.from(graphemes.segment(line.text)).filter(({ segment }) => spoken.test(segment)).length === 1
    : Array.from(words.segment(line.text)).filter(segment => segment.isWordLike).length === 1)
  if (!singleWord && !sung.some(cue => cue.start > sung[0].start)) return

  // A missing end runs until the next onset. Keep explicit rests between cues.
  return cues.map((cue, index) => {
    const start = Math.max(line.start, cue.start)
    const limit = Math.min(line.end, cues[index + 1]?.start ?? line.end)
    return { text: cue.text, start, end: Math.max(start, Math.min(limit, cue.end > cue.start ? cue.end : limit)) }
  })
}

export function readLyricWordTiming(lines: readonly Lyric[], raw: string, absolute: boolean) {
  const cues = readCues(raw, absolute)
  return lines.map(line => matchCues(line, cues.get(key(line.start, line.text))))
}
