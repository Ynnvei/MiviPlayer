import { useCallback, useEffect, useRef, useState } from 'react'

// Use the decoded media dimensions, including imported covers and source
// artwork whose metadata arrived without a width/height.
export function useArtworkRatio(artwork: string, video?: string) {
  const identity = `${artwork}\0${video || ''}`
  const active = useRef(identity); active.current = identity
  const [size, setSize] = useState({ identity: '', ratio: 1, video: false })
  useEffect(() => {
    let live = true
    const image = new Image()
    image.onload = () => {
      if (!live || !image.naturalWidth || !image.naturalHeight) return
      const ratio = image.naturalWidth / image.naturalHeight
      setSize(current => current.identity === identity && current.video ? current : { identity, ratio, video: false })
    }
    image.src = artwork
    return () => { live = false; image.onload = null }
  }, [artwork, identity])
  const videoSize = useCallback((width: number, height: number) => {
    if (active.current === identity && width > 0 && height > 0) setSize({ identity, ratio: width / height, video: true })
  }, [identity])
  return { ratio: size.identity === identity ? size.ratio : 1, videoSize }
}
