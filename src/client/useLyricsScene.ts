import { useCallback, useLayoutEffect, useRef, useState } from 'react'

export function useLyricsScene(motion: boolean) {
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<'closed' | 'entering' | 'open' | 'leaving'>('closed')
  const layer = useRef<HTMLDivElement>(null), miniature = useRef<HTMLImageElement>(null)
  const animations = useRef<Animation[]>([]), ticket = useRef(0)
  const origin = useRef<DOMRect | null>(null), focus = useRef<HTMLElement | null>(null)
  const show = useCallback(() => {
    origin.current = miniature.current?.getBoundingClientRect() || null
    focus.current = document.activeElement as HTMLElement
    setOpen(true)
  }, [])
  const close = useCallback(() => setOpen(false), [])
  useLayoutEffect(() => {
    if (!open && phase === 'closed' && animations.current.length === 0) return
    const host = layer.current, artwork = host?.querySelector<HTMLElement>('.reference-artwork')
    const current = artwork?.getBoundingClientRect()
    const currentOpacity = host ? Number(getComputedStyle(host).opacity) : 0
    const currentClip = host ? getComputedStyle(host).clipPath : 'none'
    const currentBlur = host ? getComputedStyle(host).filter : 'none'
    const wasAnimating = animations.current.some(animation => animation.playState === 'running')
    for (const animation of animations.current) animation.cancel()
    animations.current = []
    const revision = ++ticket.current
    setPhase(open ? 'entering' : 'leaving')
    const finish = () => {
      if (revision !== ticket.current) return
      setPhase(open ? 'open' : 'closed')
      if (open) host?.focus({ preventScroll: true })
      else { const active = document.activeElement; if (!active || active === document.body || active === host || host?.contains(active)) focus.current?.focus({ preventScroll: true }) }
    }
    if (!host || !motion) { finish(); return }
    const tablet = !!host.querySelector('[data-layout=ipad]')
    const duration = open ? 680 : tablet ? 380 : 560
    const easing = 'cubic-bezier(.2,.78,.18,1)'
    const reveal = host.animate(open ? [
      { opacity: wasAnimating ? currentOpacity : 0, filter: wasAnimating ? currentBlur : 'blur(18px)', clipPath: wasAnimating ? currentClip : 'inset(18% 12% 8% 12% round 30px)' },
      { opacity: 1, filter: 'blur(0px)', clipPath: 'inset(0% 0% 0% 0% round 0px)' },
    ] : [
      { opacity: wasAnimating ? currentOpacity : 1, filter: wasAnimating ? currentBlur : 'blur(0px)', clipPath: wasAnimating ? currentClip : 'inset(0% 0% 0% 0% round 0px)' },
      { opacity: 0, filter: 'blur(14px)', clipPath: 'inset(10% 8% 7% 8% round 26px)' },
    ], { duration, easing, fill: 'both' })
    animations.current.push(reveal)
    if (artwork && origin.current && artwork.offsetWidth > 0 && artwork.offsetHeight > 0) {
      const target = artwork.getBoundingClientRect()
      const from = wasAnimating && current ? current : open ? origin.current : target
      const to = open ? target : origin.current
      const frame = (rect: DOMRect): Keyframe => {
        const scale = `scale(${rect.width / target.width},${rect.height / target.height})`
        const x = rect.left - target.left, y = rect.top - target.top
        // The tablet's pause scale is centered on the artwork. Keep the
        // scene offset outside that scale so reversals use the same rect.
        return tablet ? {
          translate: `${x + (rect.width - target.width) / 2}px ${y + (rect.height - target.height) / 2}px`,
          transform: scale, transformOrigin: 'center',
        } : {
          transform: `translate3d(${x}px,${y}px,0) ${scale}`, transformOrigin: '0 0', borderRadius: '9px',
        }
      }
      const morph = artwork.animate([frame(from), frame(to)], { duration, easing, fill: 'both' })
      animations.current.push(morph)
    }
    void reveal.finished.then(finish).catch(() => {})
    return () => { /* The next transition samples the current frame before cancelling. */ }
  }, [open, motion])
  useLayoutEffect(() => {
    if ((phase === 'open' || phase === 'closed') && animations.current[0]?.playState === 'finished') {
      for (const animation of animations.current) animation.cancel()
      animations.current = []
    }
  }, [phase])
  useLayoutEffect(() => () => { ticket.current++; for (const animation of animations.current) animation.cancel() }, [])
  return { open, phase, layer, miniature, show, close }
}
