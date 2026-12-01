import type { MusicInstance } from "./types";

type State = {
  open?: boolean;
  configured?: boolean;
  authorized?: boolean;
  loginPending?: boolean;
  storefrontId?: string;
  time?: number;
  duration?: number;
  volume?: number;
  playbackState?: number;
  loadingError?: string;
  error?: string;
  engine?: string;
  drm?: boolean | null;
  subscription?: boolean | null;
  playbackMode?: string;
};
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function request(action: string, payload?: unknown): Promise<any> {
  if (!window.desktop?.appleSession)
    throw new Error("请使用 Windows 桌面版的官方账户登录。");
  const value = await window.desktop.appleSession(action, payload);
  // The new official window can be at about:blank or navigating for its first few polls.
  if (action === "status" && value.error === "not-ready")
    return { ...value, configured: false, authorized: false };
  if (value.error) {
    if (value.error === "superseded")
      throw new DOMException("已切换到另一首歌曲", "AbortError");
    const errors: Record<string, string> = {
      "not-authorized": "Apple 官方页面尚未完成登录。",
      "not-ready": "Apple 官方播放器仍在加载，请稍后重试。",
      "window-closed": "Apple 官方登录窗口已关闭。",
      "permission-denied": "Apple Music 未授权此资源，请检查订阅和账户地区。",
      "request-failed": "Apple Music 请求未成功，请稍后重试。",
      "edge-unavailable":
        "此电脑未找到 Microsoft Edge，当前内核无法播放受保护的完整曲目。",
      "drm-unavailable":
        "播放引擎暂不支持受保护音频，请更新 Microsoft Edge 后重试。",
      "engine-closed": "全曲播放引擎已关闭，请重新播放并完成引擎登录。",
      "engine-start-failed": "无法启动全曲播放引擎，请关闭它的旧窗口后重试。",
      "engine-login-timeout": "全曲播放引擎登录等待已结束，请重试。",
      "storefront-required": "请先同步账户地区，再播放 Apple Music 曲目。",
      "subscription-required":
        "当前播放账户未返回有效的 Apple Music 订阅权限。",
      "preview-only":
        "Apple 会话仅返回试听权限，已停止试听。请检查播放引擎中的账户与订阅。",
    };
    throw new Error(errors[value.error] || "Apple Music 请求未成功。");
  }
  return value;
}

class OfficialMusic implements MusicInstance {
  isAuthorized = true;
  storefrontId = "";
  currentPlaybackTime = 0;
  currentPlaybackDuration = 0;
  subscription: boolean | null = null;
  drm: boolean | null = null;
  engine = "";
  playbackMode = "unknown";
  private level = 0.7;
  private listeners = new Map<string, Set<(event: unknown) => void>>();
  private poll?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private previousPlaybackState = 0;
  readonly api = {
    music: async (
      path: string,
      options?: Record<string, unknown>,
      apiRequest?: { fetchOptions: { method: string; body?: string } },
    ) => request("api", { path, options, request: apiRequest }),
  };
  constructor(state: State) {
    this.apply(state);
    this.poll = setTimeout(() => void this.update(), 1000);
  }
  private emit(event: string, payload: unknown = {}) {
    this.listeners.get(event)?.forEach((fn) => fn(payload));
  }
  private apply(state: State) {
    const wasAuthorized = this.isAuthorized;
    this.isAuthorized = !!state.authorized;
    this.storefrontId = state.storefrontId || this.storefrontId;
    const previousEngine = this.engine;
    this.subscription = state.subscription ?? this.subscription;
    this.drm = state.drm ?? this.drm;
    this.engine = state.engine || this.engine;
    const previousMode = this.playbackMode;
    this.playbackMode = state.playbackMode || "unknown";
    this.currentPlaybackTime = state.time || 0;
    this.currentPlaybackDuration = state.duration || 0;
    if (typeof state.volume === "number") this.level = state.volume;
    this.emit("playbackTimeDidChange");
    this.emit("accountStatusDidChange");
    if (this.playbackMode === "preview" && previousMode !== "preview") {
      this.pause();
      this.emit("playbackError", {
        message:
          "当前播放账户只返回试听权限，已停止试听。请检查引擎中的 Apple Music 订阅。",
      });
    }
    if (previousEngine === "edge" && this.engine === "edge-ready")
      this.emit("playbackError", {
        message: "全曲播放引擎已关闭，请重新播放。",
      });
    // MusicKit playbackState 5 is completed. Only emit at the transition.
    if (state.playbackState === 5 && this.previousPlaybackState !== 5)
      this.emit("playbackEnded");
    this.previousPlaybackState = state.playbackState || 0;
    if (wasAuthorized !== this.isAuthorized)
      this.emit("authorizationStatusDidChange");
  }
  private async update() {
    try {
      const state: State = await request("status");
      if (state.configured || !state.open) this.apply(state);
    } catch {
      /* A page navigation can briefly replace the SDK. */
    }
    if (!this.isAuthorized) this.stopped = true;
    if (!this.stopped)
      this.poll = setTimeout(
        () => void this.update(),
        this.previousPlaybackState === 2 ? 250 : 1000,
      );
  }
  get volume() {
    return this.level;
  }
  set volume(value: number) {
    this.level = value;
    void request("control", { operation: "volume", value }).catch(() => {});
  }
  async authorize() {
    return "";
  }
  async unauthorize() {
    this.stopped = true;
    clearTimeout(this.poll);
    await request("logout");
    this.isAuthorized = false;
  }
  dispose() {
    this.stopped = true;
    clearTimeout(this.poll);
  }
  async setQueue(queue: {
    song?: string;
    librarySong?: string;
    expectedDuration?: number;
  }) {
    this.apply(
      await request("control", {
        operation: "queue",
        value: queue.song || queue.librarySong,
        library: !!queue.librarySong,
        expectedDuration: queue.expectedDuration,
      }),
    );
  }
  async play() {
    this.apply(await request("control", { operation: "play" }));
  }
  pause() {
    void request("control", { operation: "pause" }).catch(() => {});
  }
  async seekToTime(value: number) {
    await request("control", { operation: "seek", value });
  }
  addEventListener(event: string, listener: (event: unknown) => void) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
  }
  removeEventListener(event: string, listener: (event: unknown) => void) {
    this.listeners.get(event)?.delete(listener);
  }
}

export async function restoreOfficialApple(): Promise<MusicInstance | null> {
  if (!window.desktop?.appleSession) return null;
  await request("open", { silent: true });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const state: State = await request("status");
    if (!state.open || state.loadingError) return null;
    if (state.authorized) return new OfficialMusic(state);
    await delay(1200);
  }
  return null;
}

export async function connectOfficialApple(): Promise<MusicInstance> {
  await request("open");
  const deadline = Date.now() + 10 * 60 * 1000;
  let attemptedAuthorization = false;
  while (Date.now() < deadline) {
    const state: State = await request("status");
    if (!state.open)
      throw new Error("已关闭 Apple 官方登录窗口，登录尚未完成。");
    if (state.loadingError) throw new Error(state.loadingError);
    if (state.authorized) {
      await request("hide");
      return new OfficialMusic(state);
    }
    // The website can close its account sheet before its MusicKit state updates.
    // Continue waiting across the verification/success callback instead of failing early.
    if (state.configured && !attemptedAuthorization) {
      attemptedAuthorization = true;
      await request("authorize");
    }
    await delay(1500);
  }
  throw new Error("Apple 登录等待已结束，请重试。");
}
