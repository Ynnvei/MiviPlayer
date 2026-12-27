import { useEffect, useState } from 'react'

export async function decodeCover(url: string, readable: boolean) {
  const image = new Image()
  if (readable) image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  return image
}

export function sampleCover(image: HTMLImageElement) {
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

export function useArtworkTone(artwork?: string, fallback?: string) {
  const [sample, setSample] = useState<string>()
  useEffect(() => {
    if (!artwork || artwork.endsWith('/artwork/placeholder.svg')) { setSample(undefined); return }
    let live = true
    void decodeCover(artwork, true).then(image => {
      if (live) setSample(sampleCover(image) || fallback)
    }, () => { if (live) setSample(fallback) })
    return () => { live = false }
  }, [artwork, fallback])
  return sample || fallback
}
