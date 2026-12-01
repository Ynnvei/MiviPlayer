export type CoverSurface = { data: Uint8Array; strength?: number }
export const SURFACE_SIZE = 32

export function artworkChroma(rgb: number[]) {
  return Math.max(0, Math.min(1, (Math.max(...rgb) - Math.min(...rgb) - 12) / 72))
}

export function gradeArtworkColor(rgb: number[], material = false, colourCoverage = 0, shadowHue?: number[]) {
  const high = Math.max(...rgb), low = Math.min(...rgb)
  if (high === 0) return [0, 0, 0]
  const chroma = artworkChroma(rgb), saturation = (high - low) / high
  const colour = Math.max(0, Math.min(1, (high - low - 3) / 24))
  // Expose chromatic accents by their strongest channel, not their luminance.
  // One value curve and a bounded chroma gain preserve hue without RGB clipping.
  const peak = ((material ? .82 : .72) + (material ? .10 : .18) * chroma) * (1 - .44 * colourCoverage * (1 - colour))
  const gamma = (material ? 1.10 : 1.45) - (material ? .08 : .15) * chroma
  const value = Math.pow(Math.max(0, (high / 255 - .025) / .975), gamma) * peak
  const gain = saturation > .0001 ? 1 + colour * ((1 - Math.pow(1 - saturation, 3.6)) / saturation - 1) : 1
  const tint = shadowHue ? colourCoverage * .65 * Math.max(0, 1 - saturation / .45) * Math.max(0, 1 - high / 160) : 0
  return rgb.map((channel, c) => value * ((1 - (high - channel) / high * gain) * (1 - tint) + (shadowHue?.[c] || 0) * tint))
}

// Preserve a blurred, continuous map of the actual cover's intermediate hues,
// rather than throwing all spatial colour variation away after clustering.
export function makeArtworkSurface(pixels: Uint8ClampedArray, width: number, height: number, ambient: number[], colourCoverage = 0, shadowHue?: number[]): CoverSurface {
  const size = SURFACE_SIZE
  let source = new Float32Array(size * size * 3)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const offset = (Math.min(height - 1, Math.floor((y + .5) * height / size)) * width + Math.min(width - 1, Math.floor((x + .5) * width / size))) * 4
    for (let c = 0; c < 3; c++) source[(y * size + x) * 3 + c] = pixels[offset + 3] >= 160 ? pixels[offset + c] : ambient[c]
  }
  for (let pass = 0; pass < 4; pass++) {
    const next = new Float32Array(source.length)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let c = 0; c < 3; c++) {
      let sum = 0
      for (let d = -2; d <= 2; d++) {
        const sx = pass % 2 ? x : Math.max(0, Math.min(size - 1, x + d))
        const sy = pass % 2 ? Math.max(0, Math.min(size - 1, y + d)) : y
        sum += source[(sy * size + sx) * 3 + c]
      }
      next[(y * size + x) * 3 + c] = sum / 5
    }
    source = next
  }
  const data = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    // Material midtones use a gentler exposure than the dark structural
    // palette. Applying its shadow curve twice would flatten everything down.
    const rgb = Array.from(source.subarray(i * 3, i * 3 + 3))
    const color = gradeArtworkColor(rgb, true, colourCoverage, shadowHue)
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(color[c] * 255)
    data[i * 4 + 3] = 255
  }
  return { data }
}

export function blendArtworkSurface(a: CoverSurface | undefined, b: CoverSurface | undefined, mix: number): CoverSurface | undefined {
  const wa = a ? mix * (a.strength ?? 1) : 0, wb = b ? (1 - mix) * (b.strength ?? 1) : 0
  if (wa + wb < .0001) return undefined
  const data = new Uint8Array(SURFACE_SIZE * SURFACE_SIZE * 4)
  for (let i = 0; i < data.length; i++) data[i] = ((a?.data[i] || 0) * wa + (b?.data[i] || 0) * wb) / (wa + wb)
  return { data, strength: wa + wb }
}

export function sampleArtworkSurface(surface: CoverSurface, x: number, y: number) {
  const size = SURFACE_SIZE, px = Math.max(0, Math.min(size - 1, x * size - .5)), py = Math.max(0, Math.min(size - 1, y * size - .5))
  const ix = Math.floor(px), iy = Math.floor(py), dx = px - ix, dy = py - iy
  const at = (sx: number, sy: number, c: number) => surface.data[(sy * size + sx) * 4 + c] / 255
  return [0, 1, 2].map(c => (at(ix, iy, c) * (1 - dx) + at(Math.min(ix + 1, size - 1), iy, c) * dx) * (1 - dy) + (at(ix, Math.min(iy + 1, size - 1), c) * (1 - dx) + at(Math.min(ix + 1, size - 1), Math.min(iy + 1, size - 1), c) * dx) * dy)
}
