export function isUntimedTTML(text?: string) {
  return !!text && /<(?:tt|tt:tt)[\s>]/i.test(text) && (
    /itunes:timing\s*=\s*["'](?:None|Untimed)["']/i.test(text) || !/<(?:\w+:)?p\b[^>]*\bbegin\s*=/i.test(text)
  )
}

export const ttmlRole = (element: Element) => element.getAttributeNS('http://www.w3.org/ns/ttml#metadata', 'role') || element.getAttribute('ttm:role') || element.getAttribute('role') || ''

export function parseTimedTTML(text: string, timing?: 'song' | 'relative') {
  const xml = new DOMParser().parseFromString(text, 'application/xml')
  if (xml.querySelector('parsererror')) throw new Error('TTML 文件格式不正确')
  const fps = Number(xml.documentElement.getAttribute('ttp:frameRate') || 30)
  const absolute = timing === 'song' || (timing !== 'relative' && /music\.apple\.com\/lyric-ttml|itunes:timing\s*=/.test(text))
  const time = (stamp: string | null): number => {
    if (!stamp) return 0
    if (stamp.endsWith('ms')) return parseFloat(stamp) / 1000
    if (stamp.endsWith('s')) return parseFloat(stamp)
    if (stamp.endsWith('m')) return parseFloat(stamp) * 60
    if (stamp.endsWith('h')) return parseFloat(stamp) * 3600
    if (stamp.endsWith('f')) return parseFloat(stamp) / fps
    const parts = stamp.split(':').map(Number)
    if (parts.length === 4) return parts[0] * 3600 + parts[1] * 60 + parts[2] + parts[3] / fps
    return parts.reduce((total, part) => total * 60 + part, 0)
  }
  const annotated = (element: Element) => {
    for (let node: Element | null = element; node; node = node.parentElement) if (ttmlRole(node).startsWith('x-')) return true
    return false
  }
  const timingOf = (element: Element, fallbackDuration = 0) => {
    let base = 0
    for (let parent = element.parentElement; parent && !absolute; parent = parent.parentElement) base += time(parent.getAttribute('begin'))
    const start = base + time(element.getAttribute('begin'))
    const end = element.hasAttribute('end') ? base + time(element.getAttribute('end')) : start + (time(element.getAttribute('dur')) || fallbackDuration)
    return { start, end }
  }
  const paragraphs = [...xml.getElementsByTagNameNS('*', 'p')]
  const sentences = paragraphs.filter(p => !annotated(p)).map(element => {
    const content = element.cloneNode(true) as Element
    for (const child of content.querySelectorAll('*')) if (ttmlRole(child).startsWith('x-')) child.remove()
    return { element, text: content.textContent?.trim() || '', ...timingOf(element, 6) }
  }).filter(line => line.text).sort((a, b) => a.start - b.start)
  return { xml, sentences, timingOf }
}
