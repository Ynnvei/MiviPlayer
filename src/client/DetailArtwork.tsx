import ArtworkBackground from '../ArtworkBackground'
import { useContext, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { appleClient } from './bridge'
import { artistArtwork, mediaItem } from './catalog'
import type { CatalogResource } from './types'
import { acquireArtwork } from './artworkCache'
import { readSaved, save } from '../library'
import Cover, { CoverMotionContext } from './OfficialCover'
import type { MediaItem } from './types'

const names = { artist: '歌手主页', album: '专辑封面', playlist: '歌单封面' }
type DetailKind = keyof typeof names
type Preferences = Record<DetailKind, boolean>
const keys = Object.keys(names) as DetailKind[]

export function useDetailArtwork() {
  const [enabled, setEnabled] = useState<Preferences>(() => {
    const stored = readSaved<Partial<Preferences>>('client.detailArtwork', {})
    return { artist: stored?.artist !== false, album: stored?.album !== false, playlist: stored?.playlist !== false }
  })
  const change = (key: DetailKind, value: boolean) => {
    const next = { ...enabled, [key]: value }
    setEnabled(next)
    save('client.detailArtwork', next)
  }
  const settings = <fieldset className="detail-settings">
    <legend>沉浸式封面</legend>
    {keys.map(key => <label className="setting-row" key={key}>
      <span>{names[key]}</span><input type="checkbox" checked={enabled[key]} onChange={event => change(key, event.target.checked)}/>
    </label>)}
  </fieldset>
  return { enabled, settings }
}

const hasCover = (url?: string): url is string => !!url && !url.endsWith('/artwork/placeholder.svg')
export const editablePlaylist = (item?: MediaItem) => item?.kind === 'playlist' && !!item.libraryId && item.canEdit !== false

async function decodeCover(url: string, readable: boolean) {
  const image = new Image()
  if (readable) image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  return image
}

function sampleCover(image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d')
  if (!context) return
  try {
    context.drawImage(image, 0, 0, 1, 1)
    const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data
    if (alpha) return `rgb(${r} ${g} ${b})`
  } catch { /* Some remote covers can be displayed but cannot be sampled. */ }
}

export function useDetailCover(item: MediaItem | undefined, scope: string, region: string) {
  const original = item?.artwork, originalTone = item?.artworkColor
  const libraryId = item?.kind === 'playlist' ? item.libraryId : undefined
  const editable = editablePlaylist(item)
  const artistId = item?.kind === 'artist' ? item.catalogId || item.id : undefined
  const key = `${scope}:${item?.key}:${original}`
  const [resolved, setResolved] = useState<{ key: string; cover: string; color?: string }>()
  useEffect(() => {
    let live = true, preferredReady = false
    const leases: (() => void)[] = []
    const prepare = async (source: string, color: string | undefined, preferred: boolean) => {
      let cover = source
      if (libraryId && scope) {
        const cached = await acquireArtwork(scope, source)
        if (cached) {
          if (!live) { cached.release(); return }
          leases.push(cached.release)
          cover = cached.url
        }
      }
      if (!live || (preferredReady && !preferred)) return
      let sampled: string | undefined
      try {
        sampled = sampleCover(await decodeCover(cover, true))
      } catch {
        cover = source
        try { await decodeCover(cover, false) } catch { return }
      }
      if (!live || (preferredReady && !preferred)) return
      preferredReady ||= preferred
      setResolved({ key, cover, color: sampled || color })
    }
    if (hasCover(original)) void prepare(original, originalTone, false)
    if (editable && libraryId && scope) {
      void appleClient<CatalogResource>('catalog', { path: '/v1/me/library/playlists/' + libraryId })
        .then(response => {
          const result = response.data?.[0]
          if (!live || result?.id !== libraryId || !result.attributes?.artwork?.url) return
          const updated = mediaItem(result, true)
          if (hasCover(updated.artwork) && updated.artwork !== original) return prepare(updated.artwork, updated.artworkColor, true)
        }).catch(() => {})
    } else if (artistId && !hasCover(original)) {
      void artistArtwork({ kind: 'artist', id: artistId, catalogId: artistId }, region).then(url => {
        if (live && hasCover(url)) return prepare(url, originalTone, true)
      })
    }
    return () => { live = false; leases.forEach(release => release()) }
  }, [key, original, originalTone, libraryId, scope, editable, artistId, region])
  const ready = resolved?.key === key ? resolved : undefined
  const cover = ready?.cover || (hasCover(original) ? original : undefined)
  const tone = item ? { '--cover-tone': ready?.color || originalTone || '#595959' } as CSSProperties : undefined
  return { cover, tone }
}

type HeroProps = {
  item: MediaItem
  tools: ReactNode
  actions: ReactNode
  subtitle?: ReactNode
  count?: number
  backdrop?: string
}

export function DetailHero({ item, tools, actions, subtitle, count, backdrop }: HeroProps) {
  const [expanded, setExpanded] = useState(false)
  const allowed = useContext(CoverMotionContext)
  const hero = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(hero.current!)
    return () => observer.disconnect()
  }, [])
  const artist = item.kind === 'artist'
  useEffect(() => {
    const image = hero.current!
    const viewport = image.closest<HTMLElement>('.client-scroll')
    if (!viewport || !allowed) return
    let height = image.offsetHeight
    const update = () => {
      const progress = Math.min(1, Math.max(0, viewport.scrollTop / Math.max(1, height)))
      const blur = (artist ? 22 : 15) * progress
      if (artist) image.style.filter = progress ? `blur(${blur.toFixed(2)}px)` : 'none'
      else image.style.setProperty('--jacket-scroll-blur', blur.toFixed(2) + 'px')
    }
    const observer = new ResizeObserver(() => { height = image.offsetHeight; update() })
    observer.observe(image)
    viewport.addEventListener('scroll', update, { passive: true })
    update()
    return () => {
      observer.disconnect()
      viewport.removeEventListener('scroll', update)
      image.style.removeProperty('filter')
      image.style.removeProperty('--jacket-scroll-blur')
    }
  }, [allowed, artist])
  const details = [item.genre, item.year && `${item.year}年`, count && `${count} 首歌曲`].filter(Boolean)
  return <header className={`detail-hero ${artist ? 'artist-hero' : 'collection-intro'}`}>
    <div ref={hero} className="detail-image" data-square={!artist} aria-label={`${item.title} 封面`}>
      <ArtworkBackground artwork={backdrop || item.artwork} moving={allowed && visible} frameRate={60} style="mesh"/>
      <Cover item={item} posterOverride={backdrop} still={editablePlaylist(item)} layout="square" className={artist ? 'artist-portrait' : ''}/>
    </div>
    <div className="detail-tools">{tools}</div>
    <div className="detail-title">
      <h1>{item.title}</h1>
      {subtitle && <p className="collection-curator">{subtitle}</p>}
      {details.length > 0 && <p className="detail-metadata">{details.join(' · ')}</p>}
      <div className="detail-actions">{actions}</div>
    </div>
    {item.description && <div className="detail-description" data-expanded={expanded}>
      <p>{item.description}</p>
      {item.description.length > 60 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? '收起' : '更多'}</button>}
    </div>}
  </header>
}
