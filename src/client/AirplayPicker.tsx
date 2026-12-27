import { useEffect, useRef, useState } from 'react'
import { Airplay, Check, Laptop, LoaderCircle, RefreshCw, Speaker, X } from 'lucide-react'
import CapsuleSlider from '../CapsuleSlider'
import { useSurfaceMotion } from './useSurfaceMotion'
import GlassDetails from './GlassDetails'
import type { AirplayControl } from './useAirplay'
import './airplay.css'

export default function AirplayPicker({control,active=true,onOpenChange}: {control:AirplayControl;active?:boolean;onOpenChange?:(open:boolean)=>void}) {
  const {state,request}=control
  const [open,setOpen]=useState(false),[password,setPassword]=useState('')
  const holder=useRef<HTMLDivElement>(null), trigger=useRef<HTMLButtonElement>(null)
  const surface=useSurfaceMotion<HTMLDivElement>(open)
  useEffect(()=>{onOpenChange?.(open)},[open,onOpenChange])
  useEffect(()=>{if(!active)setOpen(false)},[active])
  useEffect(()=>{
    if(!open)return
    const close=(event:PointerEvent)=>{if(!holder.current?.contains(event.target as Node))setOpen(false)}
    document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close)
  },[open])
  const remote=state.phase==='connected'||state.phase==='connecting'
  return <div className="airplay-control" ref={holder} onKeyDown={event=>{if(event.key==='Escape'&&open){event.preventDefault();event.stopPropagation();setOpen(false);trigger.current?.focus()}}}>
    <button ref={trigger} className={`airplay-trigger ${remote?'selected':''}`} aria-label="AirPlay 输出设备" aria-haspopup="dialog" aria-expanded={open} title={remote?`AirPlay · ${state.device?.name}`:'AirPlay'} onClick={()=>{setOpen(value=>!value);if(!open)void request('scan')}}><Airplay size={18}/>{remote&&<i/>}</button>
    {surface.mounted&&<div ref={surface.ref} className="airplay-picker motion-surface" role="dialog" aria-label="AirPlay 输出" aria-hidden={!open} inert={!open}>
      <header><div><strong>AirPlay</strong><span>选择音频输出</span></div><button className="airplay-icon" aria-label="关闭 AirPlay" onClick={()=>setOpen(false)}><X size={17}/></button></header>
      <button className="airplay-device" onClick={()=>void request('disconnect')}><Laptop size={23}/><span><strong>这台电脑</strong><small>本机播放</small></span>{!remote&&<Check size={17}/>}</button>
      <div className="airplay-section"><span>扬声器与电视</span><button className="airplay-icon" aria-label="刷新 AirPlay 设备" disabled={state.scanning} onClick={()=>void request('scan')}><RefreshCw size={14} className={state.scanning?'spin':''}/></button></div>
      <div className="airplay-devices">{state.devices.map(device=><button key={device.id} className="airplay-device" aria-label={`投放到 ${device.name}`} aria-pressed={remote&&state.device?.id===device.id} disabled={state.phase==='connecting'} onClick={()=>void request('connect',{id:device.id,...(password?{password}:{})})}>
        <Speaker size={23}/><span><strong>{device.name}</strong><small>{state.device?.id===device.id&&remote?state.phase==='connecting'?'正在连接…':state.receivedAudio?'正在转送播放器音频':'已连接，等待播放':device.model.startsWith('AudioAccessory')?'HomePod':'AirPlay 2'}</small></span>{state.device?.id===device.id&&(state.phase==='connecting'?<LoaderCircle size={17} className="spin"/>:state.phase==='connected'?<Check size={17}/>:null)}
      </button>)}{!state.devices.length&&<p className="airplay-empty">{state.scanning?'正在查找附近的设备…':'没有找到设备。请确认 HomePod 与电脑在同一局域网。'}</p>}</div>
      {state.phase==='connected'&&<div className="airplay-volume"><span>HomePod 音量</span><CapsuleSlider aria-label="AirPlay 音量" min="0" max="100" step="1" value={state.volume} onChange={event=>void request('volume',+event.target.value)}/></div>}
      <div className="airplay-latency"><span>HomePod 缓冲目标</span><div role="group" aria-label="HomePod 缓冲目标">{([{ms:120,label:'低延迟'},{ms:200,label:'均衡'},{ms:500,label:'稳定'}]).map(({ms,label})=><button key={ms} aria-pressed={state.latencyMs===ms} disabled={state.phase==='connecting'} onClick={()=>void request('latency',ms)}><strong>{label}</strong><small>{ms} ms</small></button>)}</div><small>更低延迟需要更稳定的网络。投放中切换会短暂重连。</small></div>
      {!!state.error&&<p className="airplay-error" role="alert">{state.error}</p>}
      <GlassDetails className="airplay-access" label="连接需要密码" summary="连接需要密码？" inline><label>设备密码<input type="password" aria-label="AirPlay 设备密码" autoComplete="off" value={password} maxLength={128} onChange={event=>setPassword(event.target.value)}/></label></GlassDetails>
      {state.phase==='connected'&&<GlassDetails className="airplay-access" label="AirPlay 连接诊断" summary={<span onClick={()=>void request('status')}>连接诊断</span>} inline><dl className="airplay-diagnostics"><dt>缓冲目标</dt><dd>{state.latencyMs} ms</dd><dt>本机待发送</dt><dd>{state.diagnostics?state.diagnostics.queuedAudioMs.toFixed(1)+' ms':'未知'}</dd><dt>设备自报渲染</dt><dd>{state.diagnostics?.receiverRenderMs!=null?state.diagnostics.receiverRenderMs+' ms':'未知'}</dd><dt>已清理旧音频</dt><dd>{state.diagnostics?.flushes??0} 次</dd><dt>清理命令应答</dt><dd>{typeof state.diagnostics?.lastFlushStatus==='number'?state.diagnostics.lastFlushStatus:'尚未确认'}</dd><dt>实际出声延迟</dt><dd>未测量</dd></dl><button className="airplay-refresh-diagnostics" onClick={()=>void request('status')}>刷新诊断</button></GlassDetails>}
      <p className="airplay-note">HomePod 会有少量缓冲延迟。本机输出同时保留。</p>
    </div>}
  </div>
}
