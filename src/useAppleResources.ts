import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppleResourceState } from './types'

export function useAppleResources() {
  const [state, setState] = useState<AppleResourceState>({ authorized: false })
  const [connecting, setConnecting] = useState(false)
  const [message, setMessage] = useState('连接 Apple Music，获取官方歌词与动态封面')
  const active = useRef(true), waiting = useRef(false)
  const refresh = useCallback(async () => {
    if (!window.desktop?.appleResources) return
    try {
      const next = await window.desktop.appleResources('status')
      if (!active.current) return
      setState(next)
      if (next.authorized) { waiting.current = false; setConnecting(false); setMessage(`Apple Music 已连接${next.storefrontId ? ` · ${next.storefrontId.toUpperCase()}` : ''}`) }
      else if (next.loadingError) { waiting.current = false; setConnecting(false); setMessage(next.loadingError) }
      else if (!next.open && waiting.current) { waiting.current = false; setConnecting(false); setMessage('登录窗口已关闭，可重新连接 Apple Music') }
      else if (waiting.current) setMessage('请在 Apple 官方窗口完成登录与验证…')
      else setMessage('连接 Apple Music，获取官方歌词与动态封面')
    } catch { if (active.current) setMessage('Apple Music 连接暂时未响应') }
  }, [])
  useEffect(() => {
    active.current = true
    if (!window.desktop?.appleResources) return
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => { await refresh(); if (active.current) timer = setTimeout(poll, waiting.current ? 1000 : 6000) }
    void window.desktop.appleResources('restore').then(() => { if (active.current) void poll() }).catch(() => {})
    return () => { active.current = false; clearTimeout(timer) }
  }, [refresh])
  const connect = async () => {
    if (!window.desktop?.appleResources) { setMessage('请使用 Windows 桌面版连接 Apple Music'); return }
    waiting.current = true; setConnecting(true); setMessage('正在打开 Apple 官方登录窗口…')
    try { await window.desktop.appleResources('connect'); await refresh() }
    catch { waiting.current = false; setConnecting(false); setMessage('无法打开 Apple Music 登录窗口，请重试') }
  }
  const logout = async () => {
    await window.desktop?.appleResources?.('logout')
    setState({ authorized: false }); setConnecting(false); waiting.current = false; setMessage('已退出 Apple Music 资源账户')
  }
  return { state, connecting, message, connect, logout, epoch: state.authorized ? `connected:${state.generation || 0}:${state.storefrontId || ''}` : 'disconnected' }
}
