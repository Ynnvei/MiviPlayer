import { useEffect, useState } from 'react'
import { Globe2, LoaderCircle } from 'lucide-react'
type Routes = { routes: { name: string; route: string }[]; engine: string }
export default function NetworkSettings() {
  const [result, setResult] = useState<Routes | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const read = async (refresh = false) => {
    if (!window.desktop?.appleSession) return
    setBusy(true); setError('')
    try { setResult(await window.desktop.appleSession('network', { refresh }) as Routes) }
    catch { setError('暂时无法读取系统代理状态，请稍后重试。') }
    finally { setBusy(false) }
  }
  useEffect(() => { void read() }, [])
  return <><div className="settings-heading"><Globe2 size={22} /><div><h2>音乐与歌词，各自顺畅。</h2><p>沿用系统网络设置，账户地区由 Apple 返回。</p></div></div>
    <div className="setting-group"><div className="setting-row"><div><strong>代理模式</strong><p>系统代理 · 播放引擎使用相同的系统网络设置。</p></div><button className="secondary-button" disabled={busy || !window.desktop?.appleSession} onClick={() => void read(true)}>{busy ? <LoaderCircle size={14} className="spin" /> : null}刷新系统代理</button></div></div>
    {result && <div className="network-routes">{result.routes.map(row => <div key={row.name}><span>{row.name}</span><code>{row.route}</code></div>)}</div>}
    {error && <p className="settings-footnote" role="status">{error}</p>}
    <div className="info-card"><Globe2 size={20} /><div><strong>播放正常，歌词未返回</strong><p>歌词接口和音频可能经过不同的网络路线。调整系统网络后，可以刷新代理，再回到歌词页重新获取。</p></div></div>
    <p className="settings-footnote">DIRECT 表示浏览器层未配置显式代理，系统 TUN 仍可能生效；PROXY / SOCKS 表示系统代理路线。浏览器扩展中的代理不会自动作用于客户端；可使用网络工具的系统代理或 TUN 模式。此页面不会更改 Windows 网络设置或 Apple 账户地区。</p>
    {!window.desktop?.appleSession && <p className="settings-footnote">代理路线检查需要 Windows 桌面版。</p>}
  </>
}
