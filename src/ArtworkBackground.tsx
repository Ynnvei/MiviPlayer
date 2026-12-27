import { useEffect, useRef } from 'react'
import { createAmlFlow } from './artworkAmlFlow'
import type { BackgroundStyle } from './types'

export default function ArtworkBackground({ artwork, moving, transition = moving, frameRate = 60, style = 'mesh' }: { artwork: string; moving: boolean; transition?: boolean; frameRate?: number; style?: BackgroundStyle }) {
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<ReturnType<typeof createAmlFlow> | null>(null)
  useEffect(() => {
    if (!host.current) return
    engine.current = createAmlFlow(host.current, style, moving, frameRate, transition)
    return () => { engine.current?.dispose(); engine.current = null }
  }, [style])
  useEffect(() => { engine.current?.moving(moving) }, [moving])
  useEffect(() => { engine.current?.transitions(transition) }, [transition])
  useEffect(() => { engine.current?.frameRate(frameRate) }, [frameRate])
  useEffect(() => { engine.current?.artwork(artwork) }, [artwork, style])
  return <div ref={host} className="artwork-background" data-style={style} aria-hidden="true" />
}
