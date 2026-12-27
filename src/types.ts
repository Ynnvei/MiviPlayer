import type { RomanizationLanguage } from './lyricRomanization'

export type Lyric = { text: string; start: number; end: number }
export type Track = {
  id: string; title: string; artist: string; album: string; artwork: string; src: string;
  duration: number; fullDuration?: number; source: 'demo' | 'preview' | 'local' | 'apple';
  genre?: string; year?: string; url?: string; colors: string[]; lyrics?: Lyric[]; lyricText?: string; video?: string;
  catalogId?: string; libraryId?: string; inLibrary?: boolean; storefront?: string
  lyricsProvider?: 'apple' | 'local' | 'demo'; songCredits?: string[]
}
export type LyricSource = 'auto' | 'apple' | 'qq' | 'netease' | 'amll' | 'lrclib'
export type LyricProvider = Exclude<LyricSource, 'auto'>
export type PlayerLayout = 'macos' | 'ipad'
export type BackgroundStyle = 'mesh' | 'pixi'
export type Preferences = {
  theme: 'light' | 'dark' | 'system'; fluid: boolean; motion: boolean; backgroundStyle?: BackgroundStyle; playerLayout?: PlayerLayout; wordLyrics?: boolean; romanizeLyrics?: boolean;
  romanizationBySong?: Record<string, RomanizationLanguage>;
  fontSize: number; lyricOffset: number; volume: number; eq: number[]; eqEnabled: boolean; appleAssets: boolean; lyricSource?: LyricSource; lyricPreferenceVersion?: number; lyricPriority?: LyricProvider[]
}
export type Playlist = { id: string; name: string; tracks: string[]; source?: 'local' | 'apple'; libraryId?: string; editable?: boolean; loaded?: boolean; artwork?: string }
export type MediaQuery = { title: string; artist: string; album: string; duration: number; catalogId?: string }
export type MediaCandidate = MediaQuery & { provider: string; id: string; artwork: string; score: number; compatible: boolean; genre?: string }
export type AssetResult = { text?: string; format?: string; provider?: string; composerName?: string; artwork?: string; width?: number; height?: number; video?: string; appleStatus?: string; candidates?: MediaCandidate[]; matched?: MediaCandidate; lyricPolicy?: string; selectedVersion?: boolean }
export type AppleResourceState = { open?: boolean; configured?: boolean; authorized?: boolean; loginPending?: boolean; subscription?: boolean | null; storefrontId?: string; loadingError?: string; error?: string; generation?: number }
export type WindowState = { maximized: boolean; fullscreen: boolean }
export type MusicResponse = { data: { data?: any[]; next?: string; results?: Record<string, { data: any[]; next?: string }> } }
export type MusicOptions = Record<string, unknown>
export type AccountStatus = { storefront: string; subscription: boolean | null; drm: boolean | null; engine?: string; playbackMode?: string }
export type Page = 'home' | 'discover' | 'recent' | 'artists' | 'albums' | 'songs' | 'favorites' | 'local' | 'search' | string
declare global {
  interface Window {
    // K 歌只控制专用 Apple Music 音源；不接受文件、地址或进程选择。
    // AirPlay bridge transports device identifiers and presentation state only.
    desktop?: { appUpdate?: (action: import('./client/SoftwareUpdate').UpdateAction) => Promise<import('./client/SoftwareUpdate').UpdateState | void>; onUpdateState?: (callback: (state: import('./client/SoftwareUpdate').UpdateState) => void) => () => void; control: (action: string) => Promise<unknown>; external: (url: string) => void; isDesktop: boolean; appleClient?: (action: string, payload?: unknown) => Promise<{ ok: boolean; data?: any; error?: { code: string; message: string } }>; airplay?: (action: string, payload?: unknown) => Promise<{ ok: boolean; data?: import('./client/useAirplay').AirplayState; error?: { code: string; message: string } }>; karaoke?: (action: string, payload?: unknown) => Promise<{ ok: boolean; data?: import('./client/useKaraoke').KaraokeState; error?: { code: string; message: string } }>; onKaraokeState?: (callback: (state: import('./client/useKaraoke').KaraokeState) => void) => () => void; onKaraokeAudio?: (callback: (packet: import('./client/useKaraoke').KaraokeAudio) => void) => () => void; onAirplayState?: (callback: (state: import('./client/useAirplay').AirplayState) => void) => () => void; appleResources?: (action: string) => Promise<AppleResourceState>; mediaSession?: (action: string, payload?: unknown) => Promise<Record<string, any>>; playlistArtwork?: (url: string) => Promise<{ type: string; bytes: Uint8Array<ArrayBuffer> } | undefined>; mediaAssets?: (kind: string, payload: unknown) => Promise<AssetResult>; windowState?: () => Promise<WindowState>; onWindowState?: (callback: (state: WindowState) => void) => () => void }
    MusicKit?: { configure: (config: unknown) => Promise<MusicInstance>; getInstance: () => MusicInstance }
  }
}
export type MusicInstance = {
  storefrontId?: string; subscription?: boolean | null; drm?: boolean | null; engine?: string; playbackMode?: string; dispose?: () => void;
  authorize: () => Promise<string>; unauthorize: () => Promise<void>; isAuthorized: boolean;
  api: { music: (url: string, options?: MusicOptions, request?: { fetchOptions: { method: string; body?: string } }) => Promise<MusicResponse> };
  setQueue: (queue: { song?: string; librarySong?: string; expectedDuration?: number }) => Promise<void>; play: () => Promise<void>; pause: () => void;
  seekToTime: (time: number) => Promise<void>; volume: number; currentPlaybackTime: number; currentPlaybackDuration: number;
  addEventListener: (event: string, handler: (event: unknown) => void) => void;
  removeEventListener: (event: string, handler: (event: unknown) => void) => void
}
