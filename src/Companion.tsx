import { usePlaybackToggle } from './usePlaybackToggle'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, MonitorPlay, Music2, RefreshCw, X } from 'lucide-react'
import type { Track, Preferences } from './types'
import { defaultPrefs, parseLyrics, readSaved, savedPreferences, save } from './library'
import Lyrics from './CompanionLyrics'
import { useSongAssets } from './useSongAssets'
import { handlePlaybackSpace } from './playbackShortcut'
import { useAppleResources } from './useAppleResources'
import { MediaClock } from './mediaClock'
import LyricsOptions from './LyricsOptions'
import LyricVersionPicker from './LyricVersionPicker'
import { readSongCredits } from './songCredits'
import { normalizeLyricPriority } from './lyricSources'
import { useMotionAllowed } from './useReferenceMotion'
import { changeApplicationMode, SurfaceMotionContext, useSurfaceMotion } from './client/useSurfaceMotion'
type Source = { id: string; title: string; artist: string; album: string; status: string; position: number; duration: number; capturedAt?: number; rate?: number; artwork: string; artworkWidth?: number; artworkHeight?: number; artworkStatus?: string; shuffle: boolean; repeat: string; canSeek: boolean }
const appName = (id: string) => /spotify/i.test(id) ? 'Spotify' : /apple.*music|applemusic/i.test(id) ? 'Apple Music' : /qqmusic|qq.*music/i.test(id) ? 'QQ 音乐' : /cloudmusic|netease/i.test(id) ? '网易云音乐' : /msedge|edge/i.test(id) ? 'Microsoft Edge' : /chrome/i.test(id) ? 'Google Chrome' : id
const palette = ['#445368', '#9c7983', '#bb9790', '#504d66']
export default function Companion() {
  const [sources, setSources] = useState<Source[]>([])
  const [selected, setSelected] = useState(() => { const saved = readSaved<string>('lyrics.source', ''); return saved === '__demo__' ? '' : saved })
  const [prefs, setPrefs] = useState<Preferences>(() => { const saved = savedPreferences(); const legacy = saved.lyricPreferenceVersion === 1 ? saved.lyricSource : 'auto'; return { ...defaultPrefs, ...saved, lyricSource: legacy || 'auto', lyricPreferenceVersion: 1, lyricPriority: normalizeLyricPriority(saved.lyricPriority, legacy) } })
  const [picker, setPicker] = useState(false); const [menu, setMenu] = useState(false)

  const [versions, setVersions] = useState(false)
  const [position, setPosition] = useState(0); const [toast, setToast] = useState('')
  const motion = useMotionAllowed(prefs.motion)
  const pickerSurface = useSurfaceMotion<HTMLDivElement>(picker, motion)
  const toastSurface = useSurfaceMotion<HTMLDivElement>(!!toast, motion), lastToast = useRef(''); if (toast) lastToast.current = toast
  const [noticeKind, setNoticeKind] = useState<'default' | 'apple-seek'>('default')
  const [noticeSequence, setNoticeSequence] = useState(0)
  const lyricInput = useRef<HTMLInputElement>(null); const coverInput = useRef<HTMLInputElement>(null)
  const clock = useRef(new MediaClock())
  const pollOrder = useRef({ requested: 0, applied: 0 })
  const selectedRef = useRef(selected); selectedRef.current = selected
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const notify = useCallback((text: string, kind: 'default' | 'apple-seek' = 'default') => { setToast(text); setNoticeKind(kind); setNoticeSequence(value => value + 1); clearTimeout(noticeTimer.current); noticeTimer.current = setTimeout(() => setToast(''), kind === 'apple-seek' ? 3000 : 4000) }, [])
  const source = sources.find(s => s.id === selected)
  const apple = useAppleResources()
  const assets = useSongAssets(source, !!source, apple.epoch, prefs.lyricSource || 'auto', prefs.lyricPriority, prefs.wordLyrics !== false)
  const { songKey, status } = assets
  const nativeAppleCover = !!source?.artwork && /apple.*music|applemusic/i.test(source.id)
  const resourceCover = assets.image && (assets.coverCredit === 'Apple Music' || assets.coverCredit === '本地导入封面' || (!nativeAppleCover && (!source?.artwork || ((source.artworkWidth || 0) < 800 && (assets.imageWidth || 0) > (source.artworkWidth || 0)))))
  useEffect(() => setVersions(false), [assets.songKey])
  const officialStatus = ({ 'not-connected': '连接账户后优先读取 Apple 官方资源', 'subscription-required': 'Apple 未返回有效订阅权限', 'permission-denied': 'Apple 拒绝了当前资源请求，可重新登录后重试', 'no-lyrics': 'Apple 尚未返回这首歌的歌词', 'no-timed-lyrics': 'Apple 尚未返回这首歌的歌词', 'not-found': 'Apple 目录未匹配到当前录音版本', 'request-timeout': 'Apple 资源请求超时，可重新获取', 'request-failed': 'Apple 资源请求未成功，可重新获取' } as Record<string, string>)[assets.appleStatus || '']
  const track: Track = { id: songKey || 'system-empty', title: source?.title || '让音乐继续播放', artist: source?.artist || '选择 Apple Music、Spotify 或 Edge', album: source?.album || appName(source?.id || '系统播放源'), source: 'local', duration: source?.duration || 0, src: '', artwork: (resourceCover ? assets.image : source?.artwork) || assets.image || './artwork/placeholder.svg', video: assets.remoteVideo || assets.video, colors: palette, lyrics: assets.lyrics, lyricText: assets.lyricText, genre: assets.lyricGenre, songCredits: assets.songCredits?.length ? assets.songCredits : readSongCredits(undefined, assets.composerName), lyricsProvider: assets.lyricsCredit?.startsWith('Apple Music') ? 'apple' : 'local' }
  const poll = useRef<() => Promise<void>>(async () => {})
  poll.current = async () => {
    if (!window.desktop?.mediaSession) return
    const order = ++pollOrder.current.requested, started = performance.now()
    const result = await window.desktop.mediaSession('snapshot')
    if (!Array.isArray(result.sessions) || order < pollOrder.current.applied) return
    pollOrder.current.applied = order
    const items = (result.sessions as Source[]).filter(s => !/sequoia[\s._-]*lyrics(?:\.exe)?$|miviplayer(?:\.exe)?$|^studio\.mivi\.player$|^electron(?:\.exe)?$/i.test(s.id)); setSources(items)
    const preference = selectedRef.current
    let current = items.find(s => s.id === preference)
    if (!current && !preference) {
      current = items.find(s => s.id === result.current) || items.find(s => s.status === 'Playing') || items[0]
      if (current) { setSelected(current.id); selectedRef.current = current.id }
    }
    clock.current.accept(current, performance.now(), Date.now(), started)
    setPosition(clock.current.read(performance.now()))
  }
  useEffect(() => {
    let live = true; let timer: ReturnType<typeof setTimeout>
    const run = async () => { try { await poll.current() } catch {} finally { if (live) timer = setTimeout(run, 600) } }
    void run(); return () => { live = false; clearTimeout(timer) }
  }, [])
  useEffect(() => { const timer = setInterval(() => setPosition(clock.current.read(performance.now())), 50); return () => clearInterval(timer) }, [])
  useEffect(() => { save('lyrics.source', selected) }, [selected])
  useEffect(() => { save('preferences', prefs) }, [prefs])
  const control = async (operation: string, value?: unknown) => {
    if (!source || !window.desktop?.mediaSession) { setPicker(true); return false }
    try {
      const result = await window.desktop.mediaSession('control', { source: source.id, operation, value })
      if (!result.ok) notify('当前系统播放源不支持此操作，或会话已经结束。')
      await poll.current()
      return !!result.ok
    } catch { notify('系统播放源暂时没有响应。'); return false }
  }
  const toggle = usePlaybackToggle(`${source?.id}:${songKey}`, source?.status === 'Playing', next => control(next ? 'play' : 'pause'))
  const player = { ...toggle, loading: false, position, readPosition: () => clock.current.read(performance.now()), duration: source?.duration || 0,
    seek: async (time: number, lyric?: { text: string; occurrence: number }) => {
      if (!source || !window.desktop?.mediaSession) { setPicker(true); return false }
      if (/apple.*music/i.test(source.id)) { notify('AppleMusic不支持进度跳转', 'apple-seek'); return false }
      const value = Math.max(0, Math.min(source.duration || Infinity, time))
      const token = clock.current.beginSeek(value, performance.now(), !/apple.*music/i.test(source.id))
      setPosition(clock.current.read(performance.now()))
      try {
        const result = await window.desktop.mediaSession('control', { source: source.id, title: source.title, operation: 'seek', value, lyric: lyric?.text, occurrence: lyric?.occurrence })
        const current = clock.current.finishSeek(token, !!result.ok, result.confirmed === true ? result.position : undefined, performance.now())
        if (current && !result.ok) notify(/apple.*music/i.test(source.id) ? '当前 Apple Music 客户端未完成后台跳转。' : '播放源没有完成跳转，请稍后重试。')
        if (current) { setPosition(clock.current.read(performance.now())); void poll.current().catch(() => {}) }
        return current && !!result.ok
      } catch {
        clock.current.finishSeek(token, false, undefined, performance.now())
        notify('播放源暂时没有响应，请重试。'); return false
      }
    } }
  const importLyrics = async (file?: File) => {
    if (!file || !songKey) { if (file) notify('请先选择正在播放的系统歌曲，再导入对应歌词。'); return }
    try { const raw = await file.text(); const parsed = parseLyrics(raw, source?.duration || 3600); if (!parsed.length) throw new Error('文件没有有效的歌词时间轴。'); await assets.attachLyrics(parsed, raw); notify(`已导入 ${parsed.length} 行歌词`) } catch (e) { notify((e as Error).message) }
    if (lyricInput.current) lyricInput.current.value = ''
  }
  const importCover = async (file?: File) => {
    if (!file || !songKey) return
    try { await assets.attachCover(file); notify('封面已保存') } catch { notify('封面保存失败') }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return
      if (e.key === 'Escape') { setMenu(false); setPicker(false); setVersions(false) }
      if ((e.ctrlKey || e.metaKey) && e.key === 'o') { e.preventDefault(); setPicker(v => !v) }
      if ((e.ctrlKey || e.metaKey) && e.key === 'l') { e.preventDefault(); lyricInput.current?.click() }
    }
    const onSpace = (e: KeyboardEvent) => { if (source) handlePlaybackSpace(e, () => player.setPlaying(v => !v)) }
    window.addEventListener('keydown', key)
    window.addEventListener('keydown', onSpace, true)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keydown', onSpace, true)
    }
  }, [source, selected])
  return <SurfaceMotionContext.Provider value={motion}><div className="companion" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file && /\.(lrc|ttml|xml)$/i.test(file.name)) void importLyrics(file); else void importCover(file) }}>
    <input ref={lyricInput} type="file" accept=".lrc,.ttml,.xml" hidden onChange={e => void importLyrics(e.target.files?.[0])} />
    <input ref={coverInput} type="file" accept="image/*,video/mp4,video/webm" hidden onChange={e => void importCover(e.target.files?.[0])} />
    <Lyrics track={track} prefs={prefs} player={player} favorite={false} shuffle={source?.shuffle || false} repeat={source?.repeat === 'Track' ? 2 : source?.repeat === 'List' ? 1 : 0}
      onClose={() => { if (window.desktop) void window.desktop.control('close') }} onNext={() => void control('next')} onPrevious={() => void control('previous')}
      onFavorite={() => {}} onShuffle={() => void control('shuffle', !source?.shuffle)} onRepeat={() => void control('repeat', source?.repeat === 'List' ? 2 : source?.repeat === 'Track' ? 0 : 1)} onVolume={volume => setPrefs(p => ({ ...p, volume }))}
      onMenu={() => setMenu(v => !v)} onImport={() => lyricInput.current?.click()} onQueue={() => {}} onRomanizeLyrics={() => setPrefs(p => ({ ...p, romanizeLyrics: !p.romanizeLyrics }))} assetStatus={status} onRetryAssets={assets.retry}
      systemMode standalone onBackToClient={() => { changeApplicationMode('/', motion) }} seekOptimistic={!/apple.*music/i.test(source?.id || '')} controlsPinned={menu || picker || versions} credit={assets.lyricsCredit || status} onChooseSource={() => setPicker(v => !v)} sourceLabel={source ? appName(source.id) : '选择播放源'} onConnectApple={() => void apple.connect()} appleConnected={!!apple.state.authorized} appleConnecting={apple.connecting} />
    {pickerSurface.mounted && <div ref={pickerSurface.ref} className="source-picker motion-surface glass-surface" data-open={picker} aria-hidden={!picker} inert={!picker}><header><strong>系统播放源</strong><button onClick={() => setPicker(false)} aria-label="关闭播放源选择"><X size={17} /></button></header><p>在源应用中播放一首歌后，它会出现在这里。</p>{sources.map(s => <button key={s.id} className={s.id === selected ? 'chosen' : ''} onClick={() => { setSelected(s.id); setPicker(false) }}><MonitorPlay size={20} /><span><strong>{appName(s.id)}</strong><small>{s.title || '等待歌曲'}{s.artist ? ` · ${s.artist}` : ''}</small></span>{s.id === selected && <Check size={16} />}</button>)}{!sources.length && <div className="source-empty">尚无系统媒体会话。请先打开 Apple Music、Spotify 或 Edge 播放音乐。</div>}<button className="source-refresh" onClick={() => void poll.current()}><RefreshCw size={14} />刷新播放源</button></div>}
    {<LyricsOptions open={menu} prefs={prefs} setPrefs={setPrefs} track={track} wordLyricsStatus={assets.wordLyricsStatus} close={() => setMenu(false)} connected={!!apple.state.authorized} connecting={apple.connecting} accountMessage={apple.message} resourceStatus={officialStatus} nativeCover={nativeAppleCover}
      connect={() => void apple.connect()} logout={() => void apple.logout()} retry={() => { assets.retry(); setMenu(false) }}
      chooseVersion={assets.songKey ? () => { setVersions(true); setMenu(false); void assets.searchVersions() } : undefined}
      importLyrics={() => { lyricInput.current?.click(); setMenu(false) }} importCover={() => { coverInput.current?.click(); setMenu(false) }}
      credit={assets.lyricsCredit || status} coverCredit={nativeAppleCover ? '封面来自 Apple Music 软件' : resourceCover ? `封面来自 ${assets.coverCredit || '本地缓存'}` : source?.artwork ? `封面来自 ${appName(source.id)}` : '封面随当前歌曲更新'} />}
    <LyricVersionPicker open={versions} {...assets.versions} retry={() => void assets.searchVersions()} onClose={() => setVersions(false)} onSelect={candidate => {
      setVersions(false)
      void assets.selectCandidate(candidate).catch(() => notify('歌曲版本无法保存，请重试。'))
    }} />
    {toastSurface.mounted && <div ref={toastSurface.ref} data-open={!!toast} aria-hidden={!toast} inert={!toast} className={`toast motion-surface ${noticeKind === 'apple-seek' ? 'seek-notice' : ''}`} role="status">{noticeKind === 'apple-seek' && <Music2 size={17} />}<span>{toast || lastToast.current}</span><button aria-label="关闭提示" onClick={() => setToast('')}><X size={14} /></button></div>}
  </div></SurfaceMotionContext.Provider>
}
