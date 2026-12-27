import { artworkToLab, artworkColorDistance, extractArtworkColors } from './artworkColors'
export type ColorRole={rgb:number[];area:number;lab:number[]}
export type MeshPalette={roles:ColorRole[];primary:ColorRole;secondary:ColorRole;dark:ColorRole;light:ColorRole;darkArea:number;neutral:boolean;variation:number}
const clamp=(x:number,a=0,b=1)=>Math.max(a,Math.min(b,x))
const smooth=(x:number)=>{const t=clamp(x);return t*t*(3-2*t)}
const mix=(a:number[],b:number[],t:number)=>a.map((v,i)=>v*(1-t)+b[i]*t)

export function extractMeshPalette(pixels:Uint8ClampedArray):MeshPalette|null{
 const roles=extractArtworkColors(pixels,NaN,NaN,16).map(({rgb,area,lab})=>({rgb,area,lab})),buckets=roles.map(()=>[] as number[][])
 if(!roles.length)return null
 for(let i=0;i<pixels.length;i+=4){
  if(pixels[i+3]<32)continue
  const rgb=[pixels[i],pixels[i+1],pixels[i+2]],lab=artworkToLab(rgb.map(v=>v/255));let closest=0
  for(let j=1;j<roles.length;j++)if(artworkColorDistance(lab,roles[j].lab)<artworkColorDistance(lab,roles[closest].lab))closest=j
  buckets[closest].push(rgb)
 }
 // Choose an actual vivid member of the cluster rather than averaging away a
 // real red/green peak. No location of that pixel is retained.
 roles.forEach((r,i)=>{
  const samples=buckets[i];if(!samples.length)return
  samples.sort((a,b)=>Math.max(...a)-Math.max(...b));const peak=samples[Math.floor((samples.length-1)*.88)]
  const high=Math.max(...peak),mid=Math.max(...r.rgb),gain=mid>.001?Math.min(1.6,high/mid):1
  const rgb=r.rgb.map(v=>clamp(v*gain,0,255)),top=Math.max(...rgb),low=Math.min(...rgb),chroma=top-low
  // Preserve hue; a slight chroma recovery compensates the averaged cover
  // thumbnails. Neutrals stay neutral and small accents stay small.
  r.rgb=rgb.map(v=>clamp((top-(top-v)*(chroma>20?1.13:1))/255)*.94)
  r.lab=artworkToLab(r.rgb)
 })
 roles.sort((a,b)=>a.lab[0]-b.lab[0]||a.lab[1]-b.lab[1]||a.lab[2]-b.lab[2])
 const chroma=(r:ColorRole)=>Math.hypot(r.lab[1],r.lab[2])
 const neutral=Math.max(...roles.map(chroma))<.045
 const familyArea=(r:ColorRole)=>roles.reduce((sum,s)=>{
  const d=Math.atan2(Math.sin(Math.atan2(r.lab[2],r.lab[1])-Math.atan2(s.lab[2],s.lab[1])),Math.cos(Math.atan2(r.lab[2],r.lab[1])-Math.atan2(s.lab[2],s.lab[1])))
  return sum+(Math.abs(d)<.55&&chroma(s)>.02?s.area:0)
 },0)
 const priority=(r:ColorRole)=>familyArea(r)*chroma(r)*(r.lab[0]>.20?1:.05)
 const primary=roles.reduce((a,b)=>priority(a)>priority(b)?a:b)
 const options=roles.filter(r=>chroma(r)>.04&&Math.max(...r.rgb)>.22&&artworkColorDistance(r.lab,primary.lab)>.018)
 const secondary=options.length?options.reduce((a,b)=>priority(a)*artworkColorDistance(a.lab,primary.lab)>priority(b)*artworkColorDistance(b.lab,primary.lab)?a:b):primary
 const dark=roles[0],light=roles[roles.length-1],darkArea=roles.filter(r=>Math.max(...r.rgb)<.18).reduce((s,r)=>s+r.area,0)
 return {roles,primary,secondary,dark,light,darkArea,neutral,variation:Math.sqrt(artworkColorDistance(primary.lab,secondary.lab))}
}

