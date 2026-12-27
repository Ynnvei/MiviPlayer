import { useEffect, useState } from 'react'
import { motionArtwork } from './catalog'
import type { MediaItem } from './types'

// Resolve for the currently playing recording, independently of card visibility
// and lyric-provider matching. The fullscreen view needs the same official video.
export function useOfficialMotion(item: MediaItem, region: string) {
  const identity = `${region}:${item.key}`
  const [resolved, setResolved] = useState<{ identity: string; url?: string } | null>(null)
  useEffect(() => {
    if (!item.id) return
    let live = true
    void motionArtwork(item, region).then(url => { if (live) setResolved({ identity, url }) })
    return () => { live = false }
  }, [identity, item.id, item.video])
  return item.video || (resolved?.identity === identity ? resolved.url : undefined)
}
