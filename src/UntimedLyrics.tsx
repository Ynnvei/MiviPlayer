import type { Lyric } from './types'

export default function UntimedLyrics({ lyrics, visible, romanization }: { lyrics: Lyric[]; visible: boolean; romanization?: string[] }) {
  if (!visible) return null
  return <div className="reference-lyrics untimed-lyrics" role="region" aria-label="歌词" tabIndex={0}>
    {lyrics.map((line, index) => <p key={index}>{line.text}{romanization?.[index] && <small>{romanization[index]}</small>}</p>)}
  </div>
}
