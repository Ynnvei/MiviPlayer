export type ArtworkColorRole = {
  rgb: number[]; lab: number[]; fraction: number; area: number
  x: number; y: number; angle: number
}
const linear = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
const encoded = (v: number) => Math.max(0, Math.min(1, v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055))

// Perceptual distance retains distinct hues and light/dark versions of a hue.
export function artworkToLab(rgb: number[]) {
  const [r,g,b] = rgb.map(linear)
  const l = Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b)
  const m = Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b)
  const s = Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b)
  return [.2104542553*l+.793617785*m-.0040720468*s, 1.9779984951*l-2.428592205*m+.4505937099*s, .0259040371*l+.7827717662*m-.808675766*s]
}
export function artworkFromLab([light,a,b]: number[]) {
  const l = (light+.3963377774*a+.2158037573*b)**3
  const m = (light-.1055613458*a-.0638541728*b)**3
  const s = (light-.0894841775*a-1.291485548*b)**3
  return [encoded(4.0767416621*l-3.3077115913*m+.2309699292*s), encoded(-1.2684380046*l+2.6097574011*m-.3413193965*s), encoded(-.0041960863*l-.7034186147*m+1.707614701*s)]
}
export const artworkColorDistance = (a: number[],b: number[]) => (a[0]-b[0])**2+1.35*((a[1]-b[1])**2+(a[2]-b[2])**2)
type Bin = { rgb: number[]; count: number; edge: number; x: number; y: number; xx: number; yy: number; xy: number }
const emptyBin = (): Bin => ({ rgb:[0,0,0],count:0,edge:0,x:0,y:0,xx:0,yy:0,xy:0 })

export function extractArtworkColors(pixels: Uint8ClampedArray,width: number,height: number,limit=16): ArtworkColorRole[] {
  const spatial = Number.isInteger(width)&&width>0&&Number.isInteger(height)&&height>0&&width*height===pixels.length/4
  const bins = new Map<number,Bin>()
  for (let i=0;i+3<pixels.length;i+=4) {
    const weight = pixels[i+3]/255
    if (weight<.125) continue
    const rgb = [pixels[i],pixels[i+1],pixels[i+2]], key = (rgb[0]>>3)*1024+(rgb[1]>>3)*32+(rgb[2]>>3)
    const bin = bins.get(key)||emptyBin()
    const x = spatial?(i/4%width+.5)/width:.5, y = spatial?(Math.floor(i/4/width)+.5)/height:.5
    bin.count+=weight
    for(let c=0;c<3;c++) bin.rgb[c]+=rgb[c]*weight
    bin.x+=x*weight;bin.y+=y*weight;bin.xx+=x*x*weight;bin.yy+=y*y*weight;bin.xy+=x*y*weight
    if(x<.16||x>.84||y<.16||y>.84) bin.edge+=weight
    bins.set(key,bin)
  }
  const samples = [...bins.values()].map(bin=>({...bin,rgb:bin.rgb.map(v=>v/bin.count),lab:artworkToLab(bin.rgb.map(v=>v/bin.count/255))}))
  const total = samples.reduce((sum,bin)=>sum+bin.count,0)
  if(!total) return []
  samples.sort((a,b)=>b.count-a.count||a.lab[0]-b.lab[0]||a.lab[1]-b.lab[1]||a.lab[2]-b.lab[2])
  const centers = [[...samples[0].lab]]
  while(centers.length<limit&&centers.length<samples.length) {
    let best=-1,score=0
    for(let i=0;i<samples.length;i++) {
      const distance=Math.min(...centers.map(center=>artworkColorDistance(center,samples[i].lab)))
      // Weight coverage gently enough that a real small accent can earn a node.
      const priority=distance*Math.pow(samples[i].count/total,.28)
      if(distance>.035**2&&priority>score&&samples[i].count/total>=.0003){score=priority;best=i}
    }
    if(best<0||score<.00025) break
    centers.push([...samples[best].lab])
  }
  const assignments=new Int16Array(samples.length)
  for(let pass=0;pass<10;pass++) {
    const sums=centers.map(()=>[0,0,0,0])
    for(let i=0;i<samples.length;i++) {
      const sample=samples[i];let nearest=0
      for(let c=1;c<centers.length;c++) if(artworkColorDistance(centers[c],sample.lab)<artworkColorDistance(centers[nearest],sample.lab)) nearest=c
      assignments[i]=nearest
      for(let c=0;c<3;c++) sums[nearest][c]+=sample.lab[c]*sample.count
      sums[nearest][3]+=sample.count
    }
    for(let i=0;i<centers.length;i++) if(sums[i][3]) centers[i]=sums[i].slice(0,3).map(v=>v/sums[i][3])
  }
  const groups=centers.map(()=>emptyBin())
  for(let i=0;i<samples.length;i++) {
    const sample=samples[i],group=groups[assignments[i]]
    group.count+=sample.count;group.edge+=sample.edge
    group.x+=sample.x;group.y+=sample.y;group.xx+=sample.xx;group.yy+=sample.yy;group.xy+=sample.xy
    for(let c=0;c<3;c++) group.rgb[c]+=sample.rgb[c]*sample.count
  }
  const colored=groups.reduce((sum,g)=>sum+(g.count&&Math.max(...g.rgb)-Math.min(...g.rgb)>g.count*24?g.count:0),0)/total
  const roles=groups.filter(g=>g.count/total>=.0005).map(g=>{
    const rgb=g.rgb.map(v=>v/g.count),lab=artworkToLab(rgb.map(v=>v/255))
    const x=g.x/g.count,y=g.y/g.count,fraction=g.count/total,chroma=Math.hypot(lab[1],lab[2])
    const xx=g.xx/g.count-x*x,yy=g.yy/g.count-y*y,xy=g.xy/g.count-x*y
    // Attenuate an actual white frame, preserving neutral regions in the image.
    const border=spatial&&lab[0]>.88&&chroma<.035&&g.edge/g.count>.72&&colored>.12
    const area=fraction*(border?.26:1)+Math.min(fraction*1.4,.025)*Math.min(1,chroma/.12)
    const angle=Math.hypot(xx-yy,2*xy)>.01*(xx+yy)?.5*Math.atan2(2*xy,xx-yy):0
    return {rgb,lab,fraction,area,x,y,angle}
  })
  const areaTotal=roles.reduce((sum,role)=>sum+role.area,0)
  roles.forEach(role=>{role.area/=areaTotal})
  return roles.sort((a,b)=>a.lab[0]-b.lab[0]||a.lab[1]-b.lab[1]||a.lab[2]-b.lab[2])
}
