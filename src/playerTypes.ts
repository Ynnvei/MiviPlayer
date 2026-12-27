import type { Preferences, Track } from './types'
import type { ReactNode } from 'react'
export type Playback = { playing: boolean; setPlaying: (value: boolean | ((v: boolean) => boolean)) => void; position: number; readPosition?: () => number; clock?: { getSnapshot: () => number; subscribe: (listener: () => void) => () => void }; duration: number; loading: boolean; buffering?: boolean; seek: (time: number, lyric?: { text: string; occurrence: number }) => void | Promise<boolean> }
export type Props = {
  track: Track; prefs: Preferences; player: Playback; favorite: boolean; shuffle: boolean; repeat: number;
  onClose: () => void; onNext: () => void; onPrevious: () => void; onFavorite: () => void;
  onShuffle: () => void; onRepeat: () => void; onVolume: (v: number) => void;
  onMenu: (x: number, y: number) => void; onImport: () => void; onQueue: () => void
  assetStatus?: string
  onRetryAssets?: () => void
  standalone?: boolean; systemMode?: boolean; onChooseSource?: () => void; sourceLabel?: string
  credit?: string
  onConnectApple?: () => void; appleConnected?: boolean; appleConnecting?: boolean
  controlsPinned?: boolean
  seekOptimistic?: boolean
  active?: boolean
  sceneVisible?: boolean
  frameRate?: number
  outputControl?: ReactNode
  karaokeControl?: ReactNode
  onRomanizeLyrics: () => void
  onBackToClient?: () => void
  onArtist?: () => void
  onAlbum?: () => void
}
