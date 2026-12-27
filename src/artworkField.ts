import { sampleArtworkSurface } from './artworkSurface'
import type { CoverSurface } from './artworkSurface'
// Deform a generated colour mesh, retaining real cover hues and dark space.
// A slow bow/compression cycle gives the middle a long coherent curved edge;
// independently phased local currents keep flowing through the entire cycle.
export const FIELD_VIEW_SCALE = 1.12
export const FIELD_SHAPE_PERIOD = 48
export function foldMotion(time: number, viewScale = FIELD_VIEW_SCALE) {
  const shapePhase = time * Math.PI * 2 / FIELD_SHAPE_PERIOD
  const gather = .5 + .5 * Math.cos(shapePhase)
  time *= .70
  const cycle = (rate: number) => (time * rate) % (Math.PI * 2)
  const tilt = .10 + time * .021
  return new Float32Array([
    Math.cos(tilt), Math.sin(tilt), cycle(.31), cycle(.23),
    cycle(.41), cycle(.17), cycle(.13), cycle(.073),
    cycle(.19), cycle(.113), cycle(.097), viewScale,
    .12 + .50 * gather, .16 * gather, .10 * Math.sin(shapePhase), 0,
  ])
}

export function foldPoint(x: number, y: number, aspect: number, state: Float32Array) {
  const px = (x - .5) * aspect * 2 * state[11], py = (y - .5) * 2 * state[11]
  const rx = state[0] * px + state[1] * py, ry = -state[1] * px + state[0] * py
  const bow = (ry*ry - .45) / (1 + .42*ry*ry)
  const compression = 1 - state[13] * Math.exp(-.65*ry*ry)
  const qx = rx*compression + state[12]*bow + state[14] + .66*Math.sin(1.1*ry+state[2]) + .25*Math.cos(.70*ry-state[3])
  const qy = ry + .58*Math.sin(.95*qx-state[4]) + .25*Math.cos(1.35*qx+state[5])
  const fx = qx + .32*Math.sin(1.30*qy-state[3]) + .18*Math.cos(1.80*qy+state[8])
  const fy = qy + .30*Math.cos(1.10*fx+state[5]) + .15*Math.sin(1.70*fx-state[9])
  return [fx, fy]
}
const smooth = (value: number) => value * value * (3 - 2 * value)
function fallbackMaterial(colors: Float32Array, x: number, y: number) {
  const location = Math.max(0, Math.min(5, (x * .75 + y * .25) * 5)), left = Math.floor(location), right = Math.min(5, left + 1), blend = smooth(location - left)
  return [0,1,2].map(c => colors[left * 4 + c] * (1 - blend) + colors[right * 4 + c] * blend)
}
function field(x: number, y: number, aspect: number, state: Float32Array, colors: Float32Array, surface?: CoverSurface) {
  const [fx, fy] = foldPoint(x, y, aspect, state)
  const u = .5 + fx * .19, v = .5 - fy * .23
  const wrap = (value: number) => (value % 1 + 1) % 1
  const sample = surface ? sampleArtworkSurface(surface, u, v) : fallbackMaterial(colors, wrap(u), wrap(v))
  const under = surface ? sampleArtworkSurface(surface, u+.10*Math.sin(.9*fy+state[6]), v+.09*Math.cos(.86*fx-state[8])) : sample
  const light = Math.max(...sample), underLight = Math.max(...under)
  // A local, slower dissolve reshapes colour boundaries independently of the
  // currents. Preserve peak exposure so colour junctions do not become muddy.
  const amount = .22*smooth(.5+.5*Math.sin(.70*fx-.60*fy+state[7]+.16*Math.sin(state[10])))
  const color = sample.map((value, c) => value*(1-amount)+under[c]*amount)
  const peak = Math.max(...color), target = light*(1-amount)+underLight*amount
  const gain = peak > .00001 ? target / peak : 1
  return color.map(value => Math.min(.96, value*gain))
}

// A low-resolution image is scaled by Canvas. It follows the same material and
// palette blend as the shader, even on machines without a WebGL context.
export function paintArtworkField(image: ImageData, aspect: number, state: Float32Array, current: Float32Array, previous: Float32Array, blend: number, surface?: CoverSurface, oldSurface?: CoverSurface) {
  for (let row = 0; row < image.height; row++) for (let col = 0; col < image.width; col++) {
    const x = (col + .5) / image.width, y = 1 - (row + .5) / image.height
    const value = field(x, y, aspect, state, current, surface)
    const before = blend < .999 ? field(x, y, aspect, state, previous, oldSurface) : value
    const vignette = 1 - .10 * ((x - .5) ** 2 + (y - .5) ** 2)
    const offset = (row * image.width + col) * 4
    for (let c = 0; c < 3; c++) image.data[offset + c] = (before[c] * (1 - blend) + value[c] * blend) * vignette * 255
    image.data[offset + 3] = 255
  }
}
