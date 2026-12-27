import { artworkMeshState, mapMeshPalette, neutralMeshPalette } from './artworkMeshMotion'
import type { ColorMapping } from './artworkMeshMotion'
import type { MeshPalette } from './artworkMeshPalette'
import { createMeshRenderer } from './artworkMeshRenderer'

type Layer={mapping:ColorMapping;weight:number}
const ease=(t:number)=>t*t*t*(t*(t*6-15)+10)

export function createMeshFlow(canvas:HTMLCanvasElement,moving:boolean,maximumFrameRate=60,transitions=moving){
 const renderer=createMeshRenderer(canvas)
 let current=mapMeshPalette(neutralMeshPalette),previous:Layer[]=[],transition=1,phase=0,frame=0,last=0,nextFrameAt=0,disposed=false,scaleX=1,scaleY=1
 let interval=1000/(renderer.gpu?Math.max(30,Math.min(120,maximumFrameRate)):30)
 const resize=()=>{
  const parent=canvas.parentElement!,bounds=parent.getBoundingClientRect(),stage=parent.classList.contains('artwork-background')?parent.parentElement!.getBoundingClientRect():bounds
  scaleX=bounds.width/Math.max(1,stage.width);scaleY=bounds.height/Math.max(1,stage.height)
  const width=Math.round(Math.min(960,Math.max(480,bounds.width*.5))),height=Math.max(240,Math.round(width*bounds.height/Math.max(1,bounds.width)))
  renderer.resize(width,height)
 }
 const draw=(now:number)=>{
  frame=0;if(disposed||document.hidden)return
  if(now+.25<nextFrameAt){frame=requestAnimationFrame(draw);return}
  nextFrameAt=Math.max(nextFrameAt+interval,now)
  const dt=Math.min(.15,(now-(last||now-33))/1000);last=now
  if(moving)phase+=dt
  transition=transitions?Math.min(1,transition+dt/2.4):1
  const blend=ease(transition),state=artworkMeshState(phase,current)
  if(blend<1&&previous.length){
   for(const rgb of state.colors)for(let c=0;c<3;c++)rgb[c]*=blend
   for(const layer of previous){const before=artworkMeshState(phase,layer.mapping);for(let i=0;i<state.colors.length;i++)for(let c=0;c<3;c++)state.colors[i][c]+=before.colors[i][c]*layer.weight*(1-blend)}
  }
  // Match world scale to the visible stage, independent of the blur padding.
  state.points=state.points.map(([x,y])=>[.5+(x-.5)/scaleX,.5+(y-.5)/scaleY])
  renderer.render(state)
  if(moving||transition<1)frame=requestAnimationFrame(draw)
 }
 const refresh=()=>{if(!frame&&!disposed)frame=requestAnimationFrame(draw)}
 const observer=new ResizeObserver(()=>{resize();refresh()});observer.observe(canvas.parentElement!);resize();refresh()
 const visibility=()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0}else{last=performance.now();nextFrameAt=last;refresh()}}
 document.addEventListener('visibilitychange',visibility)
 return {
  palette(value:MeshPalette){
   const blend=ease(transition),layers=[...previous.map(layer=>({...layer,weight:layer.weight*(1-blend)})),{mapping:current,weight:blend}].filter(layer=>layer.weight>.00001)
   previous=layers.sort((a,b)=>b.weight-a.weight).slice(0,12);const total=previous.reduce((sum,layer)=>sum+layer.weight,0);previous.forEach(layer=>{layer.weight/=total})
   current=mapMeshPalette(value);transition=0;refresh()
  },
  moving(value:boolean){moving=value;last=performance.now();nextFrameAt=last;refresh()},
  transitions(value:boolean){transitions=value;refresh()},
  frameRate(value:number){interval=1000/(renderer.gpu?Math.max(30,Math.min(120,value)):30);nextFrameAt=performance.now();refresh()},
  dispose(){disposed=true;cancelAnimationFrame(frame);observer.disconnect();document.removeEventListener('visibilitychange',visibility);renderer.dispose()},
 }
}
