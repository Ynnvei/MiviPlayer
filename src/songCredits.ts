// Keep authorship separate from lyric-provider/transcriber attribution.
export function readSongCredits(text = '', composerName = ''): string[] {
  const credits = new Map<string, Set<string>>()
  const add = (role: string, value: string) => {
    const name = value.replace(/\s+/g, ' ').trim()
    if (!name || name.length > 300 || /^(?:未知|佚名|无|暂无|unknown|n\/a|none|null|undefined|[-—/]+)$/i.test(name)) return
    const names = credits.get(role) || new Set<string>(); names.add(name); credits.set(role, names)
  }
  if (/<(?:\w+:)?tt[\s>]/i.test(text)) {
    const xml = new DOMParser().parseFromString(text, 'application/xml')
    if (!xml.querySelector('parsererror')) {
      for (const node of xml.getElementsByTagName('*')) {
        const tag = node.localName.toLowerCase()
        const role = ({ songwriter: '词曲', composer: '作曲', lyricist: '作词', arranger: '编曲', producer: '制作人' } as Record<string, string>)[tag]
        if (role && !node.closest('body')) add(role, node.textContent || '')
      }
    }
  } else {
    for (const raw of text.split(/\r?\n/)) {
      // LRC [by:] credits identify the lyric uploader, not the song's author.
      const line = raw.replace(/^(?:\s*\[\d+:\d+(?:\.\d+)?\])+\s*/, '').trim()
      const author = line.match(/^\[au\s*:\s*([^\]]+)\]$/i)
      if (author) { add('词曲', author[1]); continue }
      const match = line.match(/^(作词|作詞|填词|填詞|词|詞|作曲|曲|词曲|詞曲|编曲|編曲|制作人|製作人|Lyrics?(?:\s+by)?|Compos(?:er|ed\s+by)|Music(?:\s+by)?|Written\s+by|Arrang(?:er|ed\s+by)|Produc(?:er|ed\s+by))\s*[:：]\s*(.+)$/i)
      if (!match) continue
      const key = match[1].toLowerCase()
      const role = /词曲|詞曲|written/.test(key) ? '词曲' : /作词|作詞|填|^词$|^詞$|lyric/.test(key) ? '作词' : /编|編|arrang/.test(key) ? '编曲' : /制作|製作|produc/.test(key) ? '制作人' : '作曲'
      add(role, match[2])
    }
  }
  if (!credits.has('作曲') && !credits.has('词曲')) add('作曲', composerName)
  return ['作词', '作曲', '词曲', '编曲', '制作人'].flatMap(role => credits.has(role) ? [`${role}：${[...credits.get(role)!].join(' / ')}`] : [])
}
