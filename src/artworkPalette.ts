import { artworkChroma, gradeArtworkColor, makeArtworkSurface } from './artworkSurface'
import type { CoverSurface } from './artworkSurface'
export type CoverPalette = { colors: number[][]; weights: number[]; surface?: CoverSurface }

// Keep the full light/dark range, and give small saturated accents a voice.
// The reference's dark portraits, ocean covers and white masks all need this.
export function sampleArtwork(pixels: Uint8ClampedArray, width = Math.sqrt(pixels.length / 4), height = width): CoverPalette | null {
  const bins = new Map<number, { sum: number[]; count: number }>()
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 160) continue
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]]
    const key = (rgb[0] >> 4) * 256 + (rgb[1] >> 4) * 16 + (rgb[2] >> 4)
    const bin = bins.get(key) || { sum: [0, 0, 0], count: 0 }
    for (let c = 0; c < 3; c++) bin.sum[c] += rgb[c]
    bin.count++; bins.set(key, bin)
  }
  const samples = [...bins.values()].map(bin => ({ rgb: bin.sum.map(v => v / bin.count), count: bin.count }))
  if (!samples.length) return null
  const distance = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + (value - b[i]) ** 2, 0)
  const total = samples.reduce((sum, sample) => sum + sample.count, 0)
  const ambient = [0, 1, 2].map(c => samples.reduce((sum, sample) => sum + sample.rgb[c] * sample.count, 0) / total)
  const colourCoverage = Math.min(1, samples.reduce((sum, sample) => sum + sample.count * Math.min(1, Math.max(0, (Math.max(...sample.rgb) - Math.min(...sample.rgb) - 5) / 30)), 0) / total * 2)
  // Flat white borders should not outweigh all of the coloured photography.
  // A monochrome or all-white cover keeps its original luminance distribution.
  for (const sample of samples) {
    const high = Math.max(...sample.rgb), low = Math.min(...sample.rgb)
    const whiteBorder = Math.max(0, Math.min(1, (low - 200) / 35)) * Math.max(0, 1 - (high - low) / 25)
    sample.count *= 1 - .85 * colourCoverage * whiteBorder
  }
  const weightedTotal = samples.reduce((sum, sample) => sum + sample.count, 0)
  samples.sort((a, b) => b.count - a.count)
  const centers = [[...samples[0].rgb]]
  while (centers.length < 6) {
    const ranked = samples.map(sample => ({ ...sample, score: Math.min(...centers.map(center => distance(center, sample.rgb))) * Math.sqrt(sample.count) }))
    ranked.sort((a, b) => b.score - a.score)
    centers.push([...ranked[0].rgb])
  }
  let populations = Array(6).fill(0) as number[]
  for (let iteration = 0; iteration < 9; iteration++) {
    const sums = centers.map(() => [0, 0, 0]); populations = Array(6).fill(0)
    for (const sample of samples) {
      let nearest = 0
      for (let i = 1; i < centers.length; i++) if (distance(sample.rgb, centers[i]) < distance(sample.rgb, centers[nearest])) nearest = i
      populations[nearest] += sample.count
      for (let c = 0; c < 3; c++) sums[nearest][c] += sample.rgb[c] * sample.count
    }
    for (let i = 0; i < centers.length; i++) if (populations[i]) centers[i] = sums[i].map(value => value / populations[i])
  }
  const clusters = centers.map((rgb, i) => ({ rgb, population: populations[i], luminance: rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722 })).filter(cluster => cluster.population > 0)
  clusters.sort((a, b) => a.luminance - b.luminance)
  const chromatic = [...clusters].filter(({ rgb }) => Math.max(...rgb) - Math.min(...rgb) > 16).sort((a, b) => b.population - a.population)[0]
  const hue = chromatic ? gradeArtworkColor(chromatic.rgb) : undefined
  const shadowHue = hue?.map(channel => channel / Math.max(...hue))
  // Give a small real accent a bounded visible area without replacing its hue
  // with the average cover colour. A black cover must not swallow its accents.
  const areas = clusters.map(({ rgb, population }) => {
    const fraction = population / weightedTotal
    return fraction + (fraction >= .002 ? Math.min(fraction * 3, .04) * artworkChroma(rgb) * Math.max(0, 1 - fraction / .18) : 0)
  })
  const areaTotal = areas.reduce((sum, value) => sum + value, 0)
  // Flat artwork can have fewer than six colours. Repeat the actual colours
  // across the folds, splitting their areas, instead of padding with empty black
  // clusters that confine both accents to a single edge of the viewport.
  const slots = Array.from({ length: 6 }, (_, i) => i % clusters.length)
  return {
    colors: slots.map(i => gradeArtworkColor(clusters[i].rgb, false, colourCoverage, shadowHue)),
    weights: slots.map(i => areas[i] / areaTotal / slots.filter(slot => slot === i).length),
    surface: Number.isInteger(width) && Number.isInteger(height) ? makeArtworkSurface(pixels, width, height, ambient, colourCoverage, shadowHue) : undefined,
  }
}
