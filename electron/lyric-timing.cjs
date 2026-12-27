const spoken = /[\p{L}\p{N}]/u
const attribute = (attrs, name) => attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(["'])(.*?)\\1`, 'i'))?.[2]

function hasWordTiming(text) {
  if (typeof text !== 'string') return false
  if (/<(?:\w+:)?tt[\s>]/i.test(text)) {
    if (/itunes:timing\s*=\s*["'](?:line|none|untimed)["']/i.test(text)) return false
    for (const [, attrs, content] of text.matchAll(/<(?:\w+:)?p\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?p\s*>/gi)) {
      if (/^x-/i.test(attribute(attrs, '(?:[\\w-]+:)?role') || '')) continue
      const starts = new Set()
      for (const [, spanAttrs, word] of content.matchAll(/<(?:\w+:)?span\b([^>]*)>([^<]*)/gi)) {
        if (/^x-/i.test(attribute(spanAttrs, '(?:[\\w-]+:)?role') || '')) continue
        const begin = attribute(spanAttrs, 'begin')
        if (begin && spoken.test(word)) starts.add(begin)
      }
      if (starts.size > 1) return true
    }
    return false
  }
  return text.split(/\r?\n/).some(line => {
    const starts = [...line.matchAll(/<(\d+:\d+(?:\.\d+)?)>([^<]*)/g)].filter(mark => spoken.test(mark[2]))
    return starts.some(mark => mark[1] !== starts[0][1])
  })
}

const escapeText = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function neteaseWordTTML(value) {
  if (typeof value !== 'string') return ''
  const paragraphs = []
  for (const row of value.split(/\r?\n/)) {
    const line = row.match(/^\[(\d+),(\d+)\](.*)$/)
    if (!line) continue
    const start = Number(line[1]), duration = Number(line[2])
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(duration) || duration <= 0) continue
    const marks = [...line[3].matchAll(/\((\d+),(\d+),\d+\)/g)]
    if (marks[0]?.index !== 0) continue
    const cues = marks.map((mark, index) => ({
      start: Number(mark[1]) - start, duration: Number(mark[2]),
      text: line[3].slice(mark.index + mark[0].length, marks[index + 1]?.index),
    }))
    if (!cues.some(cue => spoken.test(cue.text))) continue
    const valid = cues.every((cue, index) => cue.start >= 0 && cue.start < duration &&
      Number.isSafeInteger(cue.duration) && (index === 0 || cue.start >= cues[index - 1].start))
    const content = valid ? cues.map(cue =>
      `<span begin="${cue.start}ms" end="${Math.min(duration, cue.start + cue.duration)}ms">${escapeText(cue.text)}</span>`).join('')
      : escapeText(cues.map(cue => cue.text).join(''))
    paragraphs.push(`<p begin="${start}ms" end="${start + duration}ms">${content}</p>`)
  }
  const result = `<tt xmlns="http://www.w3.org/ns/ttml"><body><div>${paragraphs.join('')}</div></body></tt>`
  return hasWordTiming(result) ? result : ''
}

module.exports = { hasWordTiming, neteaseWordTTML }
