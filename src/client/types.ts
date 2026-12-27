export type MediaKind = 'song' | 'album' | 'playlist' | 'station' | 'artist'
export type MediaItem = {
  id: string; key: string; kind: MediaKind; title: string; artist: string; album: string; contentRating?: string;
  artwork: string; artworkColor?: string; artworkRatio?: number; video?: string; portraitArtwork?: string; portraitVideo?: string; portraitRatio?: number; duration: number; catalogId?: string; libraryId?: string; artistId?: string; albumId?: string; description?: string; year?: string; genre?: string; trackNumber?: number; inLibrary?: boolean; libraryGroup?: 'artist' | 'album'; canEdit?: boolean; favoritesPlaylist?: boolean; isFavorite?: boolean; personalMix?: boolean;
}
export type ClientSnapshot = {
  ready: boolean; authorized: boolean; available?: boolean; storefront: string; subscription: boolean | null;
  playing: boolean; buffering?: boolean; ended?: boolean; position: number; duration: number; volume?: number;
  item: MediaItem | null; generation?: number; error?: string;
  cacheScope?: string; restoring?: boolean;
}
export type SearchResult = { topResults: MediaItem[]; songs: MediaItem[]; albums: MediaItem[]; playlists: MediaItem[]; artists: MediaItem[]; stations: MediaItem[] }
export type CatalogResource = { data?: any[]; next?: string; results?: Record<string, any>; errors?: unknown[] }
export const emptySearch: SearchResult = { topResults: [], songs: [], albums: [], playlists: [], artists: [], stations: [] }
export const idleItem: MediaItem = { id: '', key: 'idle', kind: 'song', title: 'Apple Music', artist: '选择任意歌曲即可开始播放', album: '', artwork: './artwork/placeholder.svg', duration: 0 }
