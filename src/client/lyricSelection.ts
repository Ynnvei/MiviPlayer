import { normalizeLyricPriority } from '../lyricSources'
import type { LyricSource, Preferences } from '../types'

export function selectedLyricSource(prefs: Preferences): LyricSource {
  const first = normalizeLyricPriority(prefs.lyricPriority,prefs.lyricSource)[0]
  return first === 'apple' && prefs.lyricSource !== 'apple' ? 'auto' : first
}
export function selectLyricSource(prefs: Preferences, source: LyricSource): Preferences {
  const first = source === 'auto' ? 'apple' : source
  return { ...prefs, lyricSource: source, lyricPriority: [first,...normalizeLyricPriority(prefs.lyricPriority,prefs.lyricSource).filter(provider => provider !== first)] }
}
