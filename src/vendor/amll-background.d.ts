export type AmlNativeRenderer = {
  setRenderScale(scale: number): void
  setAlbum(image: HTMLImageElement): Promise<void>
  render(time: number, delta: number, immediate: boolean): void
  dispose(): void
}
export function createAmlRenderer(canvas: HTMLCanvasElement, style: 'mesh' | 'pixi'): AmlNativeRenderer
