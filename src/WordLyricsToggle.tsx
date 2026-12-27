export default function WordLyricsToggle({ enabled = true, change, detail }: { enabled?: boolean; change: (enabled: boolean) => void; detail?: string }) {
  return <label className="setting-row word-lyrics-option">
    <span>逐字歌词<small role={detail && enabled ? 'status' : undefined}>{enabled && detail ? detail : '有逐字时间轴时生效'}</small></span>
    <input type="checkbox" aria-label="逐字歌词" checked={enabled} onChange={event => change(event.target.checked)}/>
  </label>
}
