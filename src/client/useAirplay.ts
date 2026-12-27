import { useCallback, useEffect, useRef, useState } from 'react'

export type AirplayDevice = { id: string; name: string; model: string }
export type AirplayState = { phase: 'local' | 'connecting' | 'connected' | 'error'; device: AirplayDevice | null; devices: AirplayDevice[]; error: string; scanning: boolean; volume: number; latencyMs: number; receivedAudio: boolean; diagnostics?: {receiverRenderMs:number|null;queuedAudioMs:number;flushes:number;lastFlushStatus:number|string|null;audioHeld:boolean} }
const initial: AirplayState = { phase: 'local', device: null, devices: [], error: '', scanning: false, volume: 35, latencyMs: 200, receivedAudio: false }

export function useAirplay(metadata: {title: string; artist: string; album: string}, say: (message: string) => void) {
  const [state,setState] = useState<AirplayState>(initial)
  const mounted = useRef(true), latestSay = useRef(say); latestSay.current = say
  const request = useCallback(async(action: string,payload?: unknown) => {
    if(!window.desktop?.airplay) { latestSay.current('请在 MiviPlayer 桌面版中使用 AirPlay。'); return }
    try {
      const reply = await window.desktop.airplay(action,payload)
      if(!mounted.current)return
      if(reply.data)setState(reply.data)
      if(!reply.ok)latestSay.current(reply.error?.message || 'AirPlay 暂时不可用。')
    } catch { if(mounted.current)latestSay.current('AirPlay 暂时不可用，请重试。') }
  },[])
  useEffect(()=>{
    mounted.current = true
    void window.desktop?.airplay?.('status').then(reply=>{if(mounted.current&&reply.data)setState(reply.data)}).catch(()=>{})
    const unsubscribe=window.desktop?.onAirplayState?.(value=>{if(mounted.current)setState(value)})
    return()=>{mounted.current=false;unsubscribe?.()}
  },[])
  useEffect(()=>{
    if(state.phase === 'connected')void request('metadata',metadata)
  },[state.phase,metadata.title,metadata.artist,metadata.album,request])
  return {state,available:!!window.desktop?.airplay,request}
}
export type AirplayControl = ReturnType<typeof useAirplay>
