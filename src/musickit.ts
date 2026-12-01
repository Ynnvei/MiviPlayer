import type { MusicInstance, Track } from './types'
import { parseLyrics } from './library'
import { connectOfficialApple } from './appleOfficial'
import { version } from '../package.json'
import { accountStorefront } from './appleCatalog'
let load: Promise<void> | undefined
export async function connectApple(token: string): Promise<MusicInstance> {
  if (!token.trim()) {
    if (window.desktop?.appleSession) return connectOfficialApple()
    throw new Error('浏览器预览无法连接桌面的 Apple 官方会话，请打开 Windows 桌面版登录。')
  }
  if (!window.MusicKit) {
    load ??= new Promise<void>((resolve, reject) => {
      const tag = document.createElement('script'); tag.src = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js'; tag.async = true
      const timer = setTimeout(() => { load = undefined; reject(new Error('Apple Music 服务连接超时，请检查网络。')) }, 20000)
      tag.onload = () => { clearTimeout(timer); resolve() }; tag.onerror = () => { clearTimeout(timer); load = undefined; tag.remove(); reject(new Error('无法加载 Apple Music 服务，请检查网络。')) }
      document.head.appendChild(tag)
    })
    await load
  }
  if (!window.MusicKit) throw new Error('MusicKit 初始化失败')
  const instance = await window.MusicKit.configure({ developerToken: token.trim(), app: { name: 'MiviPlayer', build: version } })
  if (!instance.isAuthorized) await instance.authorize()
  return instance
}
export async function loadAppleAssets(instance: MusicInstance, track: Track): Promise<Partial<Track> & { lyricsError?: string }> {
  if (!instance.isAuthorized || track.source !== 'apple') return {}
  const songId = track.id.replace(/^apple:/, '')
  // User library IDs cannot be used as catalog song IDs.
  if (!/^\d+$/.test(songId)) return {}
  const storefront = await accountStorefront(instance)
  const root = `/v1/catalog/${storefront}`
  // Compatibility endpoints found in Cider's open implementation; not a promise of public API support.
  // Requests stay inside MusicKit, with the user's own authorized session. Tokens never go to a third-party proxy.
  const results = await Promise.allSettled([
    instance.api.music(`${root}/songs/${songId}/lyrics`),
    instance.api.music(`${root}/songs/${songId}`, { include: 'albums' }),
  ])
  const patch: Partial<Track> & { lyricsError?: string } = {}
  if (results[0].status === 'fulfilled') {
    const item = results[0].value.data.data?.[0] as { attributes?: { ttml?: string } } | undefined
    if (item?.attributes?.ttml) {
      const lyrics = parseLyrics(item.attributes.ttml, track.duration)
      if (lyrics.length) { patch.lyrics = lyrics; patch.lyricsProvider = 'apple' }
    }
  } else patch.lyricsError = (results[0].reason as Error)?.message || '歌词请求未成功'
  if (results[1].status === 'fulfilled') {
    const song = results[1].value.data.data?.[0] as Record<string, any> | undefined
    const albumId = song?.relationships?.albums?.data?.[0]?.id
    if (albumId) {
      try {
        const response = await instance.api.music(`${root}/albums/${encodeURIComponent(albumId)}`, { extend: 'editorialVideo' })
        const album = response.data.data?.[0] as Record<string, any> | undefined
        const editorial = album?.attributes?.editorialVideo
        const url = editorial?.motionSquareVideo1x1?.video || editorial?.motionDetailSquare?.video
        if (typeof url === 'string' && /^https:\/\//.test(url)) patch.video = url
      } catch { /* Lyrics can still be used if this album has no accessible motion artwork. */ }
    }
  }
  return patch
}
