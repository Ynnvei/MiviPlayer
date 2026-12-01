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
uniform vec4 motion[3];
uniform float aspect;
uniform float blend;
uniform vec4 colors[6];
uniform vec4 oldColors[6];
uniform sampler2D surfaceMap;
uniform sampler2D oldSurfaceMap;
uniform vec2 surfaceStrength;
vec2 mirrored(vec2 p) { return 1. - abs(mod(p, 2.) - 1.); }
vec3 field(bool old) {
  vec2 p = (uv - .5) * vec2(aspect, 1.) * 2. * motion[2].w;
  // Both bends share one continuous S-shaped flow. Motion is bounded: the
  // sheet rolls out, returns and breathes instead of orbiting a centre.
  p = mat2(motion[0].x, -motion[0].y, motion[0].y, motion[0].x) * p;
  float bend = 2.65 * p.y + motion[0].w;
  float spine = motion[0].z * sin(bend) + motion[1].x;
  float width = .72 + .12 * cos(motion[1].y + p.y * 1.3);
  vec2 flow = vec2((p.x - spine) / width, p.y);
  flow.y += motion[1].z + .18 * sin(flow.x * 1.1 - motion[1].w);
  flow = mat2(motion[2].x, -motion[2].y, motion[2].y, motion[2].x) * flow;
  vec4 dominant = old ? oldColors[0] : colors[0];
  for (int i = 1; i < 6; i++) {
    vec4 swatch = old ? oldColors[i] : colors[i];
    if (swatch.a > dominant.a) dominant = swatch;
  }
  float scores[6];
  float backdrop = log(.001), maximum = backdrop;
  for (int i = 0; i < 6; i++) {
    float n = float(i);
    // Three long neighbouring folds, with two colour regions travelling
    // along each fold. Their centres never revolve around the viewport.
    float lane = mod(n, 3.) - 1.;
    float along = i < 3 ? 0. : 3.14159265;
    float across = flow.x - lane * 1.40;
    across += .12 * sin(flow.y * 2. + motion[2].z + lane);
    vec4 swatch = old ? oldColors[i] : colors[i];
    across /= .56 + .74 * sqrt(swatch.a);
    scores[i] = -across * across * 1.35 + 1.65 * cos(flow.y * 1.35 + along + lane * .45) + .95 * log(max(swatch.a, .0001));
    maximum = max(maximum, scores[i]);
  }
  // Overlapping colour fields form broad continuous transitions. This blend
  // happens before material shading, rather than flattening it with CSS blur.
  float influence = exp((backdrop - maximum) * 1.20);
  vec3 color = dominant.rgb * influence; float sum = influence;
  for (int i = 0; i < 6; i++) {
    vec4 swatch = old ? oldColors[i] : colors[i];
    float weight = exp((scores[i] - maximum) * 1.20);
    color += swatch.rgb * weight; sum += weight;
  }
  color /= sum;
  // Keep the full cover's tonal range present during advection; large colour
  // motion must not move the whole material map into one plain image corner.
  vec2 materialFlow = flow - vec2(motion[2].y, motion[2].x) * motion[1].z * .75;
  vec2 sourceUV = mirrored(vec2(.5 + materialFlow.x * .28, .5 - materialFlow.y * .35));
  vec2 underUV = mirrored(vec2(.5 + materialFlow.y * .16, .5 + materialFlow.x * .22));
  vec3 textureColor = old ? texture2D(oldSurfaceMap, sourceUV).rgb : texture2D(surfaceMap, sourceUV).rgb;
  vec3 undertone = old ? texture2D(oldSurfaceMap, underUV).rgb : texture2D(surfaceMap, underUV).rgb;
  textureColor = mix(textureColor, undertone, .28);
  float strength = old ? surfaceStrength.y : surfaceStrength.x;
  float high = max(color.r, max(color.g, color.b));
  float sourceLight = max(textureColor.r, max(textureColor.g, textureColor.b));
  float sourceStrength = strength * smoothstep(.01, .10, sourceLight);
  float material = .64 * sourceStrength * smoothstep(.01, .12, high);
  vec3 hue = color - dot(color, vec3(1. / 3.));
  vec3 textureHue = textureColor - dot(textureColor, vec3(1. / 3.));
  float alignment = clamp(dot(hue, textureHue) / max(.001, sqrt(dot(hue, hue) * dot(textureHue, textureHue))), 0., 1.);
  float tint = material * (.45 + .55 * alignment * alignment);
  // Keep a fold's hue when the source detail belongs to another colour.
  float detail = .65 * dot(textureColor, color) / max(.02, dot(color, color));
  float shade = min(.96 / max(.001, high), 1. + sourceStrength * (-.28 + .56 * smoothstep(0., 1., detail)));
  return mix(color * shade, textureColor, tint);
}
void main() {
  vec3 color = field(false);
  if (blend < .999) color = mix(field(true), color, blend);
  color *= 1. - .10 * dot(uv - .5, uv - .5);
  gl_FragColor = vec4(color, 1.);
}`
const neutral: CoverPalette = { colors: Array.from({ length: 6 }, () => [.16, .18, .22]), weights: Array(6).fill(.4) }
// Interleave light/dark and accent roles across the folds, never around a circle.
const order = [1, 0, 4, 3, 2, 5]
const packed = (palette: CoverPalette) => new Float32Array(order.flatMap(i => [...palette.colors[i], palette.weights[i]]))
// Keep the relaxed tempo; returning bends, width and colour advection have
// independent cycles. Cover transitions do not accelerate the motion clock.
const FLOW_SPEED = 1.2

export function createArtworkFlow(element: HTMLCanvasElement, moving: boolean) {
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
  let current = neutral, previous = neutral, frame = 0, last = 0, phase = 0, transition = 1, disposed = false, viewScale = FIELD_VIEW_SCALE
  let currentPacked = packed(current), previousPacked = packed(previous)
  const uniforms = gl && program ? { motion: gl.getUniformLocation(program, 'motion[0]'), aspect: gl.getUniformLocation(program, 'aspect'), blend: gl.getUniformLocation(program, 'blend'), colors: gl.getUniformLocation(program, 'colors[0]'), oldColors: gl.getUniformLocation(program, 'oldColors[0]'), surface: gl.getUniformLocation(program, 'surfaceMap'), oldSurface: gl.getUniformLocation(program, 'oldSurfaceMap'), surfaceStrength: gl.getUniformLocation(program, 'surfaceStrength') } : null
  const textures: WebGLTexture[] = []
  const upload = (unit: number, surface?: CoverSurface) => {
    if (!gl || !program) return
    gl.activeTexture(gl.TEXTURE0 + unit)
    if (!textures[unit]) textures[unit] = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, textures[unit])
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SURFACE_SIZE, SURFACE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, surface?.data || new Uint8Array(SURFACE_SIZE * SURFACE_SIZE * 4))
  }
  upload(0); upload(1)
  const sample = ctx ? document.createElement('canvas') : null
  const sampleContext = sample?.getContext('2d', { alpha: false })
  let sampleImage: ImageData | undefined
  const resize = () => {
    const rect = element.parentElement!.getBoundingClientRect()
    const stage = element.parentElement!.classList.contains('artwork-background') ? element.parentElement!.parentElement!.getBoundingClientRect() : rect
    // Extra pixels protect the blurred edges. Expand the sampled world by the
    // same amount so cropping those pixels cannot magnify the visible folds.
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
    if (now - last < 32) { frame = requestAnimationFrame(draw); return }
    const dt = Math.min(.15, (now - (last || now - 33)) / 1000); last = now
    if (moving) phase += dt * FLOW_SPEED
    transition = moving ? Math.min(1, transition + dt / 1.05) : 1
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
    else { last = performance.now(); refresh() }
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
    moving(value: boolean) { moving = value; last = performance.now(); refresh() },
    dispose() {
      disposed = true; cancelAnimationFrame(frame); observer.disconnect(); fallback?.remove(); element.style.removeProperty('display')
      document.removeEventListener('visibilitychange', visibility)
      if (gl) { shaders.forEach(shader => gl.deleteShader(shader)); textures.forEach(texture => gl.deleteTexture(texture)); if (program) gl.deleteProgram(program); if (buffer) gl.deleteBuffer(buffer) }
    },
  }
}
