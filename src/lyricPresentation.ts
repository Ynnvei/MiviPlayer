import type { Lyric, MediaQuery } from './types'

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

// Some LRC providers timestamp the song header and writer credits as if they
// were sung lines. Leave their raw text available for the creator footer.
export function singingLyrics(lines: Lyric[], song: Pick<MediaQuery, 'title' | 'artist'>) {
  const title = normalize(song.title)
  const artistTokens = song.artist.match(/[\p{Script=Han}]{2,}|[A-Za-z]{3,}/gu)?.map(normalize) || []
  let first = 0
  for (const line of lines) {
    if (line.start > 20) break
    const text = line.text.trim()
    const credit = /^(?:作词|作詞|填词|填詞|词|詞|作曲|曲|词曲|詞曲|编曲|編曲|制作人|製作人|演唱|歌手|Lyrics?(?:\s+by)?|Compos(?:er|ed\s+by)|Written\s+by|Produc(?:er|ed\s+by)|Arrang(?:er|ed\s+by))\s*[:：]/i.test(text)
    const header = text.match(/^(.+?)\s*[-–—]\s*(.+)$/)
    const titleAndArtist = header && title && normalize(header[1]) === title && artistTokens.some(token => normalize(header[2]).includes(token))
    if (!credit && !titleAndArtist) break
    first++
  }
  return first ? lines.slice(first) : lines
}
