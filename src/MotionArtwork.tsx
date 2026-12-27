import { useEffect, useRef } from 'react'
// Apple motion artwork commonly uses HLS; regular imported videos use native media playback.
export default function MotionArtwork({ src, poster, motion, onDimensions }: { src: string; poster?: string; motion: boolean; onDimensions?: (width: number, height: number) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const shouldPlay = useRef(motion); shouldPlay.current = motion && !document.hidden
  useEffect(() => {
    const el = video.current; if (!el) return
    let live = true; let cleanup = () => {}
    if (/\.m3u8(?:\?|$)/i.test(src)) {
      void import('hls.js').then(({ default: Hls }) => {
        if (!live) return
        if (!Hls.isSupported()) { if (el.canPlayType('application/vnd.apple.mpegurl')) { el.src = src; if (shouldPlay.current) void el.play().catch(() => {}) }; return }
        const hls = new Hls({ maxBufferLength: 15, backBufferLength: 0, maxMaxBufferLength: 30, capLevelToPlayerSize: true, maxBufferSize: 8 * 1000 * 1000 })
        hls.loadSource(src); hls.attachMedia(el)
        hls.on(Hls.Events.MANIFEST_PARSED, () => { if (shouldPlay.current) void el.play().catch(() => {}) })
        hls.on(Hls.Events.ERROR, (_event, data) => { if (data.fatal) { hls.destroy(); el.removeAttribute('src'); el.load() } })
        cleanup = () => hls.destroy()
      }).catch(() => {})
    } else { el.src = src; if (shouldPlay.current) void el.play().catch(() => {}) }
    return () => { live = false; cleanup(); el.pause(); el.removeAttribute('src'); el.load() }
  }, [src])
  useEffect(() => {
    const sync = () => { shouldPlay.current = motion && !document.hidden; if (!video.current) return; if (shouldPlay.current) void video.current.play().catch(() => {}); else video.current.pause() }
    sync(); document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [motion])
  return <video ref={video} poster={poster} onLoadedData={event => { event.currentTarget.dataset.ready = 'true' }} onError={event => { delete event.currentTarget.dataset.ready }} onLoadedMetadata={event => onDimensions?.(event.currentTarget.videoWidth, event.currentTarget.videoHeight)} autoPlay={motion} loop muted playsInline aria-label="动态专辑封面" />
}
