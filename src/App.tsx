import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Apple,
  ArrowDownToLine,
  AudioLines,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Disc3,
  Ellipsis,
  ExternalLink,
  FileMusic,
  FolderOpen,
  Heart,
  Home,
  ImagePlus,
  Library,
  ListMusic,
  LoaderCircle,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Music2,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Search,
  Settings2,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  SquareArrowOutUpRight,
  Timer,
  Trash2,
  Upload,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type {
  Page,
  Playlist,
  Preferences,
  Track,
  MusicInstance,
} from "./types";
import {
  defaultPrefs,
  formatTime,
  loadMedia,
  parseLyrics,
  readSaved,
  savedPreferences,
  save,
  searchCatalog,
  storeMedia,
} from "./library";
import { demo, seed } from "./legacyDemo";
import { usePlayer } from "./usePlayer";
import Lyrics from "./Lyrics";
import Settings, { Equalizer, Modal } from "./Settings";
import { loadAppleAssets } from "./musickit";
import { useAppleAccount, type LibrarySnapshot } from "./useAppleAccount";
import {
  accountStorefront,
  searchApple,
  appleCharts,
  appleTrack,
  regionName,
  loadApplePlaylist,
  loadAppleAlbum,
  addAppleLibrary,
  createApplePlaylist,
  addApplePlaylist,
} from "./appleCatalog";

type Detail = { title: string; artist?: string; tracks: Track[]; kind: string };
type Route = { page: Page; detail?: Detail };
type Menu = { x: number; y: number; track?: Track };
type Icon = typeof Home;
const external = (url: string) =>
  window.desktop
    ? window.desktop.external(url)
    : window.open(url, "_blank", "noopener,noreferrer");

function IconButton({
  label,
  children,
  onClick,
  active,
  disabled,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  active?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      className={`icon-button ${active ? "active" : ""} ${className}`}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
function Cover({
  track,
  className = "",
}: {
  track: Track;
  className?: string;
}) {
  return (
    <img
      className={className}
      src={track.artwork}
      alt={`${track.album} 封面`}
      loading="lazy"
      onError={(e) => {
        if (!e.currentTarget.src.endsWith("afterglow.svg"))
          e.currentTarget.src = "./artwork/afterglow.svg";
      }}
    />
  );
}

export default function App() {
  const [tracks, setTracks] = useState<Track[]>(() => [
    ...seed,
    ...readSaved<Track[]>("addedTracks", []),
  ]);
  const [prefs, setPrefs] = useState<Preferences>(() => ({
    ...defaultPrefs,
    ...savedPreferences(),
  }));
  const [favorites, setFavorites] = useState<string[]>(() =>
    readSaved("favorites", ["afterglow"]),
  );
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    readSaved("playlists", [
      {
        id: "quiet",
        name: "一个人的好天气",
        tracks: ["afterglow", seed[6]?.id, seed[7]?.id].filter(Boolean),
      },
      {
        id: "repeat",
        name: "最近单曲循环",
        tracks: seed.slice(1, 5).map((t) => t.id),
      },
    ]),
  );
  const [history, setHistory] = useState<Route[]>([{ page: "home" }]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const route = history[historyIndex];
  const page = route.page;
  const detail = route.detail;
  const [currentId, setCurrentId] = useState("afterglow");
  const current = tracks.find((t) => t.id === currentId) || demo;
  const [queue, setQueue] = useState<string[]>(seed.map((t) => t.id));
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(0);
  const [immersive, setImmersive] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [mini, setMini] = useState(false);
  const [modal, setModal] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [query, setQuery] = useState("");
  const [onlineResults, setOnlineResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searched, setSearched] = useState("");
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const [playlistName, setPlaylistName] = useState("");
  const [sleepUntil, setSleepUntil] = useState<number | null>(null);
  const [sleepLabel, setSleepLabel] = useState("");
  const [cloudPlaylists, setCloudPlaylists] = useState<Playlist[]>([]);
  const [charts, setCharts] = useState<Track[]>([]);
  const [playlistLoading, setPlaylistLoading] = useState(false);
  const [playlistSaving, setPlaylistSaving] = useState(false);
  const [appleAssetStatus, setAppleAssetStatus] = useState({
    id: "",
    message: "",
  });
  const [assetRetry, setAssetRetry] = useState(0);
  const [sort, setSort] = useState("default");
  const audioInput = useRef<HTMLInputElement>(null);
  const lyricInput = useRef<HTMLInputElement>(null);
  const artInput = useRef<HTMLInputElement>(null);
  const importTarget = useRef<string | null>(null);
  const searchAbort = useRef<AbortController | null>(null);
  const reducedMotion = useRef(
    window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const effectivePrefs = {
    ...prefs,
    motion: prefs.motion && !reducedMotion.current,
  };
  const notify = useCallback((message: string) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 4500);
  }, []);
  const applySnapshot = useCallback((snapshot: LibrarySnapshot | null) => {
    if (!snapshot) {
      setTracks((t) => t.filter((s) => s.source !== "apple"));
      setCloudPlaylists([]);
      setCharts([]);
      setFavorites((v) => v.filter((id) => !id.startsWith("apple")));
      return;
    }
    setTracks((previous) => {
      const old = new Map(previous.map((t) => [t.id, t]));
      const incoming = new Set(snapshot.tracks.map((t) => t.id));
      return [
        ...previous.filter(
          (t) => t.source !== "apple" || (!t.inLibrary && !incoming.has(t.id)),
        ),
        ...snapshot.tracks.map((t) => ({
          ...old.get(t.id),
          ...t,
          lyrics: old.get(t.id)?.lyrics,
          video: old.get(t.id)?.video,
        })),
      ];
    });
    setCloudPlaylists((previous) =>
      snapshot.playlists.map((p) => ({
        ...p,
        tracks: previous.find((old) => old.id === p.id)?.tracks || [],
        loaded: false,
      })),
    );
  }, []);
  const {
    apple,
    connecting,
    restoring,
    syncing,
    progress: syncProgress,
    lastSync,
    status: accountStatus,
    connect,
    syncApple,
    disconnect,
  } = useAppleAccount(notify, applySnapshot);
  const allPlaylists = [...cloudPlaylists, ...playlists];
  const libraryTracks = apple
    ? tracks.filter(
        (t) => t.source === "local" || (t.source === "apple" && t.inLibrary),
      )
    : tracks;
  const updatePrefs = (patch: Partial<Preferences>) =>
    setPrefs((v) => ({ ...v, ...patch }));
  const navigate = (page: Page, detail?: Detail) => {
    setHistory((h) => [...h.slice(0, historyIndex + 1), { page, detail }]);
    setHistoryIndex((i) => i + 1);
    setMenu(null);
  };
  const upsert = (items: Track[]) =>
    setTracks((prev) => {
      const map = new Map(prev.map((t) => [t.id, t]));
      for (const item of items) {
        const old = map.get(item.id);
        map.set(item.id, {
          ...old,
          ...item,
          inLibrary: !!old?.inLibrary || !!item.inLibrary,
          lyrics: item.lyrics || old?.lyrics,
          video: item.video || old?.video,
        });
      }
      return [...map.values()];
    });
  const nextHandler = useRef<() => void>(() => {});
  const previousHandler = useRef<() => void>(() => {});
  const stableNext = useCallback(() => nextHandler.current(), []);
  const stablePrevious = useCallback(() => previousHandler.current(), []);
  const player = usePlayer(
    current,
    prefs,
    stableNext,
    stablePrevious,
    notify,
    apple,
  );
  useEffect(() => {
    if (!apple) return;
    setQueue((q) =>
      q.filter((id) => tracks.find((t) => t.id === id)?.source !== "preview"),
    );
    if (current.source === "preview") player.setPlaying(false);
  }, [apple]);
  const playTrack = async (track: Track, list?: Track[]) => {
    if (apple && track.source === "preview") {
      try {
        const region = await accountStorefront(apple);
        const response = await apple.api.music(
          `/v1/catalog/${region}/songs/${track.id}`,
          { include: "albums" },
        );
        if (!response.data.data?.[0])
          throw new Error("此歌曲在你的账户地区不可用。");
        const item = appleTrack(response.data.data[0], region);
        upsert([item]);
        setCurrentId(item.id);
        setQueue([item.id]);
        player.setPlaying(true);
      } catch (e) {
        notify((e as Error).message || "无法加载此地区的 Apple Music 曲目。");
      }
      return;
    }
    upsert(list || [track]);
    setCurrentId(track.id);
    if (list) setQueue(list.map((t) => t.id));
    else if (!queue.includes(track.id)) setQueue((q) => [...q, track.id]);
    player.setPlaying(true);
  };
  nextHandler.current = () => {
    if (repeat === 2) {
      player.seek(0);
      player.setPlaying(true);
      return;
    }
    let index = queue.indexOf(currentId);
    if (shuffle && queue.length > 1) {
      const options = queue.filter((id) => id !== currentId);
      index = queue.indexOf(
        options[Math.floor(Math.random() * options.length)],
      );
    } else index++;
    if (index >= queue.length) {
      if (repeat === 1) index = 0;
      else {
        player.setPlaying(false);
        return;
      }
    }
    if (queue[index]) {
      if (queue[index] === currentId) player.seek(0);
      setCurrentId(queue[index]);
      player.setPlaying(true);
    }
  };
  previousHandler.current = () => {
    if (player.position > 3) player.seek(0);
    else {
      const i = queue.indexOf(currentId);
      setCurrentId(queue[Math.max(0, i - 1)] || currentId);
      player.seek(0);
    }
  };
  const favorite = (id: string) => {
    if (!tracks.some((t) => t.id === id)) {
      const t = onlineResults.find((t) => t.id === id);
      if (t) upsert([t]);
    }
    setFavorites((v) =>
      v.includes(id) ? v.filter((i) => i !== id) : [...v, id],
    );
  };
  const addQueue = (track: Track, next = false) => {
    upsert([track]);
    setQueue((q) => {
      const result = q.filter((id) => id !== track.id || id === currentId);
      if (next) result.splice(result.indexOf(currentId) + 1, 0, track.id);
      else result.push(track.id);
      return result;
    });
    notify(next ? "已添加到下一首播放" : "已添加到播放队列");
  };
  const importFor = (type: "lyrics" | "art", id = currentId) => {
    importTarget.current = id;
    (type === "lyrics" ? lyricInput : artInput).current?.click();
  };
  const patchTrack = (id: string, patch: Partial<Track>) =>
    setTracks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    );
  const openTrackMenu = (e: React.MouseEvent, track: Track) => {
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, track });
  };
  const closeModal = useCallback(() => setModal(null), []);
  const openMini = async () => {
    setMini((v) => !v);
    if (window.desktop) await window.desktop.control(mini ? "restore" : "mini");
  };

  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    loadMedia()
      .then((records) => {
        if (!live) return;
        setTracks((prev) => {
          const result = [...prev];
          for (const record of records) {
            const index = result.findIndex((t) => t.id === record.id);
            let track =
              index >= 0
                ? { ...result[index] }
                : record.track
                  ? { ...record.track }
                  : undefined;
            if (!track) continue;
            if (record.file) {
              track.src = URL.createObjectURL(record.file);
              urls.push(track.src);
            }
            if (record.video) {
              track.video = URL.createObjectURL(record.video);
              urls.push(track.video);
            }
            if (record.image) {
              track.artwork = URL.createObjectURL(record.image);
              urls.push(track.artwork);
            }
            if (record.lyrics) { track.lyrics = record.lyrics; track.lyricsProvider = "local"; }
            if (index >= 0) result[index] = track;
            else result.push(track);
          }
          return result;
        });
      })
      .catch(() =>
        notify("本地资料库暂时无法读取；你仍可播放演示和在线试听。"),
      );
    return () => {
      live = false;
      urls.forEach(URL.revokeObjectURL);
    };
  }, [notify]);
  useEffect(() => {
    save("preferences", prefs);
  }, [prefs]);
  useEffect(() => {
    save("favorites", favorites);
  }, [favorites]);
  useEffect(() => {
    save("playlists", playlists);
  }, [playlists]);
  useEffect(() => {
    save(
      "addedTracks",
      tracks
        .filter(
          (t) => t.source === "preview" && !seed.some((s) => s.id === t.id),
        )
        .map((t) => ({
          ...t,
          artwork: t.artwork.startsWith("blob:")
            ? "./artwork/afterglow.svg"
            : t.artwork,
          video: undefined,
        })),
    );
  }, [tracks]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        prefs.theme === "system"
          ? media.matches
            ? "dark"
            : "light"
          : prefs.theme;
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [prefs.theme]);
  useEffect(() => {
    if (!sleepUntil) {
      setSleepLabel("");
      return;
    }
    const tick = () => {
      const remaining = sleepUntil - Date.now();
      if (remaining <= 0) {
        player.setPlaying(false);
        setSleepUntil(null);
        notify("睡眠定时已结束，音乐已暂停。");
      } else setSleepLabel(`${Math.ceil(remaining / 60000)} 分钟`);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [sleepUntil, player.setPlaying, notify]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement).closest(
          'input,textarea,select,[role="dialog"]',
        )
      )
        return;
      if (e.key === "Escape") {
        setMenu(null);
        setQueueOpen(false);
        if (!modal) setImmersive(false);
      }
      if (modal) return;
      if (e.code === "Space") {
        e.preventDefault();
        player.setPlaying((v) => !v);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "ArrowRight") {
        e.preventDefault();
        stableNext();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "ArrowLeft") {
        e.preventDefault();
        stablePrevious();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "l") {
        e.preventDefault();
        setImmersive((v) => !v);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setModal("settings");
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "f") {
        e.preventDefault();
        document
          .querySelector<HTMLInputElement>(".sidebar-search input")
          ?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, player.setPlaying, stableNext, stablePrevious]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const pointer = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".context-menu")) close();
    };
    window.addEventListener("mousedown", pointer);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("mousedown", pointer);
      window.removeEventListener("resize", close);
    };
  }, [menu]);
  useEffect(
    () => () => {
      clearTimeout(toastTimer.current);
      searchAbort.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (!apple) return;
    let live = true;
    void appleCharts(apple)
      .then((items) => {
        if (live) {
          setCharts(items);
          upsert(items);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [apple]);
  useEffect(() => {
    if (!apple || !page.startsWith("playlist:apple-playlist:")) {
      setPlaylistLoading(false);
      return;
    }
    const selected = cloudPlaylists.find((p) => p.id === page.slice(9));
    if (!selected || selected.loaded) {
      setPlaylistLoading(false);
      return;
    }
    let live = true;
    setPlaylistLoading(true);
    void loadApplePlaylist(apple, selected)
      .then((items) => {
        if (!live) return;
        upsert(items);
        setCloudPlaylists((v) =>
          v.map((p) =>
            p.id === selected.id
              ? { ...p, tracks: items.map((t) => t.id), loaded: true }
              : p,
          ),
        );
      })
      .catch((e) => {
        if (live)
          notify((e as Error).message || "播放列表读取失败，请重新打开。");
      })
      .finally(() => {
        if (live) setPlaylistLoading(false);
      });
    return () => {
      live = false;
    };
  }, [apple, page, cloudPlaylists.find((p) => p.id === page.slice(9))?.loaded]);
  useEffect(() => {
    if (
      !apple ||
      !prefs.appleAssets ||
      current.source !== "apple" ||
      (current.lyrics?.length && current.video)
    )
      return;
    let active = true;
    setAppleAssetStatus({
      id: current.id,
      message: "正在读取 Apple Music 歌词与动态封面…",
    });
    loadAppleAssets(apple, current)
      .then((patch) => {
        if (!active) return;
        const accepted: Partial<Track> = {};
        if (!current.lyrics?.length && patch.lyrics?.length)
        { accepted.lyrics = patch.lyrics; accepted.lyricsProvider = "apple"; }
        if (!current.video && patch.video) accepted.video = patch.video;
        if (Object.keys(accepted).length) patchTrack(current.id, accepted);
        setAppleAssetStatus({
          id: current.id,
          message: patch.lyricsError ? `歌词请求失败：${patch.lyricsError}，可检查网络后重试。` : patch.lyrics?.length
            ? "已读取 Apple Music 歌词"
            : "此曲目的 Apple Music 歌词未返回，可导入本地歌词。",
        });
      })
      .catch(() => {
        if (active)
          setAppleAssetStatus({
            id: current.id,
            message: "Apple Music 资源暂时不可用，可稍后重试或导入本地歌词。",
          });
      });
    return () => {
      active = false;
    };
  }, [apple, current.id, prefs.appleAssets, assetRetry]);

  const importAudio = async (files: FileList | null) => {
    if (!files?.length) return;
    let count = 0;
    for (const file of Array.from(files)) {
      if (
        !file.type.startsWith("audio/") &&
        !/\.(mp3|flac|m4a|wav|aac|ogg|opus)$/i.test(file.name)
      )
        continue;
      const name = file.name.replace(/\.[^.]+$/, "");
      const split = name.split(" - ");
      const track: Track = {
        id: crypto.randomUUID(),
        title: split.length > 1 ? split.slice(1).join(" - ") : name,
        artist: split.length > 1 ? split[0] : "本地音乐",
        album: "本地导入",
        artwork: "./artwork/night.svg",
        src: "",
        duration: 0,
        source: "local",
        colors: ["#344960", "#4d5e7b", "#778b95", "#283648"],
      };
      try {
        track.src = URL.createObjectURL(file);
        track.duration = await new Promise<number>((resolve) => {
          const media = new Audio();
          const timeout = setTimeout(() => {
            media.removeAttribute("src");
            resolve(0);
          }, 3000);
          media.onloadedmetadata = () => {
            clearTimeout(timeout);
            const duration = Number.isFinite(media.duration)
              ? media.duration
              : 0;
            media.removeAttribute("src");
            resolve(duration);
          };
          media.onerror = () => {
            clearTimeout(timeout);
            resolve(0);
          };
          media.src = track.src;
        });
        await storeMedia({ id: track.id, track: { ...track, src: "" }, file });
        upsert([track]);
        count++;
      } catch {
        notify("文件保存失败，可能是本地存储空间不足。");
        break;
      }
    }
    if (count) {
      navigate("local");
      notify(`已导入 ${count} 首音乐，保存在此设备的资料库中`);
    }
    if (audioInput.current) audioInput.current.value = "";
  };
  const importLyrics = async (file?: File) => {
    if (!file) return;
    const id = importTarget.current || currentId;
    const track = tracks.find((t) => t.id === id) || current;
    try {
      const lyrics = parseLyrics(await file.text(), track.duration || 600);
      if (!lyrics.length)
        throw new Error(
          "未找到有效时间戳，请选择带时间轴的 LRC 或 TTML 文件。",
        );
      await storeMedia({ id, lyrics });
      patchTrack(id, { lyrics, lyricsProvider: "local" });
      notify(`已导入 ${lyrics.length} 行歌词`);
      if (id === currentId) setImmersive(true);
    } catch (e) {
      notify((e as Error).message || "歌词导入失败");
    }
    if (lyricInput.current) lyricInput.current.value = "";
  };
  const importArt = async (file?: File) => {
    if (!file) return;
    const id = importTarget.current || currentId;
    try {
      const video = file.type.startsWith("video/");
      if (!video && !file.type.startsWith("image/"))
        throw new Error("请选择图片或 MP4／WebM 视频。");
      await storeMedia({ id, ...(video ? { video: file } : { image: file }) });
      patchTrack(
        id,
        video
          ? { video: URL.createObjectURL(file) }
          : { artwork: URL.createObjectURL(file) },
      );
      notify(video ? "动态封面已保存，打开歌词视图即可查看" : "专辑封面已保存");
    } catch (e) {
      notify((e as Error).message || "封面保存失败");
    }
    if (artInput.current) artInput.current.value = "";
  };
  const runSearch = async () => {
    if (!query.trim()) return;
    searchAbort.current?.abort();
    const controller = new AbortController();
    searchAbort.current = controller;
    setSearching(true);
    setSearchError("");
    setSearched(query.trim());
    try {
      const result = apple
        ? await searchApple(apple, query.trim())
        : await searchCatalog(query.trim(), controller.signal);
      if (!controller.signal.aborted) setOnlineResults(result);
    } catch (e) {
      if (!controller.signal.aborted && (e as Error).name !== "AbortError") {
        setSearchError(
          apple
            ? (e as Error).message || "Apple Music 搜索暂时不可用，请重试。"
            : "音乐目录暂时无法连接。请检查网络后重试，本地搜索仍然可用。",
        );
        setOnlineResults([]);
      }
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  };
  const createPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playlistName.trim()) return;
    setPlaylistSaving(true);
    try {
      const item = apple
        ? await createApplePlaylist(apple, playlistName.trim())
        : { id: crypto.randomUUID(), name: playlistName.trim(), tracks: [] };
      if (apple) setCloudPlaylists((p) => [...p, item]);
      else setPlaylists((p) => [...p, item]);
      setPlaylistName("");
      setModal(null);
      navigate(`playlist:${item.id}`);
      if (apple) notify("已在 Apple Music 中创建播放列表");
    } catch (e) {
      notify((e as Error).message || "播放列表创建失败。");
    } finally {
      setPlaylistSaving(false);
    }
  };
  const addPlaylist = async (id: string, track: Track) => {
    const target = allPlaylists.find((p) => p.id === id);
    if (!target) return;
    if (target.source === "apple") {
      if (!apple) return;
      try {
        await addApplePlaylist(apple, target, track);
        upsert([track]);
        setCloudPlaylists((p) =>
          p.map((list) =>
            list.id === id
              ? { ...list, tracks: [...new Set([...list.tracks, track.id])] }
              : list,
          ),
        );
        notify("已添加到 Apple Music 播放列表");
      } catch (e) {
        notify((e as Error).message || "添加失败");
      }
      return;
    }
    upsert([track]);
    setPlaylists((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, tracks: [...new Set([...p.tracks, track.id])] }
          : p,
      ),
    );
    notify("已添加到本机播放列表");
  };
  const addToLibrary = async (track: Track) => {
    if (!apple) return;
    try {
      await addAppleLibrary(apple, track);
      upsert([{ ...track, inLibrary: true }]);
      notify("已添加到 Apple Music 资料库");
      void syncApple();
    } catch (e) {
      notify((e as Error).message || "添加到资料库失败");
    }
  };
  const exportPlaylists = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            app: "MiviPlayer",
            version: 1,
            playlists: playlists.map((p) => ({
              name: p.name,
              tracks: p.tracks
                .map((id) => tracks.find((t) => t.id === id))
                .filter(Boolean)
                .map((t) => ({
                  title: t!.title,
                  artist: t!.artist,
                  url: t!.url || null,
                })),
            })),
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "MiviPlayer-Playlists.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    notify("播放列表已导出为 JSON");
  };

  const filtered = useMemo(() => {
    let list = apple ? libraryTracks : tracks;
    if (page === "favorites")
      list = tracks.filter((t) => favorites.includes(t.id));
    else if (page === "local")
      list = tracks.filter((t) => t.source === "local");
    else if (page === "search") {
      const q = query.toLocaleLowerCase();
      list = tracks.filter((t) =>
        `${t.title} ${t.artist} ${t.album}`.toLocaleLowerCase().includes(q),
      );
    } else if (page === "detail") list = detail?.tracks || [];
    else if (page.startsWith("playlist:"))
      list = (allPlaylists.find((p) => p.id === page.slice(9))?.tracks || [])
        .map((id) => tracks.find((t) => t.id === id))
        .filter((t): t is Track => !!t);
    if (sort === "title")
      list = [...list].sort((a, b) => a.title.localeCompare(b.title, "zh"));
    if (sort === "artist")
      list = [...list].sort((a, b) => a.artist.localeCompare(b.artist, "zh"));
    return list;
  }, [
    page,
    tracks,
    favorites,
    playlists,
    cloudPlaylists,
    apple,
    detail,
    query,
    sort,
  ]);
  const albumDetail = async (track: Track) => {
    try {
      const items =
        apple && track.source === "apple"
          ? await loadAppleAlbum(apple, track)
          : tracks.filter((t) => t.album === track.album);
      upsert(items);
      navigate("detail", {
        title: track.album,
        artist: track.artist,
        tracks: items,
        kind: "专辑",
      });
    } catch (e) {
      notify((e as Error).message || "专辑读取失败，请重试。");
    }
  };
  const albumCards = (list: Track[]) => (
    <div className="album-grid">
      {list.map((t) => (
        <div className="album-card" key={t.id}>
          <div className="album-art" onClick={() => albumDetail(t)}>
            <Cover track={t} />
            <button
              className="art-play"
              aria-label={`播放 ${t.title}`}
              onClick={(e) => {
                e.stopPropagation();
                playTrack(t, list);
              }}
            >
              <Play size={22} fill="currentColor" />
            </button>
            <button
              className="art-more"
              aria-label={`${t.title} 更多选项`}
              onClick={(e) => openTrackMenu(e, t)}
            >
              <Ellipsis size={20} />
            </button>
          </div>
          <button className="album-name" onClick={() => albumDetail(t)}>
            {t.album}
          </button>
          <button
            className="album-artist"
            onClick={() =>
              navigate("detail", {
                title: t.artist,
                tracks: tracks.filter((s) => s.artist === t.artist),
                kind: "艺人",
              })
            }
          >
            {t.artist}
          </button>
        </div>
      ))}
    </div>
  );
  const songTable = (list: Track[]) =>
    list.length ? (
      <div className="song-table" role="table" aria-label="歌曲列表">
        <div className="song-table-head" role="row">
          <span>#</span>
          <span>标题</span>
          <span className="artist-cell">艺人</span>
          <span className="album-cell">专辑</span>
          <span>
            <Clock3 size={13} />
          </span>
          <span />
        </div>
        {list.map((t, i) => (
          <div
            className={`song-row ${t.id === currentId ? "current" : ""}`}
            key={t.id}
            role="row"
            onDoubleClick={() => playTrack(t, list)}
          >
            <button
              className="row-number"
              onClick={() => playTrack(t, list)}
              aria-label={`播放 ${t.title}`}
            >
              {currentId === t.id && player.playing ? (
                <span className="equalizer-bars">
                  <i />
                  <i />
                  <i />
                </span>
              ) : (
                <>
                  <span>{i + 1}</span>
                  <Play size={13} fill="currentColor" />
                </>
              )}
            </button>
            <button className="row-track" onClick={() => playTrack(t, list)}>
              <Cover track={t} />
              <span>
                <strong>{t.title}</strong>
                <small>
                  {t.source === "preview"
                    ? "试听"
                    : t.source === "demo"
                      ? "原创演示"
                      : t.source === "local"
                        ? "本地"
                        : "Apple Music"}
                </small>
              </span>
            </button>
            <span className="artist-cell">{t.artist}</span>
            <span className="album-cell">{t.album}</span>
            <span className="duration-cell">
              {t.duration ? formatTime(t.duration) : "—"}
            </span>
            <div className="row-actions">
              <IconButton
                label={
                  favorites.includes(t.id)
                    ? `取消收藏 ${t.title}`
                    : `收藏 ${t.title}`
                }
                active={favorites.includes(t.id)}
                onClick={() => favorite(t.id)}
              >
                <Heart
                  size={14}
                  fill={favorites.includes(t.id) ? "currentColor" : "none"}
                />
              </IconButton>
              <IconButton
                label={`${t.title} 更多选项`}
                onClick={(e) => openTrackMenu(e, t)}
              >
                <Ellipsis size={19} />
              </IconButton>
            </div>
          </div>
        ))}
      </div>
    ) : (
      <div className="library-empty">
        <Library size={42} strokeWidth={1} />
        <h2>
          {page === "search" ? "没有找到匹配的歌曲" : "给这里添一点音乐。"}
        </h2>
        <p>
          {page === "local"
            ? "导入你喜欢的音乐，在这台设备上离线聆听。"
            : page === "favorites"
              ? "点击歌曲旁的爱心，收集喜欢的声音。"
              : page === "search"
                ? "试试其他关键词，或搜索在线音乐目录。"
                : "从歌曲三点菜单中添加到这个播放列表。"}
        </p>
        {page === "local" && (
          <button
            className="primary-button"
            onClick={() => audioInput.current?.click()}
          >
            <Plus size={16} />
            导入音乐
          </button>
        )}
      </div>
    );
  const navItem = (id: string, title: string, Icon: Icon) => (
    <button
      className={`nav-item ${page === id ? "selected" : ""}`}
      onClick={() => navigate(id)}
      key={id}
    >
      <Icon size={18} strokeWidth={1.7} />
      <span>{title}</span>
      {id === "favorites" && <small>{favorites.length}</small>}
    </button>
  );

  return (
    <div
      className={`app ${effectivePrefs.motion ? "" : "reduce-motion"} ${mini ? "mini-mode" : ""}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (!modal) void importAudio(e.dataTransfer.files);
      }}
    >
      <input
        ref={audioInput}
        type="file"
        accept="audio/*,.flac,.m4a,.opus"
        multiple
        hidden
        onChange={(e) => void importAudio(e.target.files)}
      />
      <input
        ref={lyricInput}
        type="file"
        accept=".lrc,.ttml,.xml"
        hidden
        onChange={(e) => void importLyrics(e.target.files?.[0])}
      />
      <input
        ref={artInput}
        type="file"
        accept="image/*,video/mp4,video/webm"
        hidden
        onChange={(e) => void importArt(e.target.files?.[0])}
      />
      {mini ? (
        <div className="mini-player">
          <Cover track={current} />
          <div>
            <strong>{current.title}</strong>
            <span>{current.artist}</span>
            <div className="mini-controls">
              <IconButton label="上一首" onClick={stablePrevious}>
                <SkipBack size={18} fill="currentColor" />
              </IconButton>
              <IconButton
                label={player.playing ? "暂停" : "播放"}
                onClick={() => player.setPlaying((v) => !v)}
              >
                {player.playing ? (
                  <Pause size={22} fill="currentColor" />
                ) : (
                  <Play size={22} fill="currentColor" />
                )}
              </IconButton>
              <IconButton label="下一首" onClick={stableNext}>
                <SkipForward size={18} fill="currentColor" />
              </IconButton>
            </div>
          </div>
          <IconButton
            label="返回完整播放器"
            className="mini-restore"
            onClick={() => void openMini()}
          >
            <Maximize2 size={15} />
          </IconButton>
          <input
            type="range"
            min="0"
            max={player.duration || 1}
            value={Math.min(player.position, player.duration || 1)}
            step=".1"
            onChange={(e) => player.seek(+e.target.value)}
            aria-label="播放进度"
          />
        </div>
      ) : (
        <>
          <aside className="sidebar">
            <div className="window-controls">
              <button
                className="traffic close"
                aria-label="关闭窗口"
                onClick={() =>
                  window.desktop
                    ? void window.desktop.control("close")
                    : notify("浏览器预览中，请使用浏览器关闭标签页。")
                }
              >
                <X size={8} />
              </button>
              <button
                className="traffic minimize"
                aria-label="最小化窗口"
                onClick={() =>
                  window.desktop
                    ? void window.desktop.control("minimize")
                    : void openMini()
                }
              >
                <span />
              </button>
              <button
                className="traffic maximize"
                aria-label="最大化窗口"
                onClick={() =>
                  window.desktop
                    ? void window.desktop.control("maximize")
                    : void document.documentElement
                        .requestFullscreen()
                        .catch(() => {})
                }
              >
                <Maximize2 size={7} />
              </button>
            </div>
            <div className="app-wordmark">
              <Music2 size={27} fill="currentColor" strokeWidth={1.7} />
              <span>音乐</span>
            </div>
            <form
              className="sidebar-search"
              onSubmit={(e) => {
                e.preventDefault();
                navigate("search");
                void runSearch();
              }}
            >
              <Search size={14} />
              <input
                aria-label="搜索音乐"
                placeholder="搜索"
                value={query}
                onFocus={() => {
                  if (page !== "search") navigate("search");
                }}
                onChange={(e) => setQuery(e.target.value)}
              />
              <kbd>⌘ F</kbd>
            </form>
            <nav aria-label="主要导航">
              <div className="nav-group">
                {navItem("home", "主页", Home)}
                {navItem("discover", "新发现", Sparkles)}
                {navItem("radio", "广播", Radio)}
              </div>
              <div className="nav-group">
                <h3>资料库</h3>
                {navItem("recent", "最近添加", Clock3)}
                {navItem("artists", "艺人", UserRound)}
                {navItem("albums", "专辑", Disc3)}
                {navItem("songs", "歌曲", Music2)}
                {navItem("favorites", apple ? "本机收藏" : "喜爱的歌曲", Heart)}
                {navItem("local", "本地音乐", FolderOpen)}
              </div>
              <div className="nav-group playlist-nav">
                <h3>
                  播放列表
                  <button
                    onClick={() => setModal("playlist")}
                    aria-label="新建播放列表"
                  >
                    <Plus size={14} />
                  </button>
                </h3>
                {cloudPlaylists.map((p) =>
                  navItem(`playlist:${p.id}`, p.name, ListMusic),
                )}
                {cloudPlaylists.length > 0 && (
                  <div className="playlist-divider">本机播放列表</div>
                )}
                {playlists.map((p) =>
                  navItem(`playlist:${p.id}`, p.name, ListMusic),
                )}
                <button
                  className="nav-item create-playlist"
                  onClick={() => setModal("playlist")}
                >
                  <Plus size={17} />
                  <span>新建播放列表</span>
                </button>
              </div>
            </nav>
            <button
              className="sidebar-account"
              onClick={() => setModal("account")}
            >
              <span className="avatar">
                <UserRound size={17} />
              </span>
              <span>
                {apple ? "Apple Music 已连接" : "连接 Apple Music"}
                <small>
                  {restoring
                    ? "正在恢复登录…"
                    : accountStatus.storefront
                      ? regionName(accountStatus.storefront)
                      : "你的音乐，随处可听"}
                </small>
              </span>
              <ChevronRight size={13} />
            </button>
          </aside>
          <div className="main-shell">
            <header className="toolbar">
              <div className="toolbar-transport">
                <IconButton
                  label="随机播放"
                  active={shuffle}
                  onClick={() => setShuffle((v) => !v)}
                >
                  <Shuffle size={16} />
                </IconButton>
                <IconButton label="上一首" onClick={stablePrevious}>
                  <SkipBack size={21} fill="currentColor" />
                </IconButton>
                <IconButton
                  label={player.playing ? "暂停" : "播放"}
                  className="toolbar-play"
                  onClick={() => player.setPlaying((v) => !v)}
                >
                  {player.loading && player.playing ? (
                    <LoaderCircle size={23} className="spin" />
                  ) : player.playing ? (
                    <Pause size={24} fill="currentColor" />
                  ) : (
                    <Play size={24} fill="currentColor" />
                  )}
                </IconButton>
                <IconButton label="下一首" onClick={stableNext}>
                  <SkipForward size={21} fill="currentColor" />
                </IconButton>
                <IconButton
                  label={`循环模式：${["关闭", "列表循环", "单曲循环"][repeat]}`}
                  active={!!repeat}
                  onClick={() => setRepeat((v) => (v + 1) % 3)}
                  className="repeat-button"
                >
                  <Repeat size={16} />
                  {repeat === 2 && <sup>1</sup>}
                </IconButton>
              </div>
              <div className="now-playing">
                <button
                  className="toolbar-art"
                  onClick={() => setImmersive(true)}
                  aria-label="打开正在播放与歌词"
                >
                  <Cover track={current} />
                </button>
                <div className="toolbar-track">
                  <button onClick={() => setImmersive(true)}>
                    <strong>{current.title}</strong>
                    <span>
                      {current.artist} — {current.album}
                    </span>
                  </button>
                  <div className="toolbar-progress">
                    <span>{formatTime(player.position)}</span>
                    <input
                      type="range"
                      min="0"
                      max={player.duration || 1}
                      value={Math.min(player.position, player.duration || 1)}
                      step=".1"
                      onChange={(e) => player.seek(+e.target.value)}
                      aria-label="播放进度"
                      style={
                        {
                          "--progress": `${(player.position / (player.duration || 1)) * 100}%`,
                        } as React.CSSProperties
                      }
                    />
                    <span>{formatTime(player.duration)}</span>
                  </div>
                </div>
                <IconButton
                  label={
                    favorites.includes(currentId)
                      ? "取消收藏当前歌曲"
                      : "收藏当前歌曲"
                  }
                  onClick={() => favorite(currentId)}
                  active={favorites.includes(currentId)}
                >
                  <Heart
                    size={16}
                    fill={
                      favorites.includes(currentId) ? "currentColor" : "none"
                    }
                  />
                </IconButton>
              </div>
              <div className="toolbar-right">
                <div className="toolbar-volume">
                  <IconButton
                    label={prefs.volume ? "静音" : "取消静音"}
                    onClick={() =>
                      updatePrefs({ volume: prefs.volume ? 0 : 0.7 })
                    }
                  >
                    {prefs.volume ? (
                      <Volume2 size={17} />
                    ) : (
                      <VolumeX size={17} />
                    )}
                  </IconButton>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step=".01"
                    value={prefs.volume}
                    onChange={(e) => updatePrefs({ volume: +e.target.value })}
                    aria-label="音量"
                  />
                </div>
                <span className="toolbar-divider" />
                <IconButton
                  label="显示歌词"
                  active={immersive}
                  onClick={() => setImmersive((v) => !v)}
                >
                  <MessageSquareText size={18} />
                </IconButton>
                <IconButton
                  label="待播清单"
                  active={queueOpen}
                  onClick={() => setQueueOpen((v) => !v)}
                >
                  <ListMusic size={20} />
                </IconButton>
                <IconButton
                  label="更多选项"
                  onClick={(e) => setMenu({ x: e.clientX, y: e.clientY })}
                >
                  <Ellipsis size={22} />
                </IconButton>
              </div>
            </header>
            <main className="content" key={`${page}-${detail?.title || ""}`}>
              <div className="content-navigation">
                <div>
                  <IconButton
                    label="后退"
                    disabled={!historyIndex}
                    onClick={() => setHistoryIndex((i) => Math.max(0, i - 1))}
                  >
                    <ChevronLeft size={21} />
                  </IconButton>
                  <IconButton
                    label="前进"
                    disabled={historyIndex >= history.length - 1}
                    onClick={() =>
                      setHistoryIndex((i) =>
                        Math.min(history.length - 1, i + 1),
                      )
                    }
                  >
                    <ChevronRight size={21} />
                  </IconButton>
                </div>
                {sleepUntil && (
                  <button
                    className="sleep-indicator"
                    onClick={() => setModal("sleep")}
                  >
                    <Timer size={13} />
                    {sleepLabel}后停止
                  </button>
                )}
                <button
                  className="user-avatar"
                  onClick={() => setModal("settings")}
                  aria-label="账户与设置"
                >
                  <UserRound size={18} />
                </button>
              </div>
              {(apple || restoring) && (
                <div className="account-strip">
                  <div>
                    <Apple size={16} fill="currentColor" />
                    <strong>
                      {restoring && !apple
                        ? "正在恢复 Apple Music 会话"
                        : "Apple Music"}
                    </strong>
                    <span>
                      {accountStatus.storefront
                        ? regionName(accountStatus.storefront)
                        : "正在读取账户地区"}
                    </span>
                  </div>
                  <div>
                    <span>
                      {syncing
                        ? syncProgress
                        : lastSync
                          ? `上次同步 ${new Date(lastSync).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`
                          : ""}
                    </span>
                    {apple && (
                      <button
                        disabled={syncing}
                        onClick={() => void syncApple()}
                      >
                        {syncing ? (
                          <LoaderCircle size={13} className="spin" />
                        ) : (
                          <ArrowDownToLine size={13} />
                        )}
                        同步资料库
                      </button>
                    )}
                  </div>
                </div>
              )}
              {apple && accountStatus.engine === "edge-sign-in" && (
                <div className="engine-banner" role="status">
                  <LoaderCircle size={16} className="spin" />
                  <span>
                    正在准备全曲播放引擎。请在 Edge 的 Apple
                    官方窗口登录同一个账户，完成后会自动回到客户端播放。
                  </span>
                </div>
              )}
              {page === "home" && apple && (
                <>
                  <div className="page-title">
                    <h1>主页</h1>
                    <span>你的 Apple Music 资料库</span>
                  </div>
                  <section className="content-section">
                    <div className="section-heading">
                      <h2>资料库最近添加</h2>
                      <button onClick={() => navigate("songs")}>
                        显示全部
                      </button>
                    </div>
                    {libraryTracks.length ? (
                      albumCards(libraryTracks.slice(0, 12))
                    ) : (
                      <div className="library-empty">
                        <Library size={36} />
                        <h2>
                          {syncing ? "正在同步你的音乐" : "你的资料库还是空的"}
                        </h2>
                        <p>
                          {syncing
                            ? syncProgress
                            : "搜索 Apple Music，并将喜欢的歌曲加入资料库。"}
                        </p>
                        <button
                          className="primary-button"
                          onClick={() => navigate("search")}
                        >
                          搜索 Apple Music
                        </button>
                      </div>
                    )}
                  </section>
                  {cloudPlaylists.length > 0 && (
                    <section className="content-section">
                      <div className="section-heading">
                        <h2>你的播放列表</h2>
                        <span className="muted">与 Apple Music 同步</span>
                      </div>
                      <div className="cloud-playlist-grid">
                        {cloudPlaylists.map((list) => (
                          <button
                            key={list.id}
                            onClick={() => navigate(`playlist:${list.id}`)}
                          >
                            {list.artwork ? (
                              <img src={list.artwork} alt="" />
                            ) : (
                              <div>
                                <ListMusic size={32} />
                              </div>
                            )}
                            <strong>{list.name}</strong>
                            <span>
                              {list.editable ? "可编辑" : "Apple Music"}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  {charts.length > 0 && (
                    <section className="content-section">
                      <div className="section-heading">
                        <h2>你所在地区的热门歌曲</h2>
                        <button onClick={() => navigate("discover")}>
                          显示全部
                        </button>
                      </div>
                      {albumCards(charts.slice(0, 6))}
                    </section>
                  )}
                </>
              )}
              {page === "discover" && apple && (
                <>
                  <div className="page-title">
                    <h1>新发现</h1>
                    <span>
                      {accountStatus.storefront
                        ? regionName(accountStatus.storefront)
                        : "Apple Music"}
                    </span>
                  </div>
                  <section className="content-section">
                    <div className="section-heading">
                      <h2>Apple Music 热门</h2>
                      <button
                        onClick={() => {
                          if (charts.length) void playTrack(charts[0], charts);
                        }}
                      >
                        <Play size={13} />
                        播放全部
                      </button>
                    </div>
                    {charts.length ? (
                      albumCards(charts)
                    ) : (
                      <div className="search-status">
                        正在读取账户地区的目录。也可直接使用搜索。
                      </div>
                    )}
                  </section>
                </>
              )}
              {page === "home" && !apple && (
                <>
                  <div className="page-title">
                    <h1>主页</h1>
                    <span>好音乐，常相伴。</span>
                  </div>
                  <div className="featured-grid">
                    <article
                      className="feature-card afterglow-feature"
                      onClick={() => albumDetail(demo)}
                    >
                      <img src={demo.artwork} alt="" />
                      <div className="feature-content">
                        <span className="eyebrow">
                          MIVI SESSIONS · 原创精选
                        </span>
                        <h2>
                          把时间，
                          <br />
                          留给喜欢的声音。
                        </h2>
                        <p>晚风来信 · Afterglow</p>
                        <span className="feature-subtitle">
                          一段音乐，一点属于自己的时间。
                        </span>
                      </div>
                      <button
                        className="feature-play"
                        aria-label="播放晚风来信"
                        onClick={(e) => {
                          e.stopPropagation();
                          playTrack(demo);
                          setImmersive(true);
                        }}
                      >
                        <Play size={24} fill="currentColor" />
                      </button>
                    </article>
                    <article
                      className="feature-card favorites-feature"
                      onClick={() => navigate("favorites")}
                    >
                      <div className="feature-collage">
                        {[seed[2], seed[1], seed[7]]
                          .filter(Boolean)
                          .map((t, i) => (
                            <Cover
                              key={t.id}
                              track={t}
                              className={`collage-${i}`}
                            />
                          ))}
                      </div>
                      <div className="feature-content">
                        <span className="eyebrow">为你精选</span>
                        <h2>
                          熟悉的旋律，
                          <br />
                          每次都有新心情。
                        </h2>
                        <p>你的私藏歌单</p>
                        <span className="feature-subtitle">
                          把喜欢的歌，一直听下去。
                        </span>
                      </div>
                      <button
                        className="feature-play"
                        aria-label="播放喜爱的歌曲"
                        onClick={(e) => {
                          e.stopPropagation();
                          const list = tracks.filter((t) =>
                            favorites.includes(t.id),
                          );
                          if (list.length) playTrack(list[0], list);
                          else notify("先收藏一些喜欢的歌曲吧");
                        }}
                      >
                        <Play size={24} fill="currentColor" />
                      </button>
                    </article>
                  </div>
                  <section className="content-section">
                    <div className="section-heading">
                      <h2>
                        值得一听 <ChevronRight size={20} />
                      </h2>
                      <button onClick={() => navigate("discover")}>
                        显示全部
                      </button>
                    </div>
                    {albumCards(tracks.slice(1, 7))}
                  </section>
                  <section className="content-section">
                    <div className="section-heading">
                      <h2>
                        最近添加 <ChevronRight size={20} />
                      </h2>
                      <button onClick={() => navigate("recent")}>
                        显示全部
                      </button>
                    </div>
                    <div className="compact-grid">
                      {tracks.slice(0, 6).map((t) => (
                        <div
                          className={`compact-song ${currentId === t.id ? "current" : ""}`}
                          key={t.id}
                        >
                          <button onClick={() => playTrack(t)}>
                            <Cover track={t} />
                            <span>
                              <strong>{t.title}</strong>
                              <small>{t.artist}</small>
                            </span>
                          </button>
                          <IconButton
                            label={`播放 ${t.title}`}
                            onClick={() => playTrack(t)}
                          >
                            <Play size={17} fill="currentColor" />
                          </IconButton>
                          <IconButton
                            label={`${t.title} 更多选项`}
                            onClick={(e) => openTrackMenu(e, t)}
                          >
                            <Ellipsis size={20} />
                          </IconButton>
                        </div>
                      ))}
                    </div>
                  </section>
                  <div className="home-note">
                    <AudioLines size={14} />
                    <span>
                      试听热门歌曲，或导入自己的音乐。让每次聆听，都刚刚好。
                    </span>
                    <button onClick={() => audioInput.current?.click()}>
                      导入音乐 <ChevronRight size={13} />
                    </button>
                  </div>
                </>
              )}
              {page === "discover" && !apple && (
                <>
                  <div className="page-title">
                    <h1>新发现</h1>
                    <span>下一首心动，在这里。</span>
                  </div>
                  <div className="discover-banner">
                    <Cover track={seed[1]} />
                    <div>
                      <span className="eyebrow">今日试听精选</span>
                      <h2>
                        让好音乐，
                        <br />
                        不期而遇。
                      </h2>
                      <p>从 Billie Eilish 到 Laufey，发现新的单曲循环。</p>
                      <button
                        className="primary-button"
                        onClick={() => playTrack(seed[1], seed.slice(1))}
                      >
                        <Play size={15} fill="currentColor" />
                        播放精选
                      </button>
                    </div>
                  </div>
                  <section className="content-section">
                    <div className="section-heading">
                      <h2>编辑精选</h2>
                      <span className="muted">Apple 提供试听片段</span>
                    </div>
                    {albumCards(seed.slice(1))}
                  </section>
                </>
              )}
              {page === "radio" && (
                <>
                  <div className="page-title">
                    <h1>广播</h1>
                    <span>随心开播，随时好听。</span>
                  </div>
                  <div className="radio-grid">
                    {[
                      {
                        title: "你的私人电台",
                        desc: "随机播放整个资料库",
                        genre: "",
                        art: "./artwork/afterglow.svg",
                        color: "#a16663",
                      },
                      {
                        title: "安静的夜",
                        desc: "原创氛围音乐 · 循环聆听",
                        genre: "Ambient",
                        art: "./artwork/night.svg",
                        color: "#2c4867",
                      },
                      {
                        title: "流行之声",
                        desc: "精选流行试听 · 随机播放",
                        genre: "Pop",
                        art: seed[3]?.artwork,
                        color: "#ab735a",
                      },
                    ].map((s) => (
                      <button
                        key={s.title}
                        className="radio-card"
                        style={{ background: s.color }}
                        onClick={() => {
                          const pool = apple ? libraryTracks : tracks;
                          const list = s.genre
                            ? pool.filter((t) => t.genre === s.genre)
                            : pool;
                          if (list.length) {
                            setShuffle(true);
                            setRepeat(1);
                            playTrack(
                              list[Math.floor(Math.random() * list.length)],
                              list,
                            );
                          }
                        }}
                      >
                        <img src={s.art} alt="" />
                        <Radio size={25} />
                        <h2>{s.title}</h2>
                        <p>{s.desc}</p>
                        <span>
                          <Play size={15} fill="currentColor" />
                          立即收听
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="settings-footnote">
                    {apple ? "私人电台从你的资料库中连续随机播放。" : "私人电台根据本版资料库连续随机播放；在线曲目为试听片段。"}
                  </p>
                </>
              )}
              {page === "artists" && (
                <>
                  <div className="page-title">
                    <h1>艺人</h1>
                    <span>
                      {new Set(libraryTracks.map((t) => t.artist)).size} 位艺人
                    </span>
                  </div>
                  <div className="artist-grid">
                    {[...new Set(libraryTracks.map((t) => t.artist))].map(
                      (artist) => {
                        const list = libraryTracks.filter(
                          (t) => t.artist === artist,
                        );
                        return (
                          <button
                            className="artist-card"
                            key={artist}
                            onClick={() =>
                              navigate("detail", {
                                title: artist,
                                tracks: list,
                                kind: "艺人",
                              })
                            }
                          >
                            <Cover track={list[0]} />
                            <strong>{artist}</strong>
                            <span>{list.length} 首歌曲</span>
                          </button>
                        );
                      },
                    )}
                  </div>
                </>
              )}
              {(page === "albums" || page === "recent") && (
                <>
                  <div className="page-title">
                    <h1>{page === "albums" ? "专辑" : "最近添加"}</h1>
                    <span>{libraryTracks.length} 首歌曲</span>
                  </div>
                  {albumCards([...libraryTracks].reverse())}
                </>
              )}
              {page === "search" && (
                <>
                  <div className="page-title">
                    <h1>搜索</h1>
                    <span>发现下一首喜欢。</span>
                  </div>
                  <form
                    className="main-search"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runSearch();
                    }}
                  >
                    <Search size={20} />
                    <input
                      aria-label="搜索歌曲、艺人或专辑"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="歌曲、艺人或专辑"
                    />
                    <button
                      className="primary-button"
                      disabled={searching || !query.trim()}
                    >
                      {searching ? (
                        <LoaderCircle size={15} className="spin" />
                      ) : (
                        <Search size={15} />
                      )}
                      搜索在线目录
                    </button>
                  </form>
                  {query && (
                    <>
                      <div className="section-heading">
                        <h2>资料库中的结果</h2>
                        <span className="muted">{filtered.length} 首</span>
                      </div>
                      {songTable(filtered)}
                    </>
                  )}
                  {(searched || searching) && (
                    <section className="content-section">
                      <div className="section-heading">
                        <h2>在线音乐目录</h2>
                        <span className="muted">
                          {apple
                            ? `Apple Music · ${accountStatus.storefront ? regionName(accountStatus.storefront) : "账户目录"}`
                            : "Apple iTunes · 试听"}
                        </span>
                      </div>
                      {searching ? (
                        <div className="search-status">
                          <LoaderCircle size={22} className="spin" />
                          正在寻找「{searched}」…
                        </div>
                      ) : searchError ? (
                        <div className="search-status">
                          <p>{searchError}</p>
                          <button
                            className="text-button"
                            onClick={() => void runSearch()}
                          >
                            重试
                          </button>
                        </div>
                      ) : onlineResults.length ? (
                        songTable(onlineResults)
                      ) : (
                        <div className="search-status">
                          没有找到「{searched}」的结果，试试艺人或英文歌名。
                        </div>
                      )}
                    </section>
                  )}
                  {!query && (
                    <div className="search-suggestions">
                      <h2>浏览灵感</h2>
                      {[
                        "Billie Eilish",
                        "Taylor Swift",
                        "Laufey",
                        "周杰伦",
                        "陈奕迅",
                        "Ambient",
                      ].map((term) => (
                        <button key={term} onClick={() => setQuery(term)}>
                          <Search size={15} />
                          {term}
                          <ChevronRight size={15} />
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              {(["songs", "favorites", "local", "detail"].includes(page) ||
                page.startsWith("playlist:")) && (
                <>
                  {page === "detail" && detail && filtered.length ? (
                    <div className="detail-heading">
                      <Cover track={filtered[0]} />
                      <div>
                        <span className="eyebrow">{detail.kind}</span>
                        <h1>{detail.title}</h1>
                        <p>{detail.artist}</p>
                        <span className="muted">
                          {filtered.length} 首歌曲 ·{" "}
                          {filtered[0].year || "你的资料库"}
                        </span>
                        <div className="detail-actions">
                          <button
                            className="primary-button"
                            onClick={() => playTrack(filtered[0], filtered)}
                          >
                            <Play size={15} fill="currentColor" />
                            播放
                          </button>
                          <button
                            className="secondary-button"
                            onClick={() => {
                              setShuffle(true);
                              playTrack(
                                filtered[
                                  Math.floor(Math.random() * filtered.length)
                                ],
                                filtered,
                              );
                            }}
                          >
                            <Shuffle size={15} />
                            随机播放
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`page-title library-title ${page === "favorites" ? "favorites-title" : ""}`}
                    >
                      <div>
                        {page === "favorites" && (
                          <span className="favorites-emblem">
                            <Heart size={28} fill="currentColor" />
                          </span>
                        )}
                        <h1>
                          {page === "songs"
                            ? "歌曲"
                            : page === "favorites"
                              ? "喜爱的歌曲"
                              : page === "local"
                                ? "本地音乐"
                                : allPlaylists.find(
                                    (p) => p.id === page.slice(9),
                                  )?.name || "播放列表"}
                        </h1>
                        <span>{filtered.length} 首歌曲</span>
                      </div>
                      <div className="library-title-actions">
                        {page === "local" && (
                          <button
                            className="secondary-button"
                            onClick={() => audioInput.current?.click()}
                          >
                            <Plus size={15} />
                            导入音乐
                          </button>
                        )}
                        {filtered.length > 0 && (
                          <button
                            className="primary-button"
                            onClick={() => playTrack(filtered[0], filtered)}
                          >
                            <Play size={14} fill="currentColor" />
                            播放
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="list-toolbar">
                    <span>
                      {page === "local"
                        ? "保存在此设备 · 支持拖放导入"
                        : "双击歌曲播放，点击爱心收藏"}
                    </span>
                    <label>
                      排序
                      <select
                        aria-label="歌曲排序"
                        value={sort}
                        onChange={(e) => setSort(e.target.value)}
                      >
                        <option value="default">默认</option>
                        <option value="title">标题</option>
                        <option value="artist">艺人</option>
                      </select>
                    </label>
                  </div>
                  {playlistLoading && (
                    <div className="search-status">
                      <LoaderCircle size={20} className="spin" />
                      正在读取 Apple Music 播放列表…
                    </div>
                  )}
                  {!playlistLoading && songTable(filtered)}
                </>
              )}
              <footer className="content-footer">
                <Music2 size={13} />
                <span>MiviPlayer</span>
                <i />
                每个时刻，都有好音乐。
              </footer>
            </main>
          </div>
          {immersive && (
            <Lyrics
              track={current}
              prefs={effectivePrefs}
              player={player}
              favorite={favorites.includes(currentId)}
              shuffle={shuffle}
              repeat={repeat}
              onClose={() => setImmersive(false)}
              onNext={stableNext}
              onPrevious={stablePrevious}
              onFavorite={() => favorite(currentId)}
              onShuffle={() => setShuffle((v) => !v)}
              onRepeat={() => setRepeat((v) => (v + 1) % 3)}
              onVolume={(volume) => updatePrefs({ volume })}
              onMenu={(x, y) => setMenu({ x, y, track: current })}
              assetStatus={
                appleAssetStatus.id === currentId
                  ? appleAssetStatus.message
                  : undefined
              }
              onImport={() => importFor("lyrics")}
              onRetryAssets={apple && current.source === "apple" && prefs.appleAssets ? () => setAssetRetry(v => v + 1) : undefined}
              onQueue={() => setQueueOpen((v) => !v)}
            />
          )}
        </>
      )}
      {queueOpen && (
        <aside
          className={`queue-panel ${immersive ? "on-immersive" : ""}`}
          aria-label="待播清单"
        >
          <header>
            <h2>待播清单</h2>
            <IconButton
              label="关闭待播清单"
              onClick={() => setQueueOpen(false)}
            >
              <X size={17} />
            </IconButton>
          </header>
          <div className="queue-now">
            <span>正在播放</span>
            <div>
              <Cover track={current} />
              <p>
                <strong>{current.title}</strong>
                <small>{current.artist}</small>
              </p>
              <AudioLines size={18} />
            </div>
          </div>
          <div className="queue-label">
            <span>接下来播放</span>
            <button onClick={() => setQueue([currentId])}>清空</button>
          </div>
          <div className="queue-items">
            {queue
              .slice(Math.max(0, queue.indexOf(currentId) + 1))
              .map((id, i) => {
                const t = tracks.find((t) => t.id === id);
                return t ? (
                  <div className="queue-item" key={`${id}-${i}`}>
                    <button onClick={() => playTrack(t)}>
                      <Cover track={t} />
                      <span>
                        <strong>{t.title}</strong>
                        <small>{t.artist}</small>
                      </span>
                    </button>
                    <IconButton
                      label={`移出队列 ${t.title}`}
                      onClick={() =>
                        setQueue((q) => {
                          const index =
                            Math.max(0, q.indexOf(currentId) + 1) + i;
                          return q.filter((_, j) => j !== index);
                        })
                      }
                    >
                      <X size={13} />
                    </IconButton>
                  </div>
                ) : null;
              })}
            {queue.indexOf(currentId) >= queue.length - 1 && (
              <div className="queue-empty">
                <ListMusic size={27} />
                <p>还没有待播歌曲</p>
                <small>从歌曲的三点菜单添加。</small>
              </div>
            )}
          </div>
        </aside>
      )}
      {menu && (
        <div
          className="context-menu"
          role="menu"
          aria-label={menu.track ? "歌曲菜单" : "更多选项"}
          style={{
            left: Math.max(8, Math.min(menu.x - 180, window.innerWidth - 268)),
            top: Math.max(
              8,
              Math.min(
                menu.y + 12,
                window.innerHeight - (menu.track ? 440 : 420),
              ),
            ),
          }}
          onClick={() => setMenu(null)}
        >
          {menu.track ? (
            <>
              <div className="menu-track-label">
                {menu.track.title}
                <small>{menu.track.artist}</small>
              </div>
              <button role="menuitem" onClick={() => playTrack(menu.track!)}>
                <Play size={15} />
                立即播放
              </button>
              <button
                role="menuitem"
                onClick={() => addQueue(menu.track!, true)}
              >
                <ListMusic size={15} />
                下一首播放
              </button>
              <button role="menuitem" onClick={() => addQueue(menu.track!)}>
                <Plus size={15} />
                稍后播放
              </button>
              <hr />
              {apple && menu.track.source === "apple" && (
                <button
                  role="menuitem"
                  disabled={menu.track.inLibrary}
                  onClick={() => void addToLibrary(menu.track!)}
                >
                  <Plus size={15} />
                  {menu.track.inLibrary
                    ? "已在 Apple Music 资料库"
                    : "添加到 Apple Music 资料库"}
                </button>
              )}
              <button role="menuitem" onClick={() => favorite(menu.track!.id)}>
                <Heart
                  size={15}
                  fill={
                    favorites.includes(menu.track.id) ? "currentColor" : "none"
                  }
                />
                {favorites.includes(menu.track.id)
                  ? "取消收藏"
                  : "添加到喜爱的歌曲"}
              </button>
              {allPlaylists.map((p) => (
                <button
                  role="menuitem"
                  key={p.id}
                  onClick={() => addPlaylist(p.id, menu.track!)}
                >
                  <ListMusic size={15} />
                  添加到「{p.name}」
                </button>
              ))}
              <hr />
              <button
                role="menuitem"
                onClick={() => importFor("lyrics", menu.track!.id)}
              >
                <MessageSquareText size={15} />
                导入同步歌词…
              </button>
              <button
                role="menuitem"
                onClick={() => importFor("art", menu.track!.id)}
              >
                <ImagePlus size={15} />
                导入封面或动态封面…
              </button>
              {menu.track.url && (
                <button
                  role="menuitem"
                  onClick={() => external(menu.track!.url!)}
                >
                  <ExternalLink size={15} />在 Apple Music 中打开
                </button>
              )}
            </>
          ) : (
            <>
              <button role="menuitem" onClick={() => setModal("settings")}>
                <Settings2 size={16} />
                设置…<kbd>Ctrl ,</kbd>
              </button>
              <hr />
              <button
                role="menuitem"
                onClick={() => audioInput.current?.click()}
              >
                <FolderOpen size={16} />
                导入本地音乐…
              </button>
              <button role="menuitem" onClick={() => setModal("playlist")}>
                <Plus size={16} />
                新建播放列表…
              </button>
              <button role="menuitem" onClick={() => setQueueOpen((v) => !v)}>
                <ListMusic size={16} />
                待播清单
              </button>
              <hr />
              <button role="menuitem" onClick={() => setModal("eq")}>
                <SlidersHorizontal size={16} />
                均衡器…{prefs.eqEnabled && <Check size={14} />}
              </button>
              <button role="menuitem" onClick={() => setModal("sleep")}>
                <Timer size={16} />
                睡眠定时…{sleepUntil && <small>{sleepLabel}</small>}
              </button>
              <button role="menuitem" onClick={() => void openMini()}>
                <Minimize2 size={16} />
                迷你播放器
              </button>
              <button role="menuitem" onClick={() => setImmersive(true)}>
                <MessageSquareText size={16} />
                沉浸歌词视图<kbd>Ctrl L</kbd>
              </button>
              <hr />
              <button role="menuitem" onClick={exportPlaylists}>
                <ArrowDownToLine size={16} />
                导出播放列表…
              </button>
              <button role="menuitem" onClick={() => setModal("shortcuts")}>
                <SquareArrowOutUpRight size={16} />
                键盘快捷键
              </button>
            </>
          )}
        </div>
      )}
      {(modal === "settings" || modal === "account") && (
        <Settings
          initialTab={modal === "account" ? "account" : "general"}
          prefs={prefs}
          update={updatePrefs}
          onClose={closeModal}
          connected={!!apple?.isAuthorized}
          connecting={connecting}
          onConnect={(token) => void connect(token)}
          onDisconnect={() => void disconnect()}
          onSync={() => void syncApple()}
          status={accountStatus}
          syncing={syncing}
          lastSync={lastSync}
          counts={{
            songs: libraryTracks.filter((t) => t.source === "apple").length,
            playlists: cloudPlaylists.length,
          }}
        />
      )}
      {modal === "eq" && (
        <Equalizer prefs={prefs} update={updatePrefs} onClose={closeModal} />
      )}
      {modal === "playlist" && (
        <Modal
          title="新建播放列表"
          onClose={closeModal}
          className="small-modal"
        >
          <div className="modal-symbol">
            <ListMusic size={29} />
          </div>
          <h2>新建播放列表</h2>
          <p>
            {apple
              ? "将在你的 Apple Music 账户中创建。"
              : "给喜欢的音乐，一个专属的角落。"}
          </p>
          <form onSubmit={createPlaylist}>
            <label htmlFor="playlist-name">名称</label>
            <input
              id="playlist-name"
              autoFocus
              value={playlistName}
              onChange={(e) => setPlaylistName(e.target.value)}
              placeholder="我的播放列表"
              maxLength={50}
            />
            <div className="modal-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={closeModal}
              >
                取消
              </button>
              <button
                className="primary-button"
                disabled={!playlistName.trim() || playlistSaving}
              >
                {playlistSaving ? "正在创建…" : "创建"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {modal === "sleep" && (
        <Modal title="睡眠定时" onClose={closeModal} className="small-modal">
          <div className="modal-symbol">
            <Timer size={29} />
          </div>
          <h2>让音乐陪你入眠。</h2>
          <p>
            {sleepUntil
              ? `音乐将在 ${sleepLabel}后暂停。`
              : "定时结束后，音乐会自动暂停。"}
          </p>
          <div className="sleep-options">
            {[5, 15, 30, 45, 60, 90].map((m) => (
              <button
                key={m}
                onClick={() => {
                  setSleepUntil(Date.now() + m * 60000);
                  setModal(null);
                  notify(`已设置 ${m} 分钟睡眠定时`);
                }}
              >
                {m}
                <span>分钟</span>
              </button>
            ))}
          </div>
          {sleepUntil && (
            <button
              className="text-button"
              onClick={() => {
                setSleepUntil(null);
                setModal(null);
                notify("已取消睡眠定时");
              }}
            >
              取消定时
            </button>
          )}
        </Modal>
      )}
      {modal === "shortcuts" && (
        <Modal title="键盘快捷键" onClose={closeModal} className="small-modal">
          <h2>键盘快捷键</h2>
          <p>手不离键盘，也能自在聆听。</p>
          <div className="shortcut-list">
            {[
              ["播放 / 暂停", "Space"],
              ["下一首", "Ctrl →"],
              ["上一首", "Ctrl ←"],
              ["显示 / 隐藏歌词", "Ctrl L"],
              ["打开设置", "Ctrl ,"],
              ["退出歌词 / 关闭面板", "Esc"],
            ].map(([title, key]) => (
              <div key={title}>
                <span>{title}</span>
                <kbd>{key}</kbd>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={16} />
          <span>{toast}</span>
          <button onClick={() => setToast("")} aria-label="关闭提示">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
