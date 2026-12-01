import { useCallback, useEffect, useRef, useState } from "react";
import type { MusicInstance, AccountStatus } from "./types";
import { connectApple } from "./musickit";
import { restoreOfficialApple } from "./appleOfficial";
import { syncLibrary } from "./appleCatalog";
export type LibrarySnapshot = Awaited<ReturnType<typeof syncLibrary>>;
export function useAppleAccount(
  notify: (s: string) => void,
  applySnapshot: (s: LibrarySnapshot | null) => void,
) {
  const [apple, setApple] = useState<MusicInstance | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState("");
  const [lastSync, setLastSync] = useState(0);
  const [status, setStatus] = useState<AccountStatus>({
    storefront: "",
    subscription: null,
    drm: null,
  });
  const generation = useRef(0);
  const current = useRef<MusicInstance | null>(null);
  current.current = apple;
  const syncTask = useRef<Promise<void> | null>(null);
  const lastSyncRef = useRef(0);
  const sync = useCallback(
    async (instance?: MusicInstance) => {
      const target = instance || current.current;
      if (!target?.isAuthorized) return;
      if (syncTask.current) return syncTask.current;
      const epoch = generation.current;
      const task = (async () => {
        setSyncing(true);
        setProgress("正在读取 Apple Music 资料库…");
        try {
          const snapshot = await syncLibrary(target, setProgress);
          if (epoch !== generation.current) return;
          applySnapshot(snapshot);
          setStatus((v) => ({ ...v, storefront: snapshot.storefront }));
          setLastSync(snapshot.syncedAt);
          lastSyncRef.current = snapshot.syncedAt;
          notify(
            `已同步 ${snapshot.tracks.length} 首歌曲和 ${snapshot.playlists.length} 个播放列表`,
          );
        } catch (e) {
          if (epoch === generation.current)
            notify((e as Error).message || "资料库同步失败，保留之前的结果。");
        } finally {
          setSyncing(false);
          setProgress("");
        }
      })();
      syncTask.current = task;
      await task;
      if (syncTask.current === task) syncTask.current = null;
    },
    [applySnapshot, notify],
  );
  const connect = useCallback(
    async (token: string) => {
      const epoch = ++generation.current;
      setConnecting(true);
      try {
        const instance = await connectApple(token);
        if (epoch !== generation.current) {
          instance.dispose?.();
          return;
        }
        current.current?.dispose?.();
        current.current = instance;
        setApple(instance);
        setRestoring(false);
        notify("Apple Music 已连接，正在同步账户资料库…");
        await sync(instance);
      } catch (e) {
        if (epoch === generation.current)
          notify((e as Error).message || "Apple Music 连接未完成。");
      } finally {
        if (epoch === generation.current) setConnecting(false);
      }
    },
    [notify, sync],
  );
  const disconnect = useCallback(async () => {
    generation.current++;
    const old = current.current;
    old?.pause();
    old?.dispose?.();
    current.current = null;
    setApple(null);
    applySnapshot(null);
    setStatus({ storefront: "", subscription: null, drm: null });
    setLastSync(0);
    try {
      await old?.unauthorize();
      notify("已退出 Apple Music");
    } catch {
      notify("会话已断开，退出官方页面时遇到网络错误。");
    }
  }, [notify, applySnapshot]);
  useEffect(() => {
    if (!window.desktop?.appleSession) return;
    let live = true;
    const epoch = generation.current;
    setRestoring(true);
    void restoreOfficialApple()
      .then((instance) => {
        if (!live || epoch !== generation.current) {
          instance?.dispose?.();
          return;
        }
        if (instance) {
          current.current = instance;
          setApple(instance);
          void sync(instance);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (live) setRestoring(false);
      });
    return () => {
      live = false;
    };
  }, [sync]);
  useEffect(() => {
    if (!apple) return;
    const changed = () => {
      if (!apple.isAuthorized) {
        generation.current++;
        apple.dispose?.();
        setApple(null);
        applySnapshot(null);
        notify("Apple Music 会话已结束，请重新连接。");
        return;
      }
      setStatus((previous) => {
        const next = {
          ...previous,
          subscription: apple.subscription ?? null,
          drm: apple.drm ?? null,
          engine: apple.engine,
          playbackMode: apple.playbackMode,
        };
        return JSON.stringify(previous) === JSON.stringify(next)
          ? previous
          : next;
      });
    };
    apple.addEventListener("authorizationStatusDidChange", changed);
    apple.addEventListener("accountStatusDidChange", changed);
    changed();
    const onFocus = () => {
      if (Date.now() - lastSyncRef.current > 120000) void sync(apple);
    };
    const timer = setInterval(() => void sync(apple), 5 * 60000);
    window.addEventListener("focus", onFocus);
    return () => {
      apple.removeEventListener("authorizationStatusDidChange", changed);
      apple.removeEventListener("accountStatusDidChange", changed);
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [apple, applySnapshot, notify, sync]);
  return {
    apple,
    connecting,
    restoring,
    syncing,
    progress,
    lastSync,
    status,
    connect,
    syncApple: () => sync(),
    disconnect,
  };
}
