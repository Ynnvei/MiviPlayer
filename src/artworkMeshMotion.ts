import templates from './artworkMotionData.json'
import { artworkColorDistance, artworkToLab } from './artworkColors'
import type { MeshPalette } from './artworkMeshPalette'
import type { MeshState } from './artworkMesh'

type ColorMapping={template:number;swatches:number[][]}
type Track={time:number;points:number[][];colors:{a:number;b:number;mix:number}[]}
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v))
const bridges=templates.map(template=>{
 const frames:Track[]=template.frames,first=frames[0],last=frames[frames.length-1],period=template.duration+8
 const nodes=frames.map(frame=>({time:frame.time,points:frame.points,colors:frame.colors.map(({a,b,mix})=>({a,b,mix}))}))
 // Only abstract knots and colour roles are retained. The closing bridge is
 // filtered together with the trajectory so it cannot snap to its first pose.
 for(let time=template.duration+.5;time<period;time+=.5){
  const t=(time-template.duration)/8
  nodes.push({time,points:last.points.map((p,i)=>p.map((v,c)=>v*(1-t)+first.points[i][c]*t)),colors:last.colors.map(c=>({...c}))})
 }
 return {nodes,period}
})

// One-to-one colour-role matching preserves every meaningful extracted hue.
// It transfers an abstract colour layout; no song ID, cover location, source
// pixels, photograph outline or image texture participates in this mapping.
function assignment(cost:number[][]){
 const n=cost.length,u=Array(n+1).fill(0),v=Array(n+1).fill(0),p=Array(n+1).fill(0),way=Array(n+1).fill(0)
 for(let i=1;i<=n;i++){
  p[0]=i;let j0=0;const min=Array(n+1).fill(Infinity),used=Array(n+1).fill(false)
  do{
   used[j0]=true;const i0=p[j0];let delta=Infinity,j1=0
   for(let j=1;j<=n;j++)if(!used[j]){const cur=cost[i0-1][j-1]-u[i0]-v[j];if(cur<min[j]){min[j]=cur;way[j]=j0}if(min[j]<delta){delta=min[j];j1=j}}
   for(let j=0;j<=n;j++)if(used[j]){u[p[j]]+=delta;v[j]-=delta}else min[j]-=delta
   j0=j1
  }while(p[j0]!==0)
  do{const j1=way[j0];p[j0]=p[j1];j0=j1}while(j0!==0)
 }
 const result=Array(n).fill(0);for(let j=1;j<=n;j++)result[p[j]-1]=j-1;return result
}

export function mapMeshPalette(palette:MeshPalette):ColorMapping{
 const roles=palette.roles
 const score=(source:typeof templates[number])=>{
  const one=roles.reduce((sum,r)=>sum+r.area*Math.min(...source.roles.map(s=>artworkColorDistance(r.lab,s.lab))),0)
  const two=source.roles.reduce((sum,r)=>sum+r.area*Math.min(...roles.map(s=>artworkColorDistance(r.lab,s.lab))),0)
  return one+two
 }
 let selected=0
 for(let i=1;i<templates.length;i++)if(score(templates[i])<score(templates[selected]))selected=i
 const source=templates[selected],slots=roles.map((_,i)=>i),counts=roles.map(()=>1)
 while(slots.length<source.roles.length){let best=0;for(let i=1;i<roles.length;i++)if(roles[i].area/(counts[i]+1)>roles[best].area/(counts[best]+1))best=i;slots.push(best);counts[best]++}
 const n=Math.max(source.roles.length,slots.length)
 const cost=Array.from({length:n},(_,i)=>slots.map(j=>{
  const a=source.roles[Math.min(i,source.roles.length-1)],b=roles[j]
  return artworkColorDistance(a.lab,b.lab)+.012*Math.abs(Math.log((a.area+.003)/(b.area/counts[j]+.003)))
 }))
 const matched=assignment(cost)
 const swatches=source.palette.map(({role,gain})=>roles[slots[matched[role]]].rgb.map(c=>Math.min(.98,c*gain)))
 return {template:selected,swatches}
}

function periodicWeight(time:number,knot:number,period:number,sigma:number){
 const dt=((time%period)+period)%period-knot
 const gaussian=(x:number)=>Math.exp(-.5*(x/sigma)**2)
 return gaussian(dt)+gaussian(dt-period)+gaussian(dt+period)
}

function meshPoints(seconds:number){
 const {nodes,period}=bridges[0],points=Array.from({length:20},()=>[0,0]);let total=0
 for(const node of nodes){const w=periodicWeight(seconds,node.time,period,.95);total+=w;for(let i=0;i<20;i++){points[i][0]+=node.points[i][0]*w;points[i][1]+=node.points[i][1]*w}}
 const t=(seconds+6)*.70
 for(let i=0;i<20;i++){
  points[i][0]/=total;points[i][1]/=total
  const u=i%5/4,v=Math.floor(i/5)/3,envelope=Math.sin(Math.PI*u)*Math.sin(Math.PI*v)
  points[i][0]+=envelope*(.008*Math.sin(t*.52+2.6*v+1.1*u)+.004*Math.cos(t*.31+2*u-v))
  points[i][1]+=envelope*.006*Math.cos(t*.47+2.2*u-1.6*v)
 }
 const corners=[points[0],points[4],points[15],points[19]]
 return points.map((p,i)=>{
  const u=i%5/4,v=Math.floor(i/5)/3,w=[(1-u)*(1-v),u*(1-v),(1-u)*v,u*v]
  const xy=p.map((x,c)=>x*.88+.12*corners.reduce((sum,q,j)=>sum+q[c]*w[j],0))
  const low=(x:number)=>-.12-Math.log1p(Math.exp(24*(-.12-x)))/24
  const high=(x:number)=>1.12+Math.log1p(Math.exp(24*(x-1.12)))/24
  if(i%5===0)xy[0]=low(xy[0]);if(i%5===4)xy[0]=high(xy[0])
  if(i<5)xy[1]=low(xy[1]);if(i>=15)xy[1]=high(xy[1])
  return xy
 })
}

function meshColors(seconds:number,mapping:ColorMapping){
 const template=templates[mapping.template],{nodes,period}=bridges[mapping.template],colors=Array.from({length:20},()=>[0,0,0]);let total=0
 const add=(assign:{a:number;b:number;mix:number},i:number,w:number)=>{for(let c=0;c<3;c++)colors[i][c]+=(mapping.swatches[assign.a][c]*(1-assign.mix)+mapping.swatches[assign.b][c]*assign.mix)*w}
 for(const node of nodes){
  const w=periodicWeight(seconds,node.time,period,.75);total+=w
  if(node.time<=template.duration)node.colors.forEach((c,i)=>add(c,i,w))
  else{const t=(node.time-template.duration)/8;template.frames[template.frames.length-1].colors.forEach((c,i)=>add(c,i,w*(1-t)));template.frames[0].colors.forEach((c,i)=>add(c,i,w*t))}
 }
 for(const rgb of colors)for(let c=0;c<3;c++)rgb[c]=clamp(rgb[c]/total,0,.98)
 return colors
}

export function artworkMeshState(seconds:number,mapping:ColorMapping):MeshState{
 return {columns:5,rows:4,points:meshPoints(seconds),colors:meshColors(seconds,mapping),tension:.85}
}
export const neutralMeshPalette:MeshPalette=(()=>{
 const rgb=[.16,.18,.22],role={rgb,area:1,lab:artworkToLab(rgb)}
 return {roles:[role],primary:role,secondary:role,dark:role,light:role,darkArea:0,neutral:true,variation:0}
})()
export type { ColorMapping }
