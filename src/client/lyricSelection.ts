import { normalizeLyricPriority } from '../lyricSources'
import type { LyricSource, Preferences } from '../types'

export function selectedLyricSource(prefs: Preferences): LyricSource {
  if (!prefs.lyricSource || prefs.lyricSource === 'auto' || prefs.lyricSource === 'apple') return 'auto'
  return normalizeLyricPriority(prefs.lyricPriority, prefs.lyricSource)[1] || 'auto'
}
export function selectLyricSource(prefs: Preferences, source: LyricSource): Preferences {
  const current = normalizeLyricPriority(prefs.lyricPriority, prefs.lyricSource)
  const fallback = source === 'auto' || source === 'apple' ? [] : [source]
  const lyricPriority = normalizeLyricPriority(fallback.length ? [...fallback, ...current] : undefined)
  return { ...prefs, lyricSource: source, lyricPriority }
}
