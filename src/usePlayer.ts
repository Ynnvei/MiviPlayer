import { useCallback, useEffect, useRef, useState } from "react";
import type { MusicInstance, Preferences, Track } from "./types";

export function usePlayer(
  track: Track,
  prefs: Preferences,
  next: () => void,
  previous: () => void,
  notify: (message: string) => void,
  apple: MusicInstance | null,
) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const localAudio = useRef<HTMLAudioElement | null>(null);
  const previewAudio = useRef<HTMLAudioElement | null>(null);
  const graph = useRef<{
    context: AudioContext;
    source: MediaElementAudioSourceNode;
    filters: BiquadFilterNode[];
  } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(track.duration);
  const [loading, setLoading] = useState(false);
  const playingRef = useRef(false);
  playingRef.current = playing;
  const nextRef = useRef(next);
  nextRef.current = next;
  const noticeRef = useRef(notify);
  noticeRef.current = notify;
  const appleRef = useRef(apple);
  appleRef.current = apple;
  const sourceRef = useRef(track.source);
  sourceRef.current = track.source;
  const activeId = useRef(track.id);
  const prepared = useRef<Promise<void>>(Promise.resolve());
  const playTask = useRef<{ id: string; promise: Promise<void> } | null>(null);

  useEffect(() => {
    const local = new Audio(),
      preview = new Audio();
    localAudio.current = local;
    previewAudio.current = preview;
    audio.current = local;
    for (const el of [local, preview]) {
      el.preload = "metadata";
      el.ontimeupdate = () => {
        if (el === audio.current && sourceRef.current !== "apple")
          setPosition(el.currentTime);
      };
      el.onloadedmetadata = () => {
        if (el === audio.current && Number.isFinite(el.duration))
          setDuration(el.duration);
      };
      el.onended = () => {
        if (el === audio.current) nextRef.current();
      };
      el.oncanplay = () => {
        if (el === audio.current) setLoading(false);
      };
      el.onerror = () => {
        if (el === audio.current && el.error && el.getAttribute("src")) {
          setLoading(false);
          setPlaying(false);
          noticeRef.current("暂时无法播放这首歌曲。请检查网络或重新导入文件。");
        }
      };
    }
    return () => {
      for (const el of [local, preview]) {
        el.pause();
        el.removeAttribute("src");
        el.load();
      }
      audio.current = null;
      localAudio.current = null;
      previewAudio.current = null;
      graph.current?.context.close();
      graph.current = null;
    };
  }, []);

  const play = useCallback(() => {
    const id = activeId.current;
    if (playTask.current?.id === id) return playTask.current.promise;
    const promise = (async () => {
      try {
        await prepared.current;
        if (id !== activeId.current || !playingRef.current) return;
        if (sourceRef.current === "preview" && appleRef.current?.isAuthorized)
          throw new Error(
            "已连接账户，请从 Apple Music 目录选择曲目；此旧条目是试听片段。",
          );
        if (sourceRef.current === "apple") {
          if (!appleRef.current?.isAuthorized)
            throw new Error("请先在设置中连接 Apple Music。");
          await appleRef.current.play();
        } else {
          await graph.current?.context.resume();
          await audio.current?.play();
        }
        if (id === activeId.current) setLoading(false);
      } catch (e) {
        if (id !== activeId.current) return;
        if ((e as DOMException).name === "AbortError") return;
        setPlaying(false);
        setLoading(false);
        noticeRef.current(
          sourceRef.current === "apple" ||
            (sourceRef.current === "preview" && appleRef.current?.isAuthorized)
            ? (e as Error).message || "Apple Music 播放未成功。"
            : "播放未成功，请检查音频文件或网络连接。",
        );
      }
    })();
    const task = { id, promise };
    playTask.current = task;
    void promise.finally(() => {
      if (playTask.current === task) playTask.current = null;
    });
    return promise;
  }, []);
  useEffect(() => {
    localAudio.current?.pause();
    previewAudio.current?.pause();
    const el =
      track.source === "preview" || track.source === "apple"
        ? previewAudio.current
        : localAudio.current;
    if (!el) return;
    audio.current = el;
    activeId.current = track.id;
    setPosition(0);
    setDuration(track.duration);
    setLoading(false);
    el.pause();
    appleRef.current?.pause();
    if (track.source === "apple") {
      el.removeAttribute("src");
      prepared.current = appleRef.current
        ? appleRef.current.setQueue({
            ...(track.catalogId || track.id.startsWith("apple:")
              ? { song: track.catalogId || track.id.replace("apple:", "") }
              : { librarySong: track.libraryId }),
            expectedDuration: track.duration,
          })
        : Promise.reject(new Error("请先连接 Apple Music"));
      void prepared.current.catch(() => {});
      if (playingRef.current) {
        setLoading(true);
        void play();
      }
    } else {
      prepared.current = Promise.resolve();
      el.src = track.src;
      if (playingRef.current) {
        setLoading(true);
        void play();
      }
    }
  }, [track.id, track.src, apple, play]);
  useEffect(() => {
    if (playing) void play();
    else {
      audio.current?.pause();
      appleRef.current?.pause();
    }
  }, [playing, play]);
  useEffect(() => {
    if (audio.current) audio.current.volume = prefs.volume;
    if (apple) apple.volume = prefs.volume;
  }, [prefs.volume, apple, track.id]);
  useEffect(() => {
    if (!apple || track.source !== "apple") return;
    const update = () => {
      setPosition(apple.currentPlaybackTime || 0);
      if (apple.currentPlaybackDuration)
        setDuration(apple.currentPlaybackDuration);
    };
    const ended = () => nextRef.current();
    const error = (event: unknown) => {
      setPlaying(false);
      setLoading(false);
      noticeRef.current(
        (event as { message?: string })?.message ||
          "Apple Music 播放已中断，请重新播放。",
      );
    };
    apple.addEventListener("playbackTimeDidChange", update);
    apple.addEventListener("playbackEnded", ended);
    apple.addEventListener("playbackError", error);
    return () => {
      apple.removeEventListener("playbackTimeDidChange", update);
      apple.removeEventListener("playbackEnded", ended);
      apple.removeEventListener("playbackError", error);
    };
  }, [apple, track.source]);
  useEffect(() => {
    const el = localAudio.current;
    if (!el || track.source === "apple") return;
    // Remote previews stay on their normal media path; EQ only processes local/demo audio.
    const enabled = prefs.eqEnabled && track.source !== "preview";
    if (enabled && !graph.current) {
      const context = new AudioContext();
      const source = context.createMediaElementSource(el);
      const filters = [
        32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000,
      ].map((f) => {
        const filter = context.createBiquadFilter();
        filter.type = "peaking";
        filter.frequency.value = f;
        filter.Q.value = 1.1;
        return filter;
      });
      graph.current = { context, source, filters };
    }
    const g = graph.current;
    if (g) {
      g.source.disconnect();
      g.filters.forEach((f) => f.disconnect());
      if (enabled) {
        let previous: AudioNode = g.source;
        g.filters.forEach((f, i) => {
          f.gain.value = prefs.eq[i];
          previous.connect(f);
          previous = f;
        });
        previous.connect(g.context.destination);
        if (playingRef.current) void g.context.resume();
      } else g.source.connect(g.context.destination);
    }
  }, [prefs.eq, prefs.eqEnabled, track.source]);
  const seek = useCallback(
    (time: number) => {
      const value = Math.max(0, Math.min(time, duration || track.duration));
      if (track.source === "apple") void appleRef.current?.seekToTime(value);
      else if (audio.current && Number.isFinite(audio.current.duration)) {
        const ended = audio.current.ended;
        audio.current.currentTime = value;
        if (ended && playingRef.current) void play();
      }
      setPosition(value);
    },
    [duration, track.source, track.duration, play],
  );
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: [{ src: new URL(track.artwork, location.href).href }],
    });
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => setPlaying(true)],
      ["pause", () => setPlaying(false)],
      ["nexttrack", next],
      ["previoustrack", previous],
      ["seekto", (e) => seek(e.seekTime || 0)],
      ["seekbackward", () => seek(position - 10)],
      ["seekforward", () => seek(position + 10)],
    ];
    handlers.forEach(([key, fn]) => {
      try {
        navigator.mediaSession.setActionHandler(key, fn);
      } catch {
        /* OS may not support every media action */
      }
    });
  }, [track, next, previous, seek, position]);
  return { playing, setPlaying, position, duration, loading, seek };
}
