import { useCallback, useEffect, useRef, useState } from 'react'

type Intent = { key: string; playing: boolean; acknowledged: boolean }

// Update the glyph synchronously. Keep the audio clock and observed playback
// state authoritative, including on rejection and on an external track change.
export function usePlaybackToggle(key: string, confirmed: boolean, send: (playing: boolean) => Promise<boolean>) {
  const [intent, setIntent] = useState<Intent | null>(null)
  const pending = useRef<Intent | null>(null)
  const latest = useRef({ key, confirmed, send })
  latest.current = { key, confirmed, send }
  const clear = useCallback((request: Intent) => {
    if (pending.current !== request) return
    pending.current = null
    setIntent(null)
  }, [])
  useEffect(() => {
    if (!intent) return
    if (intent.key !== key || (intent.acknowledged && confirmed === intent.playing)) { clear(intent); return }
    // Some players acknowledge before their next session snapshot.
    const timer = setTimeout(() => clear(intent), intent.acknowledged ? 1400 : 5000)
    return () => clearTimeout(timer)
  }, [intent, key, confirmed, clear])
  useEffect(() => () => { pending.current = null }, [])
  const setPlaying = useCallback((value: boolean | ((v: boolean) => boolean)) => {
    const { key, confirmed, send } = latest.current
    const before = pending.current?.key === key ? pending.current.playing : confirmed
    const playing = typeof value === 'function' ? value(before) : value
    const request = { key, playing, acknowledged: false }
    pending.current = request
    setIntent(request)
    void send(playing).then(ok => {
      if (pending.current !== request) return
      if (!ok) { clear(request); return }
      pending.current = { ...request, acknowledged: true }
      setIntent(pending.current)
    }, () => clear(request))
  }, [clear])
  return { playing: intent?.key === key ? intent.playing : confirmed, setPlaying }
}
