import { FileText, Image, LogOut, Music2 } from 'lucide-react'
import type { Dispatch, SetStateAction } from 'react'
import type { Preferences, Track } from './types'
import LyricPriority from './LyricPriority'
import { normalizeLyricPriority } from './lyricSources'
import ClientLyricsMenu from './client/ClientLyricsMenu'

type Props = {
  open: boolean;
  prefs: Preferences; setPrefs: Dispatch<SetStateAction<Preferences>>; close: () => void;
  connected: boolean; connecting: boolean; accountMessage: string; resourceStatus?: string;
  connect: () => void; logout: () => void; retry?: () => void; chooseVersion?: () => void;
  importLyrics: () => void; importCover: () => void; credit: string; coverCredit: string; nativeCover?: boolean;
  track: Track; wordLyricsStatus?: string;
}
export default function LyricsOptions(p: Props) {
  return <ClientLyricsMenu external open={p.open} prefs={p.prefs} setPrefs={p.setPrefs} track={p.track}
    close={p.close} retry={() => p.retry?.()} chooseVersion={p.chooseVersion} credit={p.credit} status={p.resourceStatus} wordLyricsStatus={p.wordLyricsStatus}
    header={<button type="button" className="external-menu-account" onClick={p.connect} disabled={p.connecting}>
      <Music2 size={16} />{p.connecting ? '正在连接…' : p.connected ? 'Apple Music 账户' : '连接 Apple Music 歌词'}
    </button>}
    sourceControl={<LyricPriority order={normalizeLyricPriority(p.prefs.lyricPriority, p.prefs.lyricSource)}
      onChange={lyricPriority => p.setPrefs(value => ({ ...value, lyricPriority }))} />}
    actions={<>
      <button onClick={p.importLyrics}><FileText size={15} />导入歌词…</button>
      <button onClick={p.importCover} disabled={p.nativeCover}><Image size={15} />{p.nativeCover ? '封面跟随 Apple Music' : '导入封面…'}</button>
      {p.connected && <button onClick={p.logout}><LogOut size={15} />退出 Apple Music 账户</button>}
      {p.coverCredit && <p className="client-current-source">{p.coverCredit}</p>}
    </>} />
}
