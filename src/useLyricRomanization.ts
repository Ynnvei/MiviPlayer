import { useEffect, useMemo, useRef, useState } from 'react'
import { prepareRomanization, type RomanizationLanguage, type RomanizationRequest, type RomanizationResult } from './lyricRomanization'
import type { Track } from './types'

export function useLyricRomanization(track: Track, enabled: boolean, visible: boolean, override?: RomanizationLanguage) {
  const { id, lyrics, lyricText, lyricsProvider, title, artist, album, genre } = track
  const song = useMemo(() => ({ id, lyrics, lyricText, lyricsProvider, title, artist, album, genre, override }), [id, lyrics, lyricText, lyricsProvider, title, artist, album, genre, override])
  const prepared = useMemo(() => enabled && visible && lyrics?.length ? prepareRomanization(song, song.override) : undefined, [enabled, visible, song, lyrics])
  const [generated, setGenerated] = useState<{ song: typeof song; readings: string[] }>()
  const worker = useRef<Worker | undefined>(undefined)
  const nextID = useRef(0)
  useEffect(() => () => { worker.current?.terminate(); worker.current = undefined }, [enabled])

  useEffect(() => {
    if (generated?.song === song || !prepared?.inputs.some(Boolean)) return
    const converter = worker.current ??= new Worker(new URL('./lyricRomanization.worker.ts', import.meta.url), { type: 'module' })
    const id = ++nextID.current
    const read = ({ data }: MessageEvent<RomanizationResult>) => {
      if (data.id !== id) return
      setGenerated({ song, readings: prepared.supplied.map((reading, index) => reading || data.readings[index]) })
    }
    const failed = () => {
      converter.terminate()
      worker.current = undefined
    }
    converter.addEventListener('message', read)
    converter.addEventListener('error', failed)
    converter.postMessage({ id, inputs: prepared.inputs } satisfies RomanizationRequest)
    return () => {
      converter.removeEventListener('message', read)
      converter.removeEventListener('error', failed)
    }
  }, [generated, prepared, song])

  const readings = prepared && (generated?.song === song ? generated.readings : prepared.supplied)
  return { readings: readings?.some(Boolean) ? readings : undefined, needsLanguage: !!prepared?.needsLanguage }
}
