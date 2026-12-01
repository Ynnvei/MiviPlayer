import type { MusicInstance, Track, Playlist, MusicResponse } from "./types";
const regions = new WeakMap<MusicInstance, string>();
const palette = ["#334155", "#927e94", "#ba9d88", "#414357"];

export async function accountStorefront(
  instance: MusicInstance,
  refresh = false,
): Promise<string> {
  const cached = regions.get(instance);
  if (cached && !refresh) return cached;
  const result = await instance.api.music("/v1/me/storefront");
  const id = String(result.data.data?.[0]?.id || "").toLowerCase();
  if (!/^[a-z]{2}$/.test(id))
    throw new Error("无法读取账户的商店地区，请重新同步账户。");
  regions.set(instance, id);
  return id;
}
export function regionName(id: string) {
  try {
    return `${new Intl.DisplayNames(["zh-CN"], { type: "region" }).of(id.toUpperCase())} · ${id.toUpperCase()}`;
  } catch {
    return id.toUpperCase();
  }
}
export function appleTrack(
  raw: any,
  storefront: string,
  inLibrary = false,
): Track {
  const a = raw.attributes || {};
  const library =
    raw.type === "library-songs" || String(raw.id).startsWith("i.");
  const catalog = library ? raw.relationships?.catalog?.data?.[0] : raw;
  const c = catalog?.attributes || {};
  const catalogId = library ? a.playParams?.catalogId || catalog?.id : raw.id;
  const id = catalogId ? `apple:${catalogId}` : `apple-library:${raw.id}`;
  const art = a.artwork || c.artwork;
  return {
    id,
    catalogId: catalogId ? String(catalogId) : undefined,
    libraryId: library ? raw.id : undefined,
    title: a.name || c.name || "未命名歌曲",
    artist: a.artistName || c.artistName || "",
    album: a.albumName || c.albumName || "",
    artwork:
      art?.url?.replace("{w}", "600").replace("{h}", "600") ||
      "./artwork/afterglow.svg",
    src: "",
    duration: (a.durationInMillis || c.durationInMillis || 0) / 1000,
    source: "apple",
    inLibrary,
    storefront,
    genre: a.genreNames?.[0] || c.genreNames?.[0],
    year: (a.releaseDate || c.releaseDate)?.slice(0, 4),
    colors:
      art?.bgColor && /^[a-f\d]{6}$/i.test(art.bgColor)
        ? [`#${art.bgColor}`, ...palette.slice(1)]
        : palette,
    url:
      a.url ||
      c.url ||
      (catalogId
        ? `https://music.apple.com/${storefront}/song/${catalogId}`
        : undefined),
  };
}
async function allPages(
  instance: MusicInstance,
  path: string,
  options: Record<string, unknown>,
  progress?: (count: number) => void,
): Promise<any[]> {
  const rows: any[] = [];
  const visited = new Set<string>();
  let next: string | undefined = path;
  while (next) {
    const parsed = new URL(next, "https://api.music.apple.com");
    if (
      parsed.origin !== "https://api.music.apple.com" ||
      parsed.pathname !== path ||
      visited.has(parsed.href)
    )
      throw new Error("资料库分页响应异常，已保留之前的同步结果。");
    visited.add(parsed.href);
    const params = {
      ...options,
      ...Object.fromEntries(parsed.searchParams),
      limit: 100,
    };
    const response: MusicResponse = await instance.api.music(
      parsed.pathname,
      params,
    );
    rows.push(...(response.data.data || []));
    progress?.(rows.length);
    next = response.data.next;
    if (visited.size > 2000) throw new Error("资料库分页过多，请稍后重试。");
  }
  return rows;
}
export async function searchApple(
  instance: MusicInstance,
  query: string,
): Promise<Track[]> {
  const region = await accountStorefront(instance);
  const response = await instance.api.music(`/v1/catalog/${region}/search`, {
    term: query.trim(),
    types: "songs",
    limit: 25,
  });
  return (response.data.results?.songs?.data || []).map((raw) =>
    appleTrack(raw, region),
  );
}
export async function appleCharts(instance: MusicInstance): Promise<Track[]> {
  const region = await accountStorefront(instance);
  const response = await instance.api.music(`/v1/catalog/${region}/charts`, {
    types: "songs",
    limit: 24,
  });
  const songs =
    (response.data.results?.songs as any)?.[0]?.data ||
    (response.data.results?.songs as any)?.data ||
    [];
  return songs.map((raw: any) => appleTrack(raw, region));
}
export async function syncLibrary(
  instance: MusicInstance,
  progress?: (message: string) => void,
) {
  const storefront = await accountStorefront(instance, true);
  const [songs, lists] = await Promise.all([
    allPages(instance, "/v1/me/library/songs", { include: "catalog" }, (n) =>
      progress?.(`正在同步歌曲 · ${n} 首`),
    ),
    allPages(instance, "/v1/me/library/playlists", {}, (n) =>
      progress?.(`正在同步播放列表 · ${n} 个`),
    ),
  ]);
  const unique = new Map<string, Track>();
  songs
    .map((raw) => appleTrack(raw, storefront, true))
    .forEach((t) => unique.set(t.id, t));
  const playlists: Playlist[] = lists.map((raw) => ({
    id: `apple-playlist:${raw.id}`,
    libraryId: raw.id,
    name: raw.attributes?.name || "未命名播放列表",
    source: "apple",
    tracks: [],
    editable: !!raw.attributes?.canEdit,
    loaded: false,
    artwork: raw.attributes?.artwork?.url
      ?.replace("{w}", "300")
      .replace("{h}", "300"),
  }));
  return {
    storefront,
    tracks: [...unique.values()],
    playlists,
    syncedAt: Date.now(),
  };
}
export async function loadApplePlaylist(
  instance: MusicInstance,
  playlist: Playlist,
) {
  if (!playlist.libraryId) throw new Error("播放列表编号无效");
  const region = await accountStorefront(instance);
  const songs = await allPages(
    instance,
    `/v1/me/library/playlists/${encodeURIComponent(playlist.libraryId)}/tracks`,
    { include: "catalog" },
  );
  return songs.map((raw) => appleTrack(raw, region));
}
export async function loadAppleAlbum(instance: MusicInstance, track: Track) {
  const region = await accountStorefront(instance);
  if (!track.catalogId) return [track];
  const song = await instance.api.music(
    `/v1/catalog/${region}/songs/${track.catalogId}`,
    { include: "albums" },
  );
  const albumId = song.data.data?.[0]?.relationships?.albums?.data?.[0]?.id;
  if (!albumId) return [track];
  const songs = await allPages(
    instance,
    `/v1/catalog/${region}/albums/${albumId}/tracks`,
    {},
  );
  return songs.map((raw) => appleTrack(raw, region));
}
export async function addAppleLibrary(instance: MusicInstance, track: Track) {
  if (!track.catalogId) throw new Error("此曲目没有可添加的目录编号");
  await instance.api.music(
    "/v1/me/library",
    { "ids[songs]": track.catalogId },
    { fetchOptions: { method: "POST" } },
  );
}
export async function createApplePlaylist(
  instance: MusicInstance,
  name: string,
): Promise<Playlist> {
  const response = await instance.api.music(
    "/v1/me/library/playlists",
    {},
    {
      fetchOptions: {
        method: "POST",
        body: JSON.stringify({ attributes: { name } }),
      },
    },
  );
  const raw = response.data.data?.[0];
  if (!raw?.id) throw new Error("Apple Music 未返回新播放列表，请同步后查看。");
  return {
    id: `apple-playlist:${raw.id}`,
    libraryId: raw.id,
    name: raw.attributes?.name || name,
    source: "apple",
    tracks: [],
    loaded: true,
    editable: true,
  };
}
export async function addApplePlaylist(
  instance: MusicInstance,
  playlist: Playlist,
  track: Track,
) {
  if (!playlist.libraryId || !playlist.editable)
    throw new Error("此 Apple Music 播放列表不可编辑");
  const item = track.catalogId
    ? { id: track.catalogId, type: "songs" }
    : track.libraryId
      ? { id: track.libraryId, type: "library-songs" }
      : null;
  if (!item) throw new Error("本地音频无法直接添加到 Apple Music 云端播放列表");
  await instance.api.music(
    `/v1/me/library/playlists/${encodeURIComponent(playlist.libraryId)}/tracks`,
    {},
    {
      fetchOptions: { method: "POST", body: JSON.stringify({ data: [item] }) },
    },
  );
}
