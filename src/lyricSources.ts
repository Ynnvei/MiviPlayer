import type { LyricProvider, LyricSource } from './types'

export const lyricProviders: Record<LyricProvider, string> = {
  apple: 'Apple Music', amll: 'AMLL', qq: 'QQ 音乐', netease: '网易云音乐', lrclib: 'LRCLIB',
}
export const defaultLyricPriority: LyricProvider[] = ['apple', 'amll', 'qq', 'netease', 'lrclib']

export function normalizeLyricPriority(saved: unknown, legacy: LyricSource = 'auto'): LyricProvider[] {
  const fallback: LyricProvider[] = legacy === 'netease' ? ['apple', 'netease', 'qq', 'amll', 'lrclib']
    : legacy === 'qq' ? ['apple', 'qq', 'netease', 'amll', 'lrclib']
    : legacy === 'lrclib' ? ['apple', 'lrclib', 'qq', 'netease', 'amll'] : defaultLyricPriority
  const valid = Array.isArray(saved) ? saved.filter((value): value is LyricProvider => typeof value === 'string' && Object.hasOwn(lyricProviders, value)) : []
  return [...new Set<LyricProvider>(['apple', ...valid, ...fallback])]
}

export function lyricProviderRank(provider: string | undefined, order: LyricProvider[]) {
  const id = provider === 'Apple Music' ? 'apple' : provider?.startsWith('QQ') ? 'qq'
    : provider?.startsWith('网易云') ? 'netease' : provider?.startsWith('AMLL') ? 'amll' : provider === 'LRCLIB' ? 'lrclib' : undefined
  return id ? order.indexOf(id) : order.length
}
