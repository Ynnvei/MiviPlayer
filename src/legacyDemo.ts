// Retained only for the archived library UI; not imported by the player entry.
import type { Track, Lyric } from './types'
import catalog from './catalog.json'

const lines = [
  '把城市的声音调低',
  '让晚风慢慢靠近',
  '有些光，不必追寻',
  '它会落在你的掌心',
  '我们沿着黄昏走去',
  '把时间留在原地',
  '此刻世界如此安静',
  '只剩下你，和这段旋律',
  '让晚风慢慢靠近',
  '让每一束光，都有回音',
  '当夜色温柔地降临',
  '我们在音乐里相遇',
]
export const demoLyrics: Lyric[] = lines.map((text, i) => {
  const start = 3 + i * 6
  return { text, start, end: start + 6 }
})
export const demo: Track = {
  id: 'afterglow', title: '晚风来信', artist: 'Mivi Sessions', album: 'Afterglow · 黄昏之后',
  artwork: './artwork/afterglow.svg', src: './audio/afterglow.wav', duration: 80, source: 'demo',
  genre: 'Ambient', year: '2026', colors: ['#445368', '#a27b83', '#dba58c', '#5f576a'], lyrics: demoLyrics, video: './artwork/afterglow.webm',
}
export const seed: Track[] = [demo, ...catalog as Track[]]
