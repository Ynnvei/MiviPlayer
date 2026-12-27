import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent } from 'react'
import type { KaraokeState } from './useKaraoke'
import KaraokeGlyph from './KaraokeGlyph'
import { useMotionAllowed } from '../useReferenceMotion'
import { SurfaceMotionContext } from './useSurfaceMotion'
import { moveLyricGlassLight } from '../lyricGlass'
import './karaoke.css'
export default function KaraokeButton({state,toggle,disabled,vocalLevel,setVocalLevel}:{state:KaraokeState;toggle:()=>void;disabled:boolean;vocalLevel:number;setVocalLevel:(value:number)=>void}) {
  const enabled=!!state.token&&state.enabled!==false,busy=enabled&&(state.phase==='loading'||state.phase==='buffering')
  const [dragging,setDragging]=useState(false),[hovered,setHovered]=useState(false),[keyboard,setKeyboard]=useState(false),[touchOpen,setTouchOpen]=useState(false),[pressed,setPressed]=useState(false)
  const expanded=enabled&&(hovered||keyboard||touchOpen||dragging)
  const motion=useMotionAllowed(useContext(SurfaceMotionContext))
  const surface=useRef<HTMLDivElement>(null),holder=useRef<HTMLDivElement>(null),animation=useRef(0),lastFrame=useRef(0)
  const geometry=useRef({width:44,height:44,scale:1}),velocity=useRef({width:0,height:0,scale:0}),target=useRef({width:44,height:44,scale:1})
  const paint=useCallback(()=>{const node=surface.current;if(!node)return;node.style.setProperty('--glass-width',`${geometry.current.width}px`);node.style.setProperty('--glass-height',`${geometry.current.height}px`);node.style.setProperty('--glass-scale',String(geometry.current.scale))},[])
  useLayoutEffect(()=>{
    target.current={width:dragging?60:44,height:dragging?174:expanded?128:44,scale:pressed?.955:hovered?1.055:1}
    if(!motion){cancelAnimationFrame(animation.current);animation.current=0;geometry.current={...target.current};velocity.current={width:0,height:0,scale:0};paint();return}
    if(animation.current)return
    lastFrame.current=performance.now()
    const tick=(now:number)=>{
      let dt=Math.min(.04,Math.max(0,(now-lastFrame.current)/1000));lastFrame.current=now
      while(dt>0){const step=Math.min(1/120,dt);dt-=step;for(const key of ['width','height','scale'] as const){const stiffness=key==='scale'?380:270,damping=key==='scale'?25:24;velocity.current[key]+=(stiffness*(target.current[key]-geometry.current[key])-damping*velocity.current[key])*step;geometry.current[key]+=velocity.current[key]*step}}
      paint()
      if((['width','height','scale'] as const).every(key=>Math.abs(target.current[key]-geometry.current[key])<(key==='scale'?.0002:.04)&&Math.abs(velocity.current[key])<(key==='scale'?.003:.08))){geometry.current={...target.current};velocity.current={width:0,height:0,scale:0};paint();animation.current=0;return}
      animation.current=requestAnimationFrame(tick)
    }
    animation.current=requestAnimationFrame(tick)
  },[expanded,dragging,hovered,pressed,motion,paint])
  useEffect(()=>()=>cancelAnimationFrame(animation.current),[])
  useEffect(()=>{if(!touchOpen)return;const outside=(event:globalThis.PointerEvent)=>{if(!holder.current?.contains(event.target as Node))setTouchOpen(false)};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside)},[touchOpen])
  const drag=useRef<{id:number;y:number;value:number;moved:boolean;button:boolean;bounds:DOMRect}|null>(null)
  useEffect(()=>{if(!enabled){drag.current=null;setDragging(false);setTouchOpen(false);setPressed(false)}},[enabled])
  const light=(e:PointerEvent<HTMLDivElement>)=>{if(surface.current)moveLyricGlassLight(surface.current,e.clientX,e.clientY)}
  const down=(e:PointerEvent<HTMLDivElement>)=>{
    if(e.button===0)setPressed(true)
    if(!enabled||busy||e.button!==0)return
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
    e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);setDragging(true)
    drag.current={id:e.pointerId,y:e.clientY,value:vocalLevel,moved:false,button:!!(e.target as HTMLElement).closest('button'),bounds:e.currentTarget.getBoundingClientRect()}
  }
  const move=(e:PointerEvent<HTMLDivElement>)=>{light(e);const d=drag.current;if(!d||d.id!==e.pointerId)return;const delta=d.y-e.clientY;if(Math.abs(delta)>3)d.moved=true;if(d.moved)setVocalLevel(Math.max(0,Math.min(1,d.value+delta/150)))}
  const up=(e:PointerEvent<HTMLDivElement>)=>{const d=drag.current;drag.current=null;setDragging(false);setPressed(false);if(!d||d.id!==e.pointerId)return;if(!d.moved){if(d.button)toggle();else setVocalLevel(Math.max(0,Math.min(1,(d.bounds.bottom-e.clientY)/d.bounds.height)))};if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}
  const cancel=()=>{drag.current=null;setDragging(false);setPressed(false)}
  return <div ref={holder} className="lyrics-karaoke" data-active={enabled} data-expanded={expanded} data-hovered={hovered} data-dragging={dragging} data-busy={busy} data-error={state.phase==='error'} style={{'--vocal-fill':`${vocalLevel*100}%`} as CSSProperties}
    onPointerEnter={e=>{if(e.pointerType!=='touch')setHovered(true);light(e)}} onPointerLeave={e=>{if(e.pointerType!=='touch'){setHovered(false);setKeyboard(false);if(!drag.current)setPressed(false)}}}
    onPointerDownCapture={e=>{if(e.pointerType==='touch')setTouchOpen(true)}} onFocusCapture={e=>{if(e.target.matches(':focus-visible'))setKeyboard(true)}} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))setKeyboard(false)}}>
    <div ref={surface} className="karaoke-vocal-control lyric-glass-control" data-hovered={hovered} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={cancel}>
      <div className="karaoke-icon-light" aria-hidden="true"><KaraokeGlyph/></div>
      <div className="karaoke-vocal-fill" aria-hidden="true"><div className="karaoke-icon-dark"><KaraokeGlyph/></div></div>
      <input className="karaoke-vocal-range" type="range" min="0" max="100" step="1" aria-label="人声音量" aria-valuetext={vocalLevel===0?'人声最弱':`${Math.round(vocalLevel*100)}% 人声`} aria-orientation="vertical" value={Math.round(vocalLevel*100)} onChange={e=>setVocalLevel(+e.target.value/100)} disabled={!enabled||busy} tabIndex={enabled?0:-1}/>
      <button className="lyrics-karaoke-button" aria-label={enabled?'关闭 K 歌，恢复原声':'开启 K 歌，实时消除人声'} aria-pressed={enabled} aria-busy={busy} disabled={disabled&&!enabled} onClick={e=>{if(e.detail===0||!enabled||busy)toggle()}}/>
    </div>
  </div>
}
