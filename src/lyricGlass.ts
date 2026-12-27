export function moveLyricGlassLight(element: HTMLElement, clientX: number, clientY: number) {
  const box = element.getBoundingClientRect()
  const percentage = (point: number, start: number, size: number) => `${Math.max(0, Math.min(100, (point - start) / size * 100))}%`
  element.style.setProperty('--glass-light-x', percentage(clientX, box.x, box.width))
  element.style.setProperty('--glass-light-y', percentage(clientY, box.y, box.height))
}
