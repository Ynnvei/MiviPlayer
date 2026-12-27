import { useEffect, useRef, useState } from 'react'
import './software-update.css'

type Phase = 'unavailable' | 'idle' | 'checking' | 'current' | 'available' | 'choosing' | 'downloading' | 'downloaded' | 'check-error' | 'download-error'

export type UpdateState = {
  phase: Phase
  currentVersion: string
  version?: string
  size?: number
  progress?: number
}

export type UpdateAction = 'status' | 'check' | 'download' | 'cancel' | 'reveal'

export function useSoftwareUpdate(version: string, ready: boolean, notify: (message: string) => void) {
  const [state, setState] = useState<UpdateState>({ phase: 'idle', currentVersion: version })
  const notified = useRef('')
  useEffect(() => {
    const desktop = window.desktop
    if (!desktop?.appUpdate) return
    let active = true
    let receivedEvent = false
    const unsubscribe = desktop.onUpdateState?.(value => {
      if (!active) return
      receivedEvent = true
      setState(value)
    })
    void desktop.appUpdate('status').then(value => {
      if (active && !receivedEvent && value) setState(value)
    }).catch(() => {})
    return () => { active = false; unsubscribe?.() }
  }, [])
  useEffect(() => {
    if (!ready || state.phase !== 'available' || !state.version || notified.current === state.version) return
    notified.current = state.version
    notify('发现 MiviPlayer ' + state.version + '，可在「账户与设置」下载。')
  }, [ready, state.phase, state.version, notify])
  return state
}

export default function SoftwareUpdate({ state }: { state: UpdateState }) {
  if (!window.desktop?.appUpdate || state.phase === 'unavailable') return null

  const info = 'MiviPlayer ' + state.version + (state.size ? ' · ' + new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(state.size / 1_000_000) + ' MB' : '')
  const details: Record<Phase, string> = {
    unavailable: '',
    idle: '当前版本 ' + state.currentVersion,
    checking: '正在检查更新…',
    current: '当前已是最新版（' + state.currentVersion + '）',
    available: '发现新版 ' + info,
    choosing: '选择更新包的保存位置…',
    downloading: '正在下载 ' + info,
    downloaded: '下载完成。请解压新版并运行 MiviPlayer.exe。',
    'check-error': '暂时无法检查更新，请稍后重试。',
    'download-error': '下载未完成，请重试。',
  }
  const buttons: Partial<Record<Phase, { label: string; action: UpdateAction }>> = {
    available: { label: '下载更新', action: 'download' },
    downloading: { label: '取消下载', action: 'cancel' },
    downloaded: { label: '打开下载位置', action: 'reveal' },
    'download-error': { label: '重新下载', action: 'download' },
  }
  const button = buttons[state.phase] || { label: '检查更新', action: 'check' as const }
  const run = (action: UpdateAction) => { void window.desktop?.appUpdate?.(action).catch(() => {}) }
  return <section className="setting-row software-update" aria-label="软件更新">
    <div>
      <strong>软件更新</strong>
      <small role="status">{details[state.phase]}</small>
      {state.phase === 'downloading' && <progress aria-label="更新下载进度" max={100} value={state.progress} />}
    </div>
    <div className="software-update-actions">
      <button type="button" className="client-secondary" disabled={state.phase === 'checking' || state.phase === 'choosing'} onClick={() => run(button.action)}>
        {button.label}
      </button>
      {['available', 'downloaded', 'download-error'].includes(state.phase) &&
        <button type="button" className="software-update-check" onClick={() => run('check')}>检查更新</button>}
    </div>
  </section>
}
