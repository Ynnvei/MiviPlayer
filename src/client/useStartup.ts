import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const enterDuration = 800

async function prepareImages(root: HTMLElement) {
  // Opacity keeps the real layout measurable while the startup screen covers it.
  // Eagerly load only the first viewport; offscreen shelves and videos stay lazy.
  const images = [...root.querySelectorAll<HTMLImageElement>('img')].filter(image => {
    const box = image.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth
  })
  await Promise.all(images.map(async image => {
    image.loading = 'eager'
    if (!image.complete) await new Promise<void>(resolve => {
      const done = () => { image.removeEventListener('load', done); image.removeEventListener('error', done); resolve() }
      image.addEventListener('load', done); image.addEventListener('error', done)
      if (image.complete) done()
    })
    // A failed remote image uses the cover component's normal placeholder.
    await image.decode().catch(() => {})
  }))
}

export function useStartup(prepared: boolean, resourceError: string, motion: boolean) {
  const shell = useRef<HTMLDivElement>(null), overlay = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<'loading' | 'revealing' | 'ready'>('loading')
  const [error, setError] = useState(''), [attempt, setAttempt] = useState(0)
  const locked = phase !== 'ready'
  const retry = useCallback(() => { setError(''); setAttempt(value => value + 1) }, [])

  useEffect(() => {
    if (phase !== 'loading') return
    const timer = setTimeout(() => setError('准备时间较长，请检查网络后重试。'), 45000)
    return () => clearTimeout(timer)
  }, [phase, attempt])

  useEffect(() => {
    if (!prepared || resourceError || phase !== 'loading') return
    let cancelled = false
    const timeout = setTimeout(() => { if (!cancelled) setError('首屏图片加载超时，请检查网络后重试。') }, 15000)
    void (async () => {
      await document.fonts.ready
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      if (!cancelled && shell.current) await prepareImages(shell.current)
      if (cancelled) return
      clearTimeout(timeout); setError(''); setPhase('revealing')
    })()
    return () => { cancelled = true; clearTimeout(timeout) }
  }, [prepared, resourceError, phase, attempt])

  useLayoutEffect(() => {
    if (phase !== 'revealing' || !shell.current) return
    const home = shell.current.animate(motion ? [
      { opacity: 0, filter: 'blur(18px)', transform: 'scale(1.035)' },
      { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' },
    ] : [{ opacity: 0 }, { opacity: 1 }], { duration: motion ? enterDuration : 120, easing: 'cubic-bezier(.2,.75,.2,1)', fill: 'both' })
    const screen = overlay.current?.animate(motion ? [
      { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' },
      { opacity: 0, filter: 'blur(7px)', transform: 'scale(.98)' },
    ] : [{ opacity: 1 }, { opacity: 0 }], { duration: motion ? 440 : 120, easing: 'ease-out', fill: 'both' })
    void home.finished.then(() => setPhase('ready')).catch(() => {})
    return () => { home.cancel(); screen?.cancel() }
  }, [phase, motion])

  useEffect(() => {
    if (!locked) return
    // Inert blocks pointer/focus activation. Capture also blocks global player
    // shortcuts and shortcuts registered by nested lyric/menu components.
    const block = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest('[data-startup-action]')) return
      event.preventDefault(); event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', block, true)
    return () => window.removeEventListener('keydown', block, true)
  }, [locked])

  return { shell, overlay, phase, locked, error: resourceError || error, retry }
}
