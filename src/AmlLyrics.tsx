import { useLayoutEffect, useMemo, useRef } from 'react'
import type { Lyric } from './types'
import type { Props } from './playerTypes'
import { DomLyricPlayer, Duration, LayoutAlignAnchor, LayoutReason, spring, type LyricLine, type LyricLineMouseEvent } from '@applemusic-like-lyrics/core'
import './vendor/amll-lyrics.css'
import './amll-lyrics.css'

class LyricRowSpring extends spring.Spring {
  clickDelay?: ReturnType<typeof Duration.fromMillis>

  override setTargetPosition(position: number, delay?: ReturnType<typeof Duration.fromMillis>) {
    super.setTargetPosition(position, this.clickDelay ?? delay)
  }
}

class AmlLyricPlayer extends DomLyricPlayer {
  private selectingLine = false
  private selectedRow: { index: number; time: number; elapsed: number; updatedAt: number } | undefined
  private clearFocusTimer: ReturnType<typeof setTimeout> | undefined
  private readonly hasWordTiming: boolean

  constructor(private readonly wordCues: ReadonlyArray<Lyric[] | undefined>) {
    super()
    this.hasWordTiming = wordCues.some(Boolean)
  }

  protected override get isNonDynamic() {
    return super.isNonDynamic && !this.hasWordTiming
  }

  protected override buildLyricGroups() {
    super.buildLyricGroups()
    this.selectedRow = undefined
    this.currentLyricGroups.forEach((group, index) => {
      group.posY = new LyricRowSpring(group.posY.getCurrentPosition())
      group.getElement().dataset.wordTimed = String(!!this.wordCues[index])
    })
  }

  alignSelectedLine(time: number, index: number) {
    if (this.scrollState.isAutoAlignSuspended || this.clearFocusTimer !== undefined) {
      clearTimeout(this.clearFocusTimer)
      this.clearFocusTimer = setTimeout(() => {
        this.clearFocusTimer = undefined
        this.calcLayout(LayoutReason.ConfigChange)
      }, 750)
    }
    this.resetScroll()
    this.selectingLine = true
    this.selectedRow = this.getEnableSpring() ? { index, time, elapsed: 0, updatedAt: performance.now() } : undefined
    try {
      this.setCurrentTime(time, true)
    } finally {
      this.selectingLine = false
    }
  }

  setReadings(readings?: string[]) {
    this.currentLyricGroups.forEach((group, index) => {
      const reading = readings?.[index] || ''
      const row = group.getElement()
      const line = group.mainLine
      if (line) line.getLine().romanLyric = reading
      const text = line?.getElement().querySelector<HTMLElement>('[data-amll-role=romanization]')
      if (text && text.textContent !== reading) text.textContent = reading
      if (reading) row.setAttribute('aria-description', reading)
      else row.removeAttribute('aria-description')
    })
  }

  syncWordAnimations(time: number) {
    // Correct small playback-clock drift without interrupting AMLL's animations.
    for (const index of this.timelineController.getSnapshot().highlightedGroups) {
      if (!this.wordCues[index]) continue
      const line = this.currentLyricGroups[index]?.mainLine
      if (!line) continue
      const animations = line.getElement().getAnimations({ subtree: true }).filter(animation =>
        animation.playState === 'running' && animation.playbackRate > 0 &&
        (animation.id.startsWith('fade-word-') || animation.id === 'float-word' || animation.id.startsWith('emphasize-word-')))
      const maskTime = animations.find(animation => animation.id.startsWith('fade-word-'))?.currentTime
      if (typeof maskTime !== 'number') continue
      const error = time - line.getLine().startTime - maskTime
      const rate = Math.abs(error) < 8 ? 1 : 1 + Math.max(-.2, Math.min(.2, error / 380))
      for (const animation of animations) {
        if (Math.abs(rate - animation.playbackRate) >= .01) animation.updatePlaybackRate(rate)
      }
    }
  }

  override calcLayout(reason: Parameters<DomLyricPlayer['calcLayout']>[0]) {
    const browsing = this.scrollState.isAutoAlignSuspended
    const keepLinesClear = browsing || this.clearFocusTimer !== undefined
    this.hidePassedLines = !keepLinesClear
    this.enableBlur = !keepLinesClear
    const selection = this.selectedRow
    const elapsed = selection?.elapsed ?? Infinity
    const differentSeek = reason === LayoutReason.Seek && !this.selectingLine && selection
      && Math.abs(this.getCurrentTime() - selection.time) > 850
    if (elapsed >= 210 || browsing || differentSeek) this.selectedRow = undefined
    if (this.selectedRow) {
      // Send each native spring its own delay. Keep that delay relative to
      // the original click when playback or row measurements update again.
      const { index: selectedIndex } = this.selectedRow
      this.currentLyricGroups.forEach((group, index) => {
        const delay = Math.max(0, Math.min(210, Math.abs(index - selectedIndex) * 70) - elapsed)
        ;(group.posY as LyricRowSpring).clickDelay = Duration.fromMillis(delay)
      })
      try {
        super.calcLayout(reason)
      } finally {
        for (const { posY } of this.currentLyricGroups) (posY as LyricRowSpring).clickDelay = undefined
      }
    } else super.calcLayout(reason)
    this.getElement().toggleAttribute('data-browsing', browsing)
  }

  override update(delta = 0) {
    const selection = this.selectedRow
    if (!selection) {
      super.update(delta)
      return
    }
    const now = performance.now()
    const step = Math.min(delta, Math.max(0, now - selection.updatedAt))
    selection.updatedAt = now
    super.update(step)
    selection.elapsed += step
  }

  override dispose() {
    clearTimeout(this.clearFocusTimer)
    super.dispose()
  }
}

function bindLyricPress(element: HTMLElement) {
  const events = new AbortController()
  const springs = new Map<HTMLElement, InstanceType<typeof spring.Spring>>()
  let pressed: { pointerId: number; text: HTMLElement } | undefined
  const release = (event?: PointerEvent) => {
    if (!pressed || (event && pressed.pointerId !== event.pointerId)) return
    const solver = springs.get(pressed.text)
    pressed = undefined
    solver?.updateParams({ stiffness: 370, damping: 18 })
    solver?.setTargetPosition(1)
  }

  element.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || !(event.target instanceof Element)) return
    const text = event.target.closest('[role=button]')?.querySelector<HTMLElement>(':scope > .FmKaba_lyricLine')
    if (!text) return
    release()
    const solver = springs.get(text) ?? new spring.Spring(1)
    solver.updateParams({ stiffness: 460, damping: 34 })
    solver.setTargetPosition(.965)
    pressed = { pointerId: event.pointerId, text }
    springs.set(text, solver)
  }, { capture: true, signal: events.signal })
  window.addEventListener('pointerup', release, { capture: true, signal: events.signal })
  window.addEventListener('pointercancel', release, { capture: true, signal: events.signal })
  window.addEventListener('blur', () => release(), { signal: events.signal })

  return {
    tick(delta: number) {
      const duration = Duration.fromMillis(delta)
      for (const [text, solver] of springs) {
        if (!solver.arrived()) solver.update(duration)
        if (!text.isConnected || (pressed?.text !== text && solver.arrived())) {
          springs.delete(text)
          text.style.removeProperty('scale')
        } else {
          const scale = solver.getCurrentPosition().toFixed(5)
          if (text.style.scale !== scale) text.style.scale = scale
        }
      }
    },
    dispose() {
      events.abort()
      for (const text of springs.keys()) text.style.removeProperty('scale')
    },
  }
}

export default function AmlLyrics({ p, visible, motion, align, wordCues, romanization }: { p: Props; visible: boolean; motion: boolean; align: number; wordCues: ReadonlyArray<Lyric[] | undefined>; romanization?: string[] }) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(p)
  latest.current = p
  const { track, player } = p
  const ipad = p.prefs.playerLayout === 'ipad'
  const highlight = wordCues.some(Boolean)
  const lines = useMemo(() => (track.lyrics || []).map((line, index): LyricLine => ({
      words: (wordCues[index] ?? [line]).map(part => ({
        word: part.text, startTime: Math.round(part.start * 1000), endTime: Math.round(part.end * 1000),
      })),
      startTime: Math.round(line.start * 1000), endTime: Math.round(line.end * 1000),
      translatedLyric: '', romanLyric: '', isBG: false, isDuet: false,
    })), [track.lyrics, wordCues])
  const engine = useRef<AmlLyricPlayer | null>(null)
  useLayoutEffect(() => {
    if (!visible || !host.current) return
    const core = new AmlLyricPlayer(wordCues)
    engine.current = core
    host.current.append(core.getElement())
    const time = () => {
      const { player, prefs } = latest.current
      const position = player.readPosition?.() ?? player.clock?.getSnapshot() ?? player.position
      return Math.max(0, Math.round((position + prefs.lyricOffset) * 1000))
    }
    core.setAlignPosition(align)
    core.setAlignAnchor(LayoutAlignAnchor.Center)
    core.setWordFadeWidth(.5)
    core.setEnableSpring(motion)
    core.setEnableScale(false)
    core.setEnableAutoSeekDetection(true)
    core.setOptimizeOptions({resetLineTimestamps:false})
    let previous = time()
    core.setLyricLines(lines, previous)
    core.update()
    const press = ipad && motion ? bindLyricPress(core.getElement()) : undefined
    let selected: { index: number; target: number; expires: number } | undefined
    let clickIntent = 0
    const syncTime = (current: number) => {
      if (current === previous) return
      if (selected && performance.now() > selected.expires) selected = undefined
      if (selected && Math.abs(current - selected.target) <= 150) {
        const { index } = selected
        selected = undefined
        core.alignSelectedLine(current, index)
      } else core.setCurrentTime(current)
      previous = current
    }
    const select = async (index: number) => {
      const { player, prefs, track, seekOptimistic } = latest.current
      const line = track.lyrics?.[index]
      if (!line) return
      const normalize = (text: string) => text.normalize('NFKC').replace(/[\s\p{Cf}\p{P}\p{S}]/gu, '').toLowerCase()
      const occurrence = track.lyrics!.slice(0, index).filter(other => normalize(other.text) === normalize(line.text)).length
      const revision = ++clickIntent
      const resume = !player.playing
      const target = Math.max(0, line.start - prefs.lyricOffset)
      const selection = { index, target: Math.max(0, target + prefs.lyricOffset) * 1000, expires: performance.now() + 4000 }
      selected = selection
      const seek = player.seek(target, { text: line.text, occurrence })
      if (seekOptimistic !== false) {
        previous = selection.target
        core.alignSelectedLine(previous, index)
        core.update(0)
        selected = undefined
      }
      const ok = await seek
      if (ok === false && selected === selection) selected = undefined
      if (ok !== false && revision === clickIntent && engine.current === core && resume && !latest.current.player.playing) player.setPlaying(true)
    }
    const clicked = (event: Event) => { void select((event as LyricLineMouseEvent).lineIndex) }
    core.addEventListener('line-click', clicked)
    core.currentLyricGroups.forEach((group,index) => {
      const el = group.getElement()
      el.setAttribute('role','button')
      el.setAttribute('aria-label', track.lyrics?.[index]?.text || '')
      el.tabIndex = 0
      el.onkeydown = event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) void select(index)
        }
      }
    })
    let frame = 0, last = performance.now(), nextFrameAt = last, nextWordSync = last
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      if (document.hidden || now + .5 < nextFrameAt) return
      nextFrameAt = Math.max(nextFrameAt + 1000 / (latest.current.frameRate || 60), now)
      const dt = Math.min(100, now - last)
      const current = time()
      syncTime(current)
      core.update(dt)
      if (highlight && latest.current.player.readPosition && core.getIsPlaying() && now >= nextWordSync) {
        core.syncWordAnimations(current)
        nextWordSync = now + 150
      }
      press?.tick(dt)
      last = now
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      press?.dispose()
      core.removeEventListener('line-click', clicked)
      engine.current = null
      core.dispose()
    }
  }, [lines, visible, motion, align, ipad, highlight, wordCues])
  useLayoutEffect(() => {
    const core = engine.current
    if (!core) return
    if (player.playing && !player.buffering) core.resume()
    else core.pause()
  }, [player.playing, player.buffering, lines, visible, motion, align, ipad])
  useLayoutEffect(() => { engine.current?.setReadings(romanization) }, [romanization, lines, visible, motion, align, ipad])
  useLayoutEffect(() => {
    const footer = engine.current?.getBottomLineElement()
    if (!footer) return
    const content = track.songCredits?.length ? track.songCredits.join('\n') : track.artist
    if (footer.textContent !== content) footer.textContent = content
    footer.onclick = p.onArtist || null
  }, [track.songCredits, track.artist, p.onArtist, lines, visible, motion, align, ipad])
  return <div className="reference-lyrics amll-lyrics" data-highlight={highlight} aria-label="滚动歌词" inert={!visible} aria-hidden={!visible}>
    <div ref={host} className="amll-lyrics-engine"/>
    {(!ipad || !highlight) && <button className="reference-follow" onClick={() => {
      const core = engine.current
      if (!core) return
      core.resetScroll()
      core.calcLayout(LayoutReason.DiscreteScroll)
    }}>回到当前歌词</button>}
  </div>
}
