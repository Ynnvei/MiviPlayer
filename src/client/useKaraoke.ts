import { useCallback, useEffect, useRef, useState } from 'react'
import { readSaved, save } from '../library'
export type KaraokeState = { phase: 'idle' | 'loading' | 'buffering' | 'active' | 'paused' | 'error'; token: string; epoch: number; error: string; position: number; processingMs: number; enabled?:boolean; modeRevision?:number }
export type KaraokeAudio = { token: string; epoch: number; sampleRate: number; overlap: number; position: number; left: Float32Array; right: Float32Array; originalLeft: Float32Array; originalRight: Float32Array }
const idle: KaraokeState = { phase: 'idle', token: '', epoch: 0, error: '', position: 0, processingMs: 0,enabled:false,modeRevision:0 }
// A conservative product setting, not a claimed Apple parameter.
const MINIMUM_VOCAL = .08
const vocalMix=(level:number)=>MINIMUM_VOCAL+(1-MINIMUM_VOCAL)*level
export function useKaraoke(_notify: (message: string) => void, rawClock: { getSnapshot: () => number }, maximumFrameRate = 60) {
  const [state, setState] = useState<KaraokeState>(idle)
  const [vocalLevel, setVocal] = useState(() => { const v = readSaved<number>('client.karaokeVocal', .15); return Number.isFinite(v) ? Math.max(0,Math.min(1,v)) : .15 })
  const desired = useRef(vocalLevel), latest = useRef(state), context = useRef<AudioContext | null>(null), output = useRef<AudioWorkletNode | null>(null)
  const intent = useRef(0), localPending = useRef(false), stopping = useRef(false), firstPacket = useRef(true)
  const frameRate=useRef(maximumFrameRate);frameRate.current=maximumFrameRate
  const prepareAllowed=useRef(true),generation=useRef(0),seekEpoch=useRef(-1)
  const queued=useRef<KaraokeAudio[]>([]),deliver=useRef<(packet:KaraokeAudio)=>void>(()=>{})
  const pendingSeek=useRef<number|null>(null), pendingTrack=useRef<number|null>(null)
  const value = useRef(0), listeners = useRef(new Set<() => void>()), anchor = useRef({ position:0, at:0, running:false })
  const clock = useRef({ getSnapshot: () => value.current, subscribe: (listener: () => void) => { listeners.current.add(listener); return () => { listeners.current.delete(listener) } } }).current
  const setPosition = useCallback((position: number) => { if (value.current !== position) { value.current = position; listeners.current.forEach(fn => fn()) } }, [])
  const failLocal=useCallback((message:string)=>{const next={...idle,phase:'error' as const,error:message};latest.current=next;setState(next)},[])
  const ramp = useCallback((name: string, target: number, seconds: number) => {
    const ctx=context.current, param=output.current?.parameters.get(name); if(!ctx || !param)return
    param.cancelAndHoldAtTime(ctx.currentTime); param.linearRampToValueAtTime(target,ctx.currentTime+seconds)
  }, [])
  const setVocalLevel = useCallback((level: number) => {
    if(!Number.isFinite(level))return
    const bounded=Math.max(0,Math.min(1,level));desired.current=bounded;setVocal(bounded);save('client.karaokeVocal',bounded)
    if(latest.current.enabled!==false)ramp('voice',vocalMix(bounded),.045)
  }, [ramp])
  const flush = useCallback(() => { queued.current=[];generation.current++;output.current?.port.postMessage({reset:true,generation:generation.current}); firstPacket.current=true; anchor.current.running=false }, [])
  const closeContext = useCallback((fade=true) => {
    const ctx=context.current,node=output.current;context.current=null;output.current=null;queued.current=[];anchor.current.running=false;firstPacket.current=true
    if(!ctx)return
    const finish=()=>{node?.port.close();node?.disconnect();void ctx.close().catch(()=>{})}
    if(fade && node && ctx.state==='running') { const master=node.parameters.get('master')!;master.cancelAndHoldAtTime(ctx.currentTime);master.linearRampToValueAtTime(0,ctx.currentTime+.07);setTimeout(finish,85) } else finish()
  }, [])
  const outputError = useCallback(() => { const token=latest.current.token;closeContext();if(token)void window.desktop?.karaoke?.('output-error',{token}) }, [closeContext])
  useEffect(() => {
    let live=true
    const accept=(incoming:KaraokeState)=>{
      if(!live)return
      const previous=latest.current
      const next=incoming.token===previous.token&&(incoming.modeRevision??0)<(previous.modeRevision??0)?{...incoming,enabled:previous.enabled,modeRevision:previous.modeRevision}:incoming
      latest.current=next
      if(next.token!==previous.token||next.epoch!==previous.epoch){flush();setPosition(pendingSeek.current ?? (pendingTrack.current !== null ? 0 : next.phase === 'loading' ? rawClock.getSnapshot() : next.position))}
      if(!next.token){pendingTrack.current=null;pendingSeek.current=null;localPending.current=false;closeContext()}
      if(next.phase!==previous.phase||next.token!==previous.token||next.epoch!==previous.epoch||next.error!==previous.error||next.enabled!==previous.enabled||next.modeRevision!==previous.modeRevision)setState(next)
    }
    const receive=(packet:KaraokeAudio)=>{
      const current=latest.current,ctx=context.current,node=output.current
      if(!live||!ctx||packet.token!==current.token||packet.epoch!==current.epoch)return
      if (packet.epoch === pendingTrack.current) return
      if(pendingSeek.current!==null&&(packet.epoch===seekEpoch.current||Math.abs(packet.position-pendingSeek.current)>1))return
      if(!node){if(queued.current.length>=4){outputError();return}queued.current.push(packet);return}
      if(ctx.state!=='running'||packet.sampleRate!==44100||packet.left.length!==8192||packet.right.length!==8192||packet.originalLeft?.length!==8192||packet.originalRight?.length!==8192||packet.overlap!==2048){outputError();return}
      pendingTrack.current = null
      node.port.postMessage({...packet,generation:generation.current})
      if(pendingSeek.current!==null&&Math.abs(packet.position-pendingSeek.current)<1)pendingSeek.current=null
      if(firstPacket.current){firstPacket.current=false;const voice=node.parameters.get('voice')!;voice.setValueAtTime(1,ctx.currentTime);voice.linearRampToValueAtTime(current.enabled===false?1:vocalMix(desired.current),ctx.currentTime+.24)}
    }
    deliver.current=receive
    const offState=window.desktop?.onKaraokeState?.(accept),offAudio=window.desktop?.onKaraokeAudio?.(receive)
    const pagehide=()=>{intent.current++;const token=latest.current.token;closeContext(false);if(token)void window.desktop?.karaoke?.('stop',{token})}
    window.addEventListener('pagehide',pagehide)
    return()=>{live=false;offState?.();offAudio?.();window.removeEventListener('pagehide',pagehide);pagehide()}
  },[flush,setPosition,closeContext,outputError,rawClock])
  useEffect(() => {
    if (state.phase !== 'active') return
    let frame = 0, nextFrame = 0
    const tick = (now: number) => {
      const ctx = context.current, a = anchor.current
      if (ctx && a.running && !document.hidden && listeners.current.size && now + .25 >= nextFrame) {
        nextFrame = Math.max(nextFrame + 1000 / frameRate.current, now)
        setPosition(a.position + Math.max(0, ctx.currentTime - a.at))
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [state.phase, setPosition])
  const release=useCallback(async()=>{
    const bridge=window.desktop?.karaoke;if(!bridge)return
    if(stopping.current)return
    if(latest.current.token||localPending.current){
      intent.current++;localPending.current=false;stopping.current=true
      const token=latest.current.token,ctx=context.current
      prepareAllowed.current=false
      latest.current={...latest.current,enabled:false};setState(latest.current)
      try{
        if(ctx&&output.current&&!firstPacket.current){ramp('voice',1,.06);ramp('master',0,.06);await new Promise(resolve=>setTimeout(resolve,75))}
        closeContext(false);await bridge('stop',token?{token}:undefined)
      }finally{stopping.current=false}return
    }
  },[closeContext,ramp])
  const toggle=useCallback(async()=>{
    const bridge=window.desktop?.karaoke;if(!bridge){failLocal('请在 MiviPlayer 桌面版中使用 K 歌。');return}
    if(stopping.current)return
    const current=latest.current
    if(current.token||localPending.current){await release();return}
    const revision=++intent.current;localPending.current=true
    try{
      const ctx=new AudioContext({sampleRate:44100,latencyHint:'interactive'});context.current=ctx;await ctx.resume()
      const starting=bridge('start')
      await ctx.audioWorklet.addModule(new URL('karaoke-output-worklet.js',document.baseURI).href)
      if(intent.current!==revision){await ctx.close();return}
      const node=new AudioWorkletNode(ctx,'mivi-karaoke-output',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],parameterData:{voice:1,master:1}});output.current=node;node.connect(ctx.destination)
      node.port.postMessage({reset:true,generation:generation.current})
      node.port.onmessage=({data})=>{
        if(context.current!==ctx||output.current!==node)return
        if(data.generation!==generation.current||pendingSeek.current!==null)return
        if(data.error||data.queuedFrames>88200||data.underruns>2){outputError();return}
        if(Number.isFinite(data.position)&&data.renderedFrames>0&&latest.current.phase==='active')anchor.current={position:data.position,at:ctx.currentTime,running:!stopping.current&&data.queuedFrames>0}
      }
      for(const packet of queued.current.splice(0))deliver.current(packet)
      const reply=await starting
      if(intent.current===revision&&!reply.ok){failLocal(reply.error?.message||'暂时无法开启 K 歌。');closeContext()}
    }catch{if(intent.current===revision){closeContext();await bridge('stop').catch(()=>{});failLocal('K 歌无法启动，已恢复原声。')}}
    finally{if(intent.current===revision)localPending.current=false}
  },[closeContext,failLocal,ramp,outputError,release])
  const prepare=useCallback(()=>{if(prepareAllowed.current)void window.desktop?.karaoke?.('prepare')},[])
  const unprepare=useCallback(()=>{void window.desktop?.karaoke?.('unprepare')},[])
  const markSeek=useCallback((time:number)=>{if(!latest.current.token)return;pendingTrack.current=null;pendingSeek.current=time;seekEpoch.current=latest.current.epoch;flush();setPosition(time)},[flush,setPosition])
  const markTrackChange = useCallback(() => {
    if (!latest.current.token) return
    pendingSeek.current = null
    pendingTrack.current = latest.current.epoch
    flush(); setPosition(0)
  }, [flush, setPosition])
  const cancelSeek=useCallback(()=>{pendingTrack.current=null;pendingSeek.current=null;setPosition(rawClock.getSnapshot())},[setPosition,rawClock])
  return {state,toggle,release,clock,vocalLevel,setVocalLevel,prepare,unprepare,markSeek,markTrackChange,cancelSeek,sessionActive:!!state.token,enabled:!!state.token&&state.enabled!==false,busy:state.phase==='loading'||state.phase==='buffering'}
}
