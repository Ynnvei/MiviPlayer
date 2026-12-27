import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { Ref } from 'react'
import MotionArtwork from '../MotionArtwork'
import type { MediaItem } from './types'
import { artistArtwork, motionArtwork } from './catalog'
import { acquireArtwork, peekArtwork } from './artworkCache'

export const CoverMotionContext = createContext(true)
export const CoverRegionContext = createContext('')
export const CoverCacheContext = createContext('')

export default function OfficialCover({ item, className = '', imageRef, posterOverride, onDimensions, layout = 'square', still = false }: { item: MediaItem; posterOverride?: string; className?: string; imageRef?: Ref<HTMLImageElement>; onDimensions?: (width: number, height: number) => void; layout?: 'square' | 'portrait'; still?: boolean }) {
  const allowed = useContext(CoverMotionContext)
  const motion = allowed && !still
  const region = useContext(CoverRegionContext)
  const scope = useContext(CoverCacheContext)
  const holder = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false), [foreground, setForeground] = useState(!document.hidden)
  const [loaded, setLoaded] = useState<{ key: string; url?: string } | null>(null)
  const [resolvedArtwork, setResolvedArtwork] = useState<{ key: string; url: string } | null>(null)
  const [failedArtwork, setFailedArtwork] = useState('')
  const [cachedArtwork, setCachedArtwork] = useState<{ key: string; url: string } | null>(null)
  const cacheKey = `${region}:${item.key}:${layout}`
  const artworkKey = `${cacheKey}:${item.artwork}`
  const sourceArtwork = layout === 'portrait' && item.portraitArtwork ? item.portraitArtwork : resolvedArtwork?.key === artworkKey ? resolvedArtwork.url : item.artwork || './artwork/placeholder.svg'
  const cacheArtworkKey = `${scope}:${sourceArtwork}`
  const stored = item.kind === 'playlist' && item.libraryId ? cachedArtwork?.key === cacheArtworkKey ? cachedArtwork.url : peekArtwork(scope,sourceArtwork) : undefined
  const poster = (posterOverride && failedArtwork !== posterOverride ? posterOverride : undefined) || stored || (failedArtwork === sourceArtwork ? './artwork/placeholder.svg' : sourceArtwork)
  useEffect(() => {
    if (posterOverride || !visible || !scope || item.kind !== 'playlist' || !item.libraryId) return
    let live = true, release: (() => void) | undefined
    void acquireArtwork(scope,sourceArtwork).then(result => { if (!result) return; if (!live) { result.release(); return }; release = result.release; setCachedArtwork({ key: cacheArtworkKey, url: result.url }) })
    return () => { live = false; release?.() }
  }, [visible, scope, item.kind, item.libraryId, sourceArtwork, posterOverride])
  useEffect(() => {
    const node = holder.current
    if (!node) return
    const observer = new IntersectionObserver(entries => setVisible(entries[0]?.isIntersecting || false), { threshold: .1 })
    observer.observe(node)
    const changed = () => setForeground(!document.hidden)
    document.addEventListener('visibilitychange', changed)
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', changed) }
  }, [])
  useEffect(() => {
    if (!visible || !foreground || item.kind !== 'artist' || (item.artwork && !item.artwork.endsWith('/artwork/placeholder.svg') && failedArtwork !== item.artwork)) return
    let live = true
    void artistArtwork(item, region).then(url => { if (live && url) setResolvedArtwork({ key: artworkKey, url }) })
    return () => { live = false }
  }, [visible, foreground, item.kind, item.key, item.artwork, region, failedArtwork])
  useEffect(() => {
    if (!motion || !visible || !foreground || (layout === 'portrait' ? item.portraitVideo : item.video)) return
    let live = true
    void motionArtwork(item, region, layout).then(url => { if (live) setLoaded({ key: cacheKey, url }) })
    return () => { live = false }
  }, [motion, visible, foreground, item.key, item.video, item.portraitVideo, region, layout])
  const video = (layout === 'portrait' ? item.portraitVideo : item.video) || (loaded?.key === cacheKey ? loaded.url : undefined)
  const active = motion && visible && foreground && !!video
  return <span ref={holder} className={`official-cover ${className}`} data-motion={active}>
    <img ref={imageRef} src={poster} alt={`${item.title} 封面`} loading="lazy" onError={() => { if (!poster.endsWith('/artwork/placeholder.svg')) setFailedArtwork(posterOverride && failedArtwork !== posterOverride ? posterOverride : sourceArtwork) }} />
    {active && <MotionArtwork src={video!} poster={poster} motion={active} onDimensions={onDimensions} />}
  </span>
}
