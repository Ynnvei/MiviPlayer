import { useEffect, useState } from 'react'
import type { Ref } from 'react'
import MotionArtwork from './MotionArtwork'

const placeholder = './artwork/placeholder.svg'

export default function PlaybackArtwork({ artwork, alt, video, motion, visible = true, imageRef, onDimensions }: { artwork: string; alt: string; video?: string; motion: boolean; visible?: boolean; imageRef?: Ref<HTMLImageElement>; onDimensions?: (width: number, height: number) => void }) {
  const source = artwork || placeholder
  const [layers, setLayers] = useState([{ source, video, id: 0 }])
  const poster = layers[layers.length - 1]
  useEffect(() => {
    if (source === poster.source) {
      if (poster.video !== video) setLayers(previous => previous.map(layer => layer === poster ? { ...layer, video } : layer))
      return
    }
    const image = new Image()
    let live = true
    image.src = source
    const show = (next: string) => {
      if (!live || next === poster.source) return
      setLayers(previous => {
        const layer = { source: next, video, id: poster.id + 1 }
        return motion && visible ? [...previous, layer] : [layer]
      })
    }
    void image.decode().then(() => show(source), () => show(placeholder))
    return () => { live = false }
  }, [source, video, poster, motion, visible])
  useEffect(() => {
    if (layers.length < 2) return
    if (!motion || !visible) { setLayers([poster]); return }
    const timer = window.setTimeout(() => setLayers([poster]), 240)
    return () => window.clearTimeout(timer)
  }, [layers, poster, motion, visible])
  return <div className="playback-artwork">
    {layers.map(layer => <div key={layer.id} className="playback-artwork-layer" data-fade={layer.id > 0 && motion && visible}>
      <img ref={layer === poster ? imageRef : undefined} src={layer.source} alt={layer === poster ? alt : ''} onError={event => {
        if (layer.source !== placeholder && !event.currentTarget.src.endsWith('/artwork/placeholder.svg')) event.currentTarget.src = placeholder
      }}/>
      {layer.video && visible && <MotionArtwork key={layer.video} src={layer.video} poster={layer.source} motion={motion && layer === poster && layer.source === source}
        onDimensions={layer === poster && layer.source === source ? onDimensions : undefined} />}
    </div>)}
  </div>
}
