export function handlePlaybackSpace(event: KeyboardEvent, toggle: () => void) {
  if (event.code !== 'Space' || event.defaultPrevented || event.isComposing ||
      event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=slider], [role=dialog]')) return
  if (target?.closest(':is(button, summary, [role=button]):focus-visible') &&
      !target.closest('.song-entry, .reference-lyrics, .reference-transport, .bar-transport, .ipad-transport')) return

  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat) toggle()
}
