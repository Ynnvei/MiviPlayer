import { extractArtworkColors, artworkColorDistance } from './artworkColors'
import type { ArtworkColorRole } from './artworkColors'
import { gradeArtworkColor, makeArtworkSurface } from './artworkSurface'
import type { CoverSurface } from './artworkSurface'
export type CoverPalette = { colors: number[][]; weights: number[]; surface?: CoverSurface; roles?: ArtworkColorRole[] }

export function sampleArtwork(pixels: Uint8ClampedArray,width=Math.sqrt(pixels.length/4),height=width): CoverPalette|null {
  const roles=extractArtworkColors(pixels,width,height)
  if(!roles.length) return null
  // The mesh uses ALL adaptive roles. Six slots remain for palette-only callers.
  const selected=[roles.reduce((a,b)=>a.area>b.area?a:b)]
  while(selected.length<Math.min(6,roles.length)) {
    const candidates=roles.filter(role=>!selected.includes(role))
    candidates.sort((a,b)=>Math.min(...selected.map(r=>artworkColorDistance(r.lab,b.lab)))*Math.sqrt(b.area)-Math.min(...selected.map(r=>artworkColorDistance(r.lab,a.lab)))*Math.sqrt(a.area))
    selected.push(candidates[0])
  }
  selected.sort((a,b)=>a.lab[0]-b.lab[0])
  const areas=selected.map(()=>0)
  for(const role of roles) {
    let nearest=0
    for(let i=1;i<selected.length;i++) if(artworkColorDistance(selected[i].lab,role.lab)<artworkColorDistance(selected[nearest].lab,role.lab)) nearest=i
    areas[nearest]+=role.area
  }
  const slots=Array.from({length:6},(_,i)=>i%selected.length)
  return {
    colors:slots.map(i=>gradeArtworkColor(selected[i].rgb)),
    weights:slots.map(i=>areas[i]/slots.filter(slot=>slot===i).length),
    roles,surface:makeArtworkSurface(roles),
  }
}
