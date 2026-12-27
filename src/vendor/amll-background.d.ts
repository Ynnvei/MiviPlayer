export type AmlNativeRenderer = {
  setRenderScale(scale: number): void
  setAlbum(image: HTMLImageElement): Promise<void>
  render(time: number, delta: number, immediate: boolean, motionDelta: number): void
  dispose(): void
}
export function createAmlRenderer(canvas: HTMLCanvasElement, style: 'mesh' | 'pixi'): AmlNativeRenderer
