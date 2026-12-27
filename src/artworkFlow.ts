import type { CoverPalette } from './artworkPalette'
import { FIELD_VIEW_SCALE, foldMotion, paintArtworkField } from './artworkField'
import { blendArtworkSurface, SURFACE_SIZE } from './artworkSurface'
import type { CoverSurface } from './artworkSurface'

const vertex = `attribute vec2 point;
varying vec2 uv;
void main() { uv = point * .5 + .5; gl_Position = vec4(point, 0., 1.); }`
const fragment = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 uv;
uniform vec4 motion[4];
uniform float aspect;
uniform float blend;
uniform vec4 colors[6];
uniform vec4 oldColors[6];
uniform sampler2D surfaceMap;
uniform sampler2D oldSurfaceMap;
uniform vec2 surfaceStrength;
vec3 field(bool old) {
  vec2 p = (uv - .5) * vec2(aspect, 1.) * 2. * motion[2].w;
  p = mat2(motion[0].x, -motion[0].y, motion[0].y, motion[0].x) * p;
  float bow = (p.y*p.y - .45) / (1. + .42*p.y*p.y);
  float compression = 1. - motion[3].y * exp(-.65*p.y*p.y);
  float qx = p.x*compression + motion[3].x*bow + motion[3].z + .66*sin(1.1*p.y+motion[0].z) + .25*cos(.70*p.y-motion[0].w);
  float qy = p.y + .58*sin(.95*qx-motion[1].x) + .25*cos(1.35*qx+motion[1].y);
  float fx = qx + .32*sin(1.30*qy-motion[0].w) + .18*cos(1.80*qy+motion[2].x);
  vec2 flow = vec2(fx, qy + .30*cos(1.10*fx+motion[1].y) + .15*sin(1.70*fx-motion[2].y));
  vec2 sourceUV = vec2(.5 + flow.x * .19, .5 - flow.y * .23);
  float strength = old ? surfaceStrength.y : surfaceStrength.x;
  vec3 color;
  if (strength > .001) {
    color = old ? texture2D(oldSurfaceMap, sourceUV).rgb : texture2D(surfaceMap, sourceUV).rgb;
    vec2 underUV = sourceUV + vec2(.10*sin(.9*flow.y+motion[1].z), .09*cos(.86*flow.x-motion[2].x));
    vec3 under = old ? texture2D(oldSurfaceMap, underUV).rgb : texture2D(surfaceMap, underUV).rgb;
    float high = max(color.r, max(color.g, color.b));
    float underHigh = max(under.r, max(under.g, under.b));
    float amount = .22*smoothstep(0., 1., .5+.5*sin(.70*flow.x-.60*flow.y+motion[1].w+.16*sin(motion[2].z)));
    color = mix(color, under, amount);
    float peak = max(color.r, max(color.g, color.b));
    float target = mix(high, underHigh, amount);
    color = min(vec3(.96), color * (peak > .00001 ? target / peak : 1.));
  } else {
    float position = clamp(dot(fract(sourceUV), vec2(.75, .25)) * 5., 0., 5.);
    float left = floor(position), amount = smoothstep(0., 1., position - left);
    vec3 a = vec3(0.), b = vec3(0.);
    for (int i = 0; i < 6; i++) {
      vec3 swatch = old ? oldColors[i].rgb : colors[i].rgb;
      if (float(i) == left) a = swatch;
      if (float(i) == min(5., left + 1.)) b = swatch;
    }
    color = min(vec3(.96), mix(a, b, amount));
  }
  return color;
}
void main() {
  vec3 color = field(false);
  if (blend < .999) color = mix(field(true), color, blend);
  color *= 1. - .10 * dot(uv - .5, uv - .5);
  gl_FragColor = vec4(color, 1.);
}`
const neutral: CoverPalette = { colors: Array.from({ length: 6 }, () => [.16, .18, .22]), weights: Array(6).fill(.4), surface: { data: new Uint8Array(Array.from({ length: SURFACE_SIZE * SURFACE_SIZE }, () => [41,46,56,255]).flat()), strength: 1 } }
// Distribute light and accent roles across overlapping regions.
const order = [1, 0, 4, 3, 2, 5]
const packed = (palette: CoverPalette) => new Float32Array(order.flatMap(i => [...palette.colors[i], palette.weights[i]]))
// Independent slow cycles let a colour emerge gradually through its neighbour.
// Cover transitions do not accelerate or restart the motion clock.
const FLOW_SPEED = 1

export function createArtworkFlow(element: HTMLCanvasElement, moving: boolean, maximumFrameRate = 60) {
  let gl: WebGLRenderingContext | null = null
  try { gl = element.getContext('webgl', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true }) } catch { /* use 2D */ }
  const shaders: WebGLShader[] = []
  let program: WebGLProgram | null = null, buffer: WebGLBuffer | null = null
  if (gl) {
    const compile = (type: number, source: string) => {
      const shader = gl!.createShader(type)!
      gl!.shaderSource(shader, source); gl!.compileShader(shader); shaders.push(shader)
      if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) throw new Error('Background shader unavailable')
      return shader
    }
    try {
      program = gl.createProgram()!
      gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex)); gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment))
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Background program unavailable')
      gl.useProgram(program)
      buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
      const point = gl.getAttribLocation(program, 'point'); gl.enableVertexAttribArray(point); gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0)
    } catch {
      if (program) gl.deleteProgram(program)
      program = null
    }
  }
  // Context types cannot be switched on an existing canvas.
  const fallback = program ? null : document.createElement('canvas')
  if (fallback) { fallback.className = 'artwork-background-fallback'; element.after(fallback); element.style.display = 'none' }
  const ctx = fallback?.getContext('2d', { alpha: false })
  let current = neutral, previous = neutral, frame = 0, last = 0, nextFrameAt = 0, phase = 0, transition = 1, disposed = false, viewScale = FIELD_VIEW_SCALE
  // Follow the compositor up to 120 Hz without forcing extra frames on 60 Hz
  // displays. Canvas fallback has a lower budget to avoid blocking input.
  let frameInterval = 1000 / (program ? maximumFrameRate : 30)
  let currentPacked = packed(current), previousPacked = packed(previous)
  const uniforms = gl && program ? { motion: gl.getUniformLocation(program, 'motion[0]'), aspect: gl.getUniformLocation(program, 'aspect'), blend: gl.getUniformLocation(program, 'blend'), colors: gl.getUniformLocation(program, 'colors[0]'), oldColors: gl.getUniformLocation(program, 'oldColors[0]'), surface: gl.getUniformLocation(program, 'surfaceMap'), oldSurface: gl.getUniformLocation(program, 'oldSurfaceMap'), surfaceStrength: gl.getUniformLocation(program, 'surfaceStrength') } : null
  const textures: WebGLTexture[] = []
  const upload = (unit: number, surface?: CoverSurface) => {
    if (!gl || !program) return
    gl.activeTexture(gl.TEXTURE0 + unit)
    if (!textures[unit]) textures[unit] = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, textures[unit])
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SURFACE_SIZE, SURFACE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, surface?.data || new Uint8Array(SURFACE_SIZE * SURFACE_SIZE * 4))
  }
  upload(0, current.surface); upload(1, previous.surface)
  const sample = ctx ? document.createElement('canvas') : null
  const sampleContext = sample?.getContext('2d', { alpha: false })
  let sampleImage: ImageData | undefined
  const resize = () => {
    const rect = element.parentElement!.getBoundingClientRect()
    const stage = element.parentElement!.classList.contains('artwork-background') ? element.parentElement!.parentElement!.getBoundingClientRect() : rect
    // Extra pixels protect the blurred edges. Expand the sampled world by the
    // same amount so cropping those pixels cannot magnify the visible field.
    viewScale = FIELD_VIEW_SCALE * rect.height / Math.max(1, stage.height)
    const width = Math.round(Math.min(960, Math.max(480, rect.width * .5)))
    const height = Math.max(240, Math.round(width * rect.height / Math.max(1, rect.width)))
    if (element.width !== width || element.height !== height) { element.width = width; element.height = height; if (fallback) { fallback.width = width; fallback.height = height } }
    gl?.viewport(0, 0, width, height)
    if (sample && sampleContext) {
      sample.width = 192; sample.height = Math.max(72, Math.round(192 * height / width))
      sampleImage = sampleContext.createImageData(sample.width, sample.height)
    }
  }
  const draw = (now: number) => {
    frame = 0
    if (disposed || document.hidden) return
    if (now + .25 < nextFrameAt) { frame = requestAnimationFrame(draw); return }
    nextFrameAt = Math.max(nextFrameAt + frameInterval, now)
    const dt = Math.min(.15, (now - (last || now - 33)) / 1000); last = now
    if (moving) phase += dt * FLOW_SPEED
    transition = moving ? Math.min(1, transition + dt / 2.4) : 1
    const mix = transition * transition * (3 - 2 * transition)
    const state = foldMotion(phase, viewScale)
    if (gl && program && uniforms) {
      gl.uniform4fv(uniforms.motion, state)
      gl.uniform1f(uniforms.aspect, element.width / element.height); gl.uniform1f(uniforms.blend, mix)
      gl.uniform1i(uniforms.surface, 0); gl.uniform1i(uniforms.oldSurface, 1)
      gl.uniform2f(uniforms.surfaceStrength, current.surface ? current.surface.strength ?? 1 : 0, previous.surface ? previous.surface.strength ?? 1 : 0)
      gl.uniform4fv(uniforms.colors, currentPacked); gl.uniform4fv(uniforms.oldColors, previousPacked); gl.drawArrays(gl.TRIANGLES, 0, 6)
    } else if (ctx && fallback && sample && sampleContext && sampleImage) {
      paintArtworkField(sampleImage, element.width / element.height, state, currentPacked, previousPacked, mix, current.surface, previous.surface)
      sampleContext.putImageData(sampleImage, 0, 0)
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(sample, 0, 0, fallback.width, fallback.height)
    }
    if (moving || transition < 1) frame = requestAnimationFrame(draw)
  }
  const refresh = () => { if (!frame && !disposed) frame = requestAnimationFrame(draw) }
  const observer = new ResizeObserver(() => { resize(); refresh() })
  observer.observe(element.parentElement!); resize(); refresh()
  const visibility = () => {
    if (document.hidden) { cancelAnimationFrame(frame); frame = 0 }
    else { last = performance.now(); nextFrameAt = last; refresh() }
  }
  document.addEventListener('visibilitychange', visibility)
  return {
    palette(value: CoverPalette) {
      // Blend from the currently displayed mixture if another cover arrives early.
      const mix = transition * transition * (3 - 2 * transition)
      previous = { colors: current.colors.map((color, i) => color.map((v, c) => v * mix + previous.colors[i][c] * (1 - mix))), weights: current.weights.map((v, i) => v * mix + previous.weights[i] * (1 - mix)), surface: blendArtworkSurface(current.surface, previous.surface, mix) }
      // Continue the same trajectory across songs instead of restarting the
      // geometry while the old cover is still fading out.
      current = value; transition = 0
      currentPacked = packed(current); previousPacked = packed(previous); refresh()
      upload(0, current.surface); upload(1, previous.surface)
    },
    moving(value: boolean) { moving = value; last = performance.now(); nextFrameAt = last; refresh() },
    frameRate(value: number) { frameInterval = 1000 / (program ? Math.max(30, Math.min(120, value)) : 30); nextFrameAt = performance.now(); refresh() },
    dispose() {
      disposed = true; cancelAnimationFrame(frame); observer.disconnect(); fallback?.remove(); element.style.removeProperty('display')
      document.removeEventListener('visibilitychange', visibility)
      if (gl) { shaders.forEach(shader => gl.deleteShader(shader)); textures.forEach(texture => gl.deleteTexture(texture)); if (program) gl.deleteProgram(program); if (buffer) gl.deleteBuffer(buffer) }
    },
  }
}
