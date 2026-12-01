import { useEffect, useRef, useState } from "react";
import {
  Apple,
  AudioLines,
  Check,
  ChevronRight,
  ExternalLink,
  Globe2,
  KeyRound,
  LoaderCircle,
  MessageSquareText,
  Monitor,
  Moon,
  Palette,
  SlidersHorizontal,
  Sun,
  UserRound,
  X,
} from "lucide-react";
import type { Preferences, AccountStatus } from "./types";
import { regionName } from "./appleCatalog";
import { version } from "../package.json";
import NetworkSettings from "./NetworkSettings";

export function Modal({
  title,
  children,
  onClose,
  className = "",
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const root = ref.current;
    root?.focus();
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
      if (e.key !== "Tab" || !root) return;
      const list = [
        ...root.querySelectorAll<HTMLElement>(
          "button:not([disabled]), input:not([disabled]), textarea, select, a[href]",
        ),
      ].filter((el) => el.offsetParent !== null);
      const first = list[0];
      const last = list.at(-1);
      if (
        e.shiftKey &&
        (document.activeElement === first || document.activeElement === root)
      ) {
        e.preventDefault();
        last?.focus();
      } else if (
        !e.shiftKey &&
        (document.activeElement === last || document.activeElement === root)
      ) {
        e.preventDefault();
        first?.focus();
      }
    }
    root?.addEventListener("keydown", key);
    return () => {
      root?.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <button
          className="modal-close icon-button"
          onClick={onClose}
          aria-label="关闭对话框"
        >
          <X size={17} />
        </button>
        {children}
      </div>
    </div>
  );
}
export function Toggle({
  value,
  onChange,
  label,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      className={`toggle ${value ? "on" : ""}`}
      role="switch"
      aria-checked={value}
      aria-label={label}
      onClick={() => onChange(!value)}
    >
      <span />
    </button>
  );
}
const external = (url: string) =>
  window.desktop
    ? window.desktop.external(url)
    : window.open(url, "_blank", "noopener,noreferrer");
type Props = {
  prefs: Preferences;
  update: (p: Partial<Preferences>) => void;
  onClose: () => void;
  connected: boolean;
  connecting: boolean;
  onConnect: (token: string) => void;
  onDisconnect: () => void;
  onSync: () => void;
  initialTab?: string;
  status?: AccountStatus;
  syncing?: boolean;
  lastSync?: number;
  counts?: { songs: number; playlists: number };
};
export default function Settings(p: Props) {
  const [tab, setTab] = useState(p.initialTab || "general");
  const [token, setToken] = useState(
    () =>
      sessionStorage.getItem("sequoia.developerToken") ||
      import.meta.env.VITE_APPLE_MUSIC_DEVELOPER_TOKEN ||
      "",
  );
  const [browserNotice, setBrowserNotice] = useState("");
  const officialDesktop = !!window.desktop?.appleSession;
  const signIn = () => {
    if (officialDesktop) p.onConnect("");
    else if (token.trim()) {
      sessionStorage.setItem("sequoia.developerToken", token.trim());
      p.onConnect(token);
    } else {
      external("https://music.apple.com/cn/new");
      setBrowserNotice(
        "已打开 Apple Music 官方网站。网页版预览不会自动同步该网页的账号；请用 Windows 桌面版连接资料库。",
      );
    }
  };
  const tabs = [
    { id: "general", icon: Palette, title: "外观" },
    { id: "playback", icon: AudioLines, title: "播放" },
    { id: "lyrics", icon: MessageSquareText, title: "歌词" },
    { id: "account", icon: UserRound, title: "Apple 账户" },
    { id: "network", icon: Globe2, title: "网络" },
  ];
  return (
    <Modal title="设置" onClose={p.onClose} className="settings-modal">
      <div className="settings-tabs">
        {tabs.map(({ id, icon: Icon, title }) => (
          <button
            onClick={() => setTab(id)}
            key={id}
            className={tab === id ? "active" : ""}
          >
            <Icon size={24} strokeWidth={1.6} />
            <span>{title}</span>
          </button>
        ))}
      </div>
      <div className="settings-body">
        {tab === "general" && (
          <>
            <div className="settings-heading">
              <Palette size={22} />
              <div>
                <h2>熟悉的样子，随你的心意。</h2>
                <p>为桌面而设计的音乐体验。</p>
              </div>
            </div>
            <label className="field-label">外观</label>
            <div className="theme-options">
              {(
                [
                  { id: "light", title: "浅色", icon: Sun },
                  { id: "dark", title: "深色", icon: Moon },
                  { id: "system", title: "跟随系统", icon: Monitor },
                ] as const
              ).map(({ id, title, icon: Icon }) => (
                <button
                  key={id}
                  className={p.prefs.theme === id ? "active" : ""}
                  onClick={() => p.update({ theme: id })}
                >
                  <div className={`theme-preview ${id}`}>
                    <i />
                    <i />
                    <i />
                  </div>
                  <span>
                    <Icon size={14} />
                    {title}
                    {p.prefs.theme === id && <Check size={13} />}
                  </span>
                </button>
              ))}
            </div>
            <div className="setting-group">
              <div className="setting-row">
                <div>
                  <strong>流体背景</strong>
                  <p>随专辑配色缓慢流动的沉浸背景。</p>
                </div>
                <Toggle
                  label="流体背景"
                  value={p.prefs.fluid}
                  onChange={(v) => p.update({ fluid: v })}
                />
              </div>
              <div className="setting-row">
                <div>
                  <strong>界面动画</strong>
                  <p>平滑滚动、封面呼吸与视图过渡。</p>
                </div>
                <Toggle
                  label="界面动画"
                  value={p.prefs.motion}
                  onChange={(v) => p.update({ motion: v })}
                />
              </div>
            </div>
            <p className="settings-footnote">
              系统开启“减少动态效果”时，会自动减少动画。
            </p>
          </>
        )}
        {tab === "playback" && (
          <>
            <div className="settings-heading">
              <AudioLines size={22} />
              <div>
                <h2>认真对待每一个声音。</h2>
                <p>本地音乐与在线播放。</p>
              </div>
            </div>
            <div className="setting-group">
              <div className="setting-row">
                <div>
                  <strong>播放音量</strong>
                  <p>也可使用顶部音量控制。</p>
                </div>
                <span className="value-badge">
                  {Math.round(p.prefs.volume * 100)}%
                </span>
              </div>
              <input
                className="wide-range"
                type="range"
                min="0"
                max="1"
                step=".01"
                value={p.prefs.volume}
                onChange={(e) => p.update({ volume: +e.target.value })}
                aria-label="默认播放音量"
              />
              <div className="setting-row">
                <div>
                  <strong>均衡器</strong>
                  <p>本地音乐与内置演示支持 10 段音频调节。</p>
                </div>
                <Toggle
                  value={p.prefs.eqEnabled}
                  onChange={(v) => p.update({ eqEnabled: v })}
                  label="启用均衡器"
                />
              </div>
            </div>
            <div className="info-card">
              <SlidersHorizontal size={20} />
              <div>
                <strong>为自己的耳朵调音</strong>
                <p>在三点菜单中打开“均衡器”，选择预设或手动调节。</p>
              </div>
            </div>
            <p className="settings-footnote">
              连接账户后，搜索和播放使用账户地区的 Apple Music
              目录。标准内核不支持受保护音频时，会启用系统 Microsoft Edge
              全曲引擎；首次需在其官方窗口登录同一个账户。未登录时明确提供
              iTunes 试听。
            </p>
            <p className="settings-footnote">
              支持导入浏览器能解码的 MP3、WAV、M4A、AAC、OGG 和 FLAC；受 DRM
              保护的本地文件不受支持。
            </p>
          </>
        )}
        {tab === "lyrics" && (
          <>
            <div className="settings-heading">
              <MessageSquareText size={22} />
              <div>
                <h2>每一句，都恰如其分。</h2>
                <p>为同步歌词调整你的阅读体验。</p>
              </div>
            </div>
            <div className="setting-group">
              <div className="setting-row">
                <strong>歌词字号</strong>
                <span className="value-badge">{p.prefs.fontSize} px</span>
              </div>
              <input
                className="wide-range"
                type="range"
                min="28"
                max="46"
                step="1"
                value={p.prefs.fontSize}
                onChange={(e) => p.update({ fontSize: +e.target.value })}
                aria-label="歌词字号"
              />
              <div className="setting-row">
                <div>
                  <strong>歌词时间微调</strong>
                  <p>正值使歌词提前，负值使歌词延后。</p>
                </div>
                <span className="value-badge">
                  {p.prefs.lyricOffset > 0 ? "+" : ""}
                  {p.prefs.lyricOffset.toFixed(1)} s
                </span>
              </div>
              <input
                className="wide-range"
                type="range"
                min="-5"
                max="5"
                step=".1"
                value={p.prefs.lyricOffset}
                onChange={(e) => p.update({ lyricOffset: +e.target.value })}
                aria-label="歌词时间微调"
              />
            </div>
            <p className="settings-footnote">
              在歌曲的三点菜单中导入 .lrc 或 .ttml 文件。歌词按整句同步。
              点击任意一句可跳转到对应位置。
            </p>
          </>
        )}
        {tab === "account" && (
          <>
            <div className="account-heading">
              <div className="apple-mark">
                <Apple size={33} fill="currentColor" />
              </div>
              <h2>你的音乐，与你同在。</h2>
              <p>连接 Apple Music，读取账户资料库。</p>
            </div>
            {p.connected ? (
              <div className="account-connected">
                <span>
                  <Check size={17} /> 已连接 Apple Music
                </span>
                <button
                  className="primary-button"
                  disabled={p.syncing}
                  onClick={p.onSync}
                >
                  {p.syncing
                    ? "正在同步全部资料库…"
                    : "同步 Apple Music 资料库"}
                </button>
                <div className="account-summary">
                  <span>
                    账户地区：
                    {p.status?.storefront
                      ? regionName(p.status.storefront)
                      : "正在读取"}
                  </span>
                  <span>
                    云端资料库：{p.counts?.songs || 0} 首歌曲 ·{" "}
                    {p.counts?.playlists || 0} 个播放列表
                  </span>
                  <span>
                    全曲引擎：
                    {p.status?.engine === "edge"
                      ? "Microsoft Edge · Widevine"
                      : p.status?.engine === "edge-sign-in"
                        ? "等待同一账户登录"
                        : "首次播放时自动连接"}
                  </span>
                  <span>
                    订阅权限：
                    {p.status?.subscription === true
                      ? "已确认"
                      : p.status?.subscription === false
                        ? "播放账户未返回订阅"
                        : "播放时由 Apple 校验"}
                  </span>
                </div>
                {officialDesktop && (
                  <button
                    className="text-button"
                    onClick={() => {
                      void window.desktop!.appleSession!("open");
                    }}
                  >
                    打开 Apple Music 官方窗口
                  </button>
                )}
                {officialDesktop && ["edge", "edge-sign-in"].includes(p.status?.engine || "") && <button className="text-button" onClick={() => { void window.desktop!.appleSession!("show-engine").catch(() => {}) }}>显示全曲播放引擎</button>}
                <button className="text-button" onClick={p.onDisconnect}>
                  退出登录
                </button>
              </div>
            ) : (
              <>
                <button
                  className="apple-login"
                  disabled={p.connecting}
                  onClick={signIn}
                >
                  {p.connecting ? (
                    <LoaderCircle size={18} className="spin" />
                  ) : (
                    <Apple size={18} fill="currentColor" />
                  )}
                  {p.connecting
                    ? "请在 Apple 官方窗口完成登录…"
                    : "通过 Apple 官方页面登录"}
                </button>
                <p className="account-security">
                  {officialDesktop
                    ? "将在独立的 Apple 官方窗口登录，无需手动填写开发者令牌。"
                    : "浏览器预览会打开 Apple 官方网站；同步资料库请使用 Windows 桌面版。"}
                </p>
                {browserNotice && (
                  <p className="account-browser-notice" role="status">
                    {browserNotice}
                  </p>
                )}
              </>
            )}
            <details className="developer-details">
              <summary>
                <KeyRound size={15} /> 高级：使用自己的 MusicKit 应用
                <ChevronRight size={14} />
              </summary>
              <label htmlFor="developer-token">
                Apple Music Developer Token
              </label>
              <textarea
                id="developer-token"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                spellCheck={false}
                placeholder="可选：由你自己的 MusicKit 应用签发的 JWT 令牌"
                rows={3}
              />
              <p>
                独立配置 MusicKit 应用时使用。前面的 Windows
                官方窗口登录无需填写此项。令牌仅在当前会话保存。
              </p>
              <button
                className="text-button"
                disabled={!token.trim() || p.connecting}
                onClick={() => {
                  sessionStorage.setItem(
                    "sequoia.developerToken",
                    token.trim(),
                  );
                  p.onConnect(token);
                }}
              >
                使用应用令牌连接
              </button>
              <br />
              <button
                className="text-button"
                onClick={() =>
                  external("https://developer.apple.com/musickit/")
                }
              >
                查看 Apple MusicKit 配置说明 <ExternalLink size={12} />
              </button>
            </details>
            <div className="setting-row">
              <div>
                <strong>自动读取歌词与动态封面</strong>
                <p>使用当前 Apple Music 授权会话请求资源。</p>
              </div>
              <Toggle
                label="自动读取 Apple Music 歌词与动态封面"
                value={p.prefs.appleAssets}
                onChange={(v) => p.update({ appleAssets: v })}
              />
            </div>
            <div className="account-notice">
              <strong>歌词与动态封面</strong>
              <p>
                歌词与动态封面依曲目及网络环境提供。获取失败时可重试，也可导入本地歌词和封面。
              </p>
            </div>
          </>
        )}
        {tab === "network" && <NetworkSettings />}
      </div>
      <footer className="settings-version">
        <img src="./icon.svg" width="16" height="16" alt="" />
        MiviPlayer {version}
        <span>为每一次认真聆听。</span>
      </footer>
    </Modal>
  );
}

export function Equalizer({
  prefs,
  update,
  onClose,
}: Pick<Props, "prefs" | "update" | "onClose">) {
  const [preset, setPreset] = useState("flat");
  const presets: Record<string, number[]> = {
    flat: Array(10).fill(0),
    warm: [4, 3, 2, 1, 0, -1, -1, 0, 1, 1],
    vocal: [-2, -2, -1, 1, 3, 4, 3, 1, -1, -2],
    bass: [6, 5, 4, 2, 0, 0, 0, 1, 1, 0],
  };
  return (
    <Modal title="均衡器" onClose={onClose} className="equalizer-modal">
      <div className="eq-heading">
        <h2>均衡器</h2>
        <Toggle
          label="均衡器开关"
          value={prefs.eqEnabled}
          onChange={(v) => update({ eqEnabled: v })}
        />
      </div>
      <div className="eq-preset">
        <span>预设</span>
        <select
          value={preset}
          onChange={(e) => {
            setPreset(e.target.value);
            update({ eq: presets[e.target.value], eqEnabled: true });
          }}
        >
          <option value="flat">平直</option>
          <option value="warm">温暖</option>
          <option value="vocal">人声</option>
          <option value="bass">低音增强</option>
          <option value="custom" disabled>
            自定义
          </option>
        </select>
      </div>
      <div className="eq-sliders">
        <div className="eq-scale">
          <span>+12 dB</span>
          <span>0 dB</span>
          <span>−12 dB</span>
        </div>
        {["32", "64", "125", "250", "500", "1K", "2K", "4K", "8K", "16K"].map(
          (label, i) => (
            <label key={label}>
              <span>
                {prefs.eq[i] > 0 ? "+" : ""}
                {prefs.eq[i]}
              </span>
              <input
                type="range"
                min="-12"
                max="12"
                step="1"
                value={prefs.eq[i]}
                onChange={(e) => {
                  setPreset("custom");
                  update({
                    eq: prefs.eq.map((v, j) => (j === i ? +e.target.value : v)),
                    eqEnabled: true,
                  });
                }}
                aria-label={`${label} Hz 增益`}
              />
              <span>{label}</span>
            </label>
          ),
        )}
      </div>
      <p className="settings-footnote">
        适用于本地音乐与内置演示。在线试听和 Apple Music 保持原始播放路径。
      </p>
    </Modal>
  );
}
