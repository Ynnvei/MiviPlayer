import { artworkToLab, artworkFromLab, artworkColorDistance } from './artworkColors'
import type { ArtworkColorRole } from './artworkColors'
export type CoverSurface = { data: Uint8Array; strength?: number; mesh?: { size: number; roles: number[] } }
export const SURFACE_SIZE=128
const MESH_SIZE=7,tau=Math.PI*2

export function artworkChroma(rgb: number[]) {
  return Math.max(0,Math.min(1,(Math.max(...rgb)-Math.min(...rgb)-12)/72))
}
export function gradeArtworkColor(rgb: number[]) {
  const high=Math.max(...rgb),low=Math.min(...rgb)
  if(high===0) return [0,0,0]
  const chroma=artworkChroma(rgb),saturation=(high-low)/high
  const value=Math.pow(Math.max(0,(high/255-.025)/.975),1.18-.12*chroma)*(.86+.08*chroma)
  // Retain pastels, skin tones and greys instead of forcing them to vivid hues.
  const gain=saturation>.0001?(1-(1-saturation)**1.12)/saturation:1
  return rgb.map(channel=>value*Math.max(0,1-(high-channel)/high*gain))
}
function meshLayout(roles: ArtworkColorRole[]) {
  const n=MESH_SIZE*MESH_SIZE,counts=roles.map(role=>Math.max(1,Math.floor(role.area*n)))
  while(counts.reduce((a,b)=>a+b,0)>n) {
    let best=-1
    for(let i=0;i<counts.length;i++) if(counts[i]>1&&(best<0||counts[i]-roles[i].area*n>counts[best]-roles[best].area*n)) best=i
    counts[best]--
  }
  while(counts.reduce((a,b)=>a+b,0)<n) {
    let best=0
    for(let i=1;i<counts.length;i++) if(roles[i].area*n-counts[i]>roles[best].area*n-counts[best]) best=i
    counts[best]++
  }
  const nodes=Array(n).fill(0) as number[];let next=0
  counts.forEach((count,role)=>{for(let i=0;i<count;i++){nodes[next*17%n]=role;next++}})
  const wrap=(value:number)=>value-Math.round(value)
  const cost=(index:number,role:number)=>{
    const x=(index%MESH_SIZE+.5)/MESH_SIZE,y=(Math.floor(index/MESH_SIZE)+.5)/MESH_SIZE
    const dx=wrap(x-(.15+.70*roles[role].x)),dy=wrap(y-(.15+.70*roles[role].y))
    const along=dx*Math.cos(roles[role].angle)+dy*Math.sin(roles[role].angle)
    return .8*(dx*dx+dy*dy)-.12*along*along
  }
  const neighbours=(i:number)=>[Math.floor(i/MESH_SIZE)*MESH_SIZE+(i+1)%MESH_SIZE,Math.floor(i/MESH_SIZE)*MESH_SIZE+(i+MESH_SIZE-1)%MESH_SIZE,(i+MESH_SIZE)%n,(i+n-MESH_SIZE)%n]
  const positionCosts=Array.from({length:n},(_,i)=>roles.map((_,r)=>cost(i,r)))
  const distances=roles.map(a=>roles.map(b=>.24*artworkColorDistance(a.lab,b.lab)))
  const adjacent=Array.from({length:n},(_,i)=>neighbours(i))
  const local=(indices:number[])=>indices.reduce((sum,i)=>sum+positionCosts[i][nodes[i]]+adjacent[i].reduce((value,j)=>value+distances[nodes[i]][nodes[j]],0),0)
  // Only area and coarse spatial moments guide the new lattice, never masks.
  for(let pass=0;pass<8;pass++) {
    let changed=false
    for(let a=0;a<n;a++) for(let b=a+1;b<n;b++) {
      if(nodes[a]===nodes[b]) continue
      const indices=[...new Set([a,b,...adjacent[a],...adjacent[b]])],before=local(indices)
      ;[nodes[a],nodes[b]]=[nodes[b],nodes[a]]
      if(local(indices)<before-.000001) changed=true
      else [nodes[a],nodes[b]]=[nodes[b],nodes[a]]
    }
    if(!changed) break
  }
  return nodes
}
// Periodic smooth Hermite colour patches. Only adjacent mesh colours blend;
// no source photo or globally averaged collection of hues enters the material.
export function makeArtworkSurface(roles: ArtworkColorRole[]): CoverSurface {
  const nodes=meshLayout(roles),colors=roles.map(role=>gradeArtworkColor(role.rgb)),labs=colors.map(artworkToLab)
  const data=new Uint8Array(SURFACE_SIZE*SURFACE_SIZE*4)
  const wrap=(value:number)=>(value%MESH_SIZE+MESH_SIZE)%MESH_SIZE
  const ease=(t:number)=>t*t*t*(t*(t*6-15)+10)
  for(let y=0;y<SURFACE_SIZE;y++) for(let x=0;x<SURFACE_SIZE;x++) {
    const u=(x+.5)/SURFACE_SIZE,v=(y+.5)/SURFACE_SIZE
    const mx=(u+.065*Math.sin(tau*v)+.025*Math.cos(tau*(u+v)))*MESH_SIZE-.5
    const my=(v+.060*Math.cos(tau*u)-.025*Math.sin(tau*(u-v)))*MESH_SIZE-.5
    const ix=Math.floor(mx),iy=Math.floor(my),dx=ease(mx-ix),dy=ease(my-iy)
    const weights=[(1-dx)*(1-dy),dx*(1-dy),(1-dx)*dy,dx*dy]
    const corners=[nodes[wrap(iy)*MESH_SIZE+wrap(ix)],nodes[wrap(iy)*MESH_SIZE+wrap(ix+1)],nodes[wrap(iy+1)*MESH_SIZE+wrap(ix)],nodes[wrap(iy+1)*MESH_SIZE+wrap(ix+1)]]
    const lab=[0,0,0];let energy=0
    for(let i=0;i<4;i++) {
      for(let c=0;c<3;c++) lab[c]+=labs[corners[i]][c]*weights[i]
      energy+=Math.max(...colors[corners[i]])*weights[i]
    }
    const rgb=artworkFromLab(lab),peak=Math.max(...rgb),gain=peak>.000001?energy/peak:1
    const depth=.97+.03*Math.sin(tau*(u+v)+.5*Math.sin(tau*v)),offset=(y*SURFACE_SIZE+x)*4
    for(let c=0;c<3;c++) data[offset+c]=Math.round(Math.min(.96,rgb[c]*gain*depth)*255)
    data[offset+3]=255
  }
  return {data,strength:1,mesh:{size:MESH_SIZE,roles:nodes}}
}
export function blendArtworkSurface(a:CoverSurface|undefined,b:CoverSurface|undefined,mix:number):CoverSurface|undefined {
  const wa=a?mix*(a.strength??1):0,wb=b?(1-mix)*(b.strength??1):0
  if(wa+wb<.0001) return undefined
  const data=new Uint8Array(SURFACE_SIZE*SURFACE_SIZE*4)
  for(let i=0;i<data.length;i++) data[i]=((a?.data[i]||0)*wa+(b?.data[i]||0)*wb)/(wa+wb)
  return {data,strength:wa+wb}
}
export function sampleArtworkSurface(surface:CoverSurface,x:number,y:number) {
  const size=SURFACE_SIZE,px=((x%1+1)%1)*size-.5,py=((y%1+1)%1)*size-.5
  const ix=Math.floor(px),iy=Math.floor(py),dx=px-ix,dy=py-iy
  const at=(sx:number,sy:number,c:number)=>surface.data[(((sy+size)%size)*size+(sx+size)%size)*4+c]/255
  return [0,1,2].map(c=>(at(ix,iy,c)*(1-dx)+at(ix+1,iy,c)*dx)*(1-dy)+(at(ix,iy+1,c)*(1-dx)+at(ix+1,iy+1,c)*dx)*dy)
}
