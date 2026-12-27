// AMLL native drawing functions, hosted by MiviPlayer's shared monotonic clock.
// See UPSTREAM.json and LICENSE for the pinned source and AGPL-3.0-only terms.
import { MeshGradientRenderer } from './src/bg-render/mesh-renderer/index.ts'
import { PixiRenderer } from './src/bg-render/pixi-renderer.ts'
// Static uniform synchronization for strict CSP: this replaces Pixi's runtime
// Function generation, without adding unsafe-eval to the application policy.
import '@pixi/unsafe-eval'

export function createAmlRenderer(canvas: HTMLCanvasElement, style: 'mesh' | 'pixi') {
  const native: any = style === 'pixi' ? new PixiRenderer(canvas) : new MeshGradientRenderer(canvas)
  native.pause()
  // Scheduling belongs to the host. Keep the upstream material, geometry,
  // filters and drawing functions; do not run a second animation clock.
  if (style === 'mesh') native.requestTick = () => {}
  else native.app.ticker.autoStart = false
  let disposed = false
  return {
    setRenderScale(scale: number) { native.setRenderScale(scale) },
    async setAlbum(image: HTMLImageElement) {
      if (disposed) return
      await native.setAlbum(image)
      if (!disposed) native.pause()
    },
    render(time: number, delta: number, immediate: boolean, motionDelta: number) {
      if (disposed) return
      if (style === 'mesh') {
        if (native.contextLost) return
        if (immediate && native.meshStates.length) {
          const older = native.meshStates.splice(0, native.meshStates.length - 1)
          for (const state of older) { state.mesh.dispose(); state.texture.dispose() }
          native.meshStates[0].alpha = 1.1
        }
        native.onRedraw(time, delta)
      } else {
        if (immediate) {
          for (const container of native.lastContainer) {
            native.app.stage.removeChild(container)
            container.destroy({ children: true })
          }
          native.lastContainer.clear()
          if (native.curContainer) native.curContainer.alpha = 1
        }
        native.onTick(motionDelta * .70 * 60 / 1000, delta * 60 / 1000)
        native.app.render()
      }
    },
    dispose() { if (!disposed) { disposed = true; native.dispose() } },
  }
}
