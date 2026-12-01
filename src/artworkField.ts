import { sampleArtworkSurface } from './artworkSurface'
import type { CoverSurface } from './artworkSurface'
// One folded sheet with bounded back-and-forth motion. The CPU renderer and
// WebGL renderer share these time-dependent values (there is no orbit clock).
export const FIELD_VIEW_SCALE = 1.12
export function foldMotion(time: number, viewScale = FIELD_VIEW_SCALE) {
  const tilt = .10 + .26 * Math.sin(time * .19) + .06 * Math.sin(time * .11)
  const roll = .24 * Math.sin(time * .18)
  const cycle = (rate: number) => (time * rate) % (Math.PI * 2)
  return new Float32Array([
    Math.cos(tilt), Math.sin(tilt), 1.03 + .22 * Math.sin(time * .23), .32 * Math.sin(time * .17),
    .12 * Math.sin(time * .31), cycle(.23), 1.70 * Math.sin(time * .21), cycle(.16),
    Math.cos(roll), Math.sin(roll), cycle(.18), viewScale,
  ])
}

export function foldPoint(x: number, y: number, aspect: number, state: Float32Array) {
  const px = (x - .5) * aspect * 2 * state[11], py = (y - .5) * 2 * state[11]
  const rx = state[0] * px + state[1] * py, ry = -state[1] * px + state[0] * py
  const spine = state[2] * Math.sin(2.65 * ry + state[3]) + state[4]
  const width = .72 + .12 * Math.cos(state[5] + ry * 1.3)
  const fx = (rx - spine) / width
  const fy = ry + state[6] + .18 * Math.sin(fx * 1.1 - state[7])
  return [state[8] * fx + state[9] * fy, -state[9] * fx + state[8] * fy]
}

const prepare = (colors: Float32Array) => {
  let dominant = 0
  for (let i = 1; i < 6; i++) if (colors[i * 4 + 3] > colors[dominant * 4 + 3]) dominant = i
  return {
    colors, dominant: dominant * 4,
    widths: Array.from({ length: 6 }, (_, i) => .56 + .74 * Math.sqrt(colors[i * 4 + 3])),
    biases: Array.from({ length: 6 }, (_, i) => .95 * Math.log(Math.max(colors[i * 4 + 3], .0001))),
  }
}

function field(x: number, y: number, aspect: number, state: Float32Array, palette: ReturnType<typeof prepare>, surface?: CoverSurface) {
  const [fx, fy] = foldPoint(x, y, aspect, state)
  const { colors, widths, biases, dominant } = palette
  const scores = Array<number>(6)
  let maximum = Math.log(.001)
  for (let i = 0; i < 6; i++) {
    const lane = i % 3 - 1
    const across = (fx - lane * 1.40 + .12 * Math.sin(fy * 2 + state[10] + lane)) / widths[i]
    scores[i] = -across * across * 1.35 + 1.65 * Math.cos(fy * 1.35 + (i < 3 ? 0 : Math.PI) + lane * .45) + biases[i]
    maximum = Math.max(maximum, scores[i])
  }
  const backdrop = Math.exp((Math.log(.001) - maximum) * 1.20)
  const result = [colors[dominant] * backdrop, colors[dominant + 1] * backdrop, colors[dominant + 2] * backdrop]
  let sum = backdrop
  for (let i = 0; i < 6; i++) {
    const weight = Math.exp((scores[i] - maximum) * 1.20); sum += weight
    for (let c = 0; c < 3; c++) result[c] += colors[i * 4 + c] * weight
  }
  const color = result.map(value => value / sum)
  if (!surface) return color
  const mirror = (value: number) => 1 - Math.abs(((value % 2) + 2) % 2 - 1)
  const sx = fx - state[9] * state[6] * .75, sy = fy - state[8] * state[6] * .75
  const texture = sampleArtworkSurface(surface, mirror(.5 + sx * .28), mirror(.5 - sy * .35))
  const undertone = sampleArtworkSurface(surface, mirror(.5 + sy * .16), mirror(.5 + sx * .22))
  const materialColor = texture.map((value, c) => value * .72 + undertone[c] * .28)
  const light = Math.max(...color)
  const shadow = Math.max(0, Math.min(1, (light - .01) / .11))
  const sourceLight = Math.max(...materialColor)
  const presence = Math.max(0, Math.min(1, (sourceLight - .01) / .09))
  const sourceStrength = (surface.strength ?? 1) * presence * presence * (3 - 2 * presence)
  const material = .64 * sourceStrength * shadow * shadow * (3 - 2 * shadow)
  const mean = color.reduce((sum, value) => sum + value, 0) / 3
  const textureMean = materialColor.reduce((sum, value) => sum + value, 0) / 3
  const hue = color.map(value => value - mean), textureHue = materialColor.map(value => value - textureMean)
  const hueEnergy = hue.reduce((sum, value) => sum + value * value, 0)
  const textureEnergy = textureHue.reduce((sum, value) => sum + value * value, 0)
  const alignment = Math.max(0, Math.min(1, hue.reduce((sum, value, c) => sum + value * textureHue[c], 0) / Math.max(.001, Math.sqrt(hueEnergy * textureEnergy))))
  const tint = material * (.45 + .55 * alignment * alignment)
  // Source detail varies exposure and colour inside each fold. Related hues
  // contribute more tint, keeping the transition chromatic instead of grey.
  const projection = color.reduce((sum, value, c) => sum + value * materialColor[c], 0)
  const detail = Math.min(1, .65 * projection / Math.max(.02, color.reduce((sum, value) => sum + value * value, 0)))
  const shade = Math.min(.96 / Math.max(.001, light), 1 + sourceStrength * (-.28 + .56 * detail * detail * (3 - 2 * detail)))
  return color.map((value, c) => value * shade * (1 - tint) + materialColor[c] * tint)
}

// A low-resolution image is scaled by Canvas. It follows the same folds and
// palette blend as the shader, even on machines without a WebGL context.
export function paintArtworkField(image: ImageData, aspect: number, state: Float32Array, current: Float32Array, previous: Float32Array, blend: number, surface?: CoverSurface, oldSurface?: CoverSurface) {
  const next = prepare(current), old = prepare(previous)
  for (let row = 0; row < image.height; row++) for (let col = 0; col < image.width; col++) {
    const x = (col + .5) / image.width, y = 1 - (row + .5) / image.height
    const value = field(x, y, aspect, state, next, surface)
    const before = blend < .999 ? field(x, y, aspect, state, old, oldSurface) : value
    const vignette = 1 - .10 * ((x - .5) ** 2 + (y - .5) ** 2)
    const offset = (row * image.width + col) * 4
    for (let c = 0; c < 3; c++) image.data[offset + c] = (before[c] * (1 - blend) + value[c] * blend) * vignette * 255
    image.data[offset + 3] = 255
  }
}
