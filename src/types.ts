export type Lyric = { text: string; start: number; end: number }
export type Track = {
  id: string; title: string; artist: string; album: string; artwork: string; src: string;
  duration: number; fullDuration?: number; source: 'demo' | 'preview' | 'local' | 'apple';
  genre?: string; year?: string; url?: string; colors: string[]; lyrics?: Lyric[]; video?: string;
  catalogId?: string; libraryId?: string; inLibrary?: boolean; storefront?: string
  lyricsProvider?: 'apple' | 'local' | 'demo'; songCredits?: string[]
}
export type LyricSource = 'auto' | 'apple' | 'qq' | 'netease' | 'amll' | 'lrclib'
export type LyricProvider = Exclude<LyricSource, 'auto'>
export type Preferences = {
  theme: 'light' | 'dark' | 'system'; fluid: boolean; motion: boolean;
  fontSize: number; lyricOffset: number; volume: number; eq: number[]; eqEnabled: boolean; appleAssets: boolean; lyricSource?: LyricSource; lyricPreferenceVersion?: number; lyricPriority?: LyricProvider[]
}
export type Playlist = { id: string; name: string; tracks: string[]; source?: 'local' | 'apple'; libraryId?: string; editable?: boolean; loaded?: boolean; artwork?: string }
export type MediaQuery = { title: string; artist: string; album: string; duration: number }
export type MediaCandidate = MediaQuery & { provider: string; id: string; artwork: string; score: number; compatible: boolean }
export type AssetResult = { text?: string; format?: string; provider?: string; composerName?: string; artwork?: string; width?: number; height?: number; video?: string; appleStatus?: string; candidates?: MediaCandidate[]; matched?: MediaCandidate; lyricPolicy?: string }
export type AppleResourceState = { open?: boolean; configured?: boolean; authorized?: boolean; loginPending?: boolean; subscription?: boolean | null; storefrontId?: string; loadingError?: string; error?: string; generation?: number }
export type WindowState = { maximized: boolean; fullscreen: boolean }
export type MusicResponse = { data: { data?: any[]; next?: string; results?: Record<string, { data: any[]; next?: string }> } }
export type MusicOptions = Record<string, unknown>
export type AccountStatus = { storefront: string; subscription: boolean | null; drm: boolean | null; engine?: string; playbackMode?: string }
export type Page = 'home' | 'discover' | 'recent' | 'artists' | 'albums' | 'songs' | 'favorites' | 'local' | 'search' | string
declare global {
  interface Window {
    desktop?: { control: (action: string) => Promise<unknown>; external: (url: string) => void; isDesktop: boolean; appleSession?: (action: string, payload?: unknown) => Promise<Record<string, any>>; appleResources?: (action: string) => Promise<AppleResourceState>; mediaSession?: (action: string, payload?: unknown) => Promise<Record<string, any>>; mediaAssets?: (kind: string, payload: unknown) => Promise<AssetResult>; windowState?: () => Promise<WindowState>; onWindowState?: (callback: (state: WindowState) => void) => () => void }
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
