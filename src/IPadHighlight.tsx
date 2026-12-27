import { useLayoutEffect, useMemo, useRef } from 'react'
import type { Lyric } from './types'
import type { Props } from './playerTypes'
import { DomLyricPlayer, Duration, LayoutAlignAnchor, LayoutReason, spring, type LyricLine, type LyricLineMouseEvent } from '@applemusic-like-lyrics/core'
import './vendor/amll-lyrics.css'
import { ttmlRole } from './ttmlLyrics'

type Cue = { text: string; start: number; end: number }
const seconds = (s: string) => s.endsWith('ms') ? parseFloat(s)/1000 : s.split(':').reduce((n,part) => n*60 + parseFloat(part), 0)
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const words = new Intl.Segmenter(undefined, { granularity: 'word' })
const textWeight = (text: string) => Array.from(graphemes.segment(text.trim())).length
const eastAsianText = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

// Match only the supplied original sentence. A mismatched or incomplete
// set of spans must never replace the displayed text or shift its start.
export function readCues(raw: string, absolute: boolean) {
  const result = new Map<number, Cue[]>()
  if (/<(?:tt:)?tt[\s>]/i.test(raw)) {
    const xml = new DOMParser().parseFromString(raw,'application/xml')
    const song = absolute || /music\.apple\.com|itunes:timing\s*=/.test(raw)
    for (const el of [...xml.querySelectorAll('*')]) {
      if (ttmlRole(el).startsWith('x-')) el.remove()
    }
    for (const p of xml.getElementsByTagNameNS('*','p')) {
      const offset = (node: Element) => {
        let t = 0
        for (let parent = node.parentElement; parent && !song; parent = parent.parentElement) t += seconds(parent.getAttribute('begin') || '0')
        return t
      }
      const lineStart = seconds(p.getAttribute('begin') || '0') + offset(p)
      const cues: Cue[] = []
      const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
      let prefix = ''
      while (walk.nextNode()) {
        const text = walk.currentNode.textContent || ''
        const span = walk.currentNode.parentElement?.closest('[begin]')
        if (!span || span === p || !p.contains(span) || !text.trim()) {
          if (cues.length) cues[cues.length-1].text += text
          else prefix += text
          continue
        }
        const base = offset(span), start = base + seconds(span.getAttribute('begin')!)
        const end = span.hasAttribute('end') ? base + seconds(span.getAttribute('end')!) : start + seconds(span.getAttribute('dur') || '0')
        cues.push({ text: prefix + text, start, end })
        prefix = ''
      }
      if (cues.length) result.set(lineStart, cues)
    }
  } else if (raw.includes('<')) {
    const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/)?.[1] || 0)/1000
    for (const row of raw.split(/\r?\n/)) {
      const stamp = row.match(/\[(\d+:\d+(?:\.\d+)?)\]/)
      if (!stamp) continue
      const marks = [...row.matchAll(/<(\d+:\d+(?:\.\d+)?)>([^<]*)/g)]
      const cues = marks.map((m,i) => ({ text: m[2], start: seconds(m[1])-offset, end: marks[i+1] ? seconds(marks[i+1][1])-offset : 0 })).filter(c => c.text)
      if (cues.length) result.set(Math.max(0,seconds(stamp[1])-offset), cues)
    }
  }
  return result
}

function smoothCueRun(run: Cue[]): Cue[] {
  if (run.length < 2) return run
  const start = run[0].start, end = run[run.length - 1].end
  const widths = run.map(cue => textWeight(cue.text))
  const total = widths.reduce((sum, width) => sum + width, 0)
  if (!total) return run
  let used = 0
  const boundaries = run.map((cue, index) => {
    if (!index) return start
    used += widths[index - 1]
    const measured = cue.start
    const even = start + (end - start) * used / total
    // Smooth the sweep without moving the onset of a sung unit far from its cue.
    return measured + Math.max(-.10, Math.min(.10, (even - measured) * .35))
  })
  return run.map((cue, index) => ({ text: cue.text, start: boundaries[index], end: boundaries[index + 1] ?? end }))
}

function distributeCueTime(units: string[], start: number, end: number): Cue[] {
  const widths = units.map(textWeight)
  const total = widths.reduce((sum, width) => sum + width, 0) || 1
  const duration = end - start
  let used = 0
  return units.map((text, index) => {
    const onset = start + duration * used / total
    // AMLL lays out spaces as text nodes without a moving mask. Giving them
    // time would stop the sweep between every pair of words.
    used += widths[index]
    return { text, start: onset, end: start + duration * used / total }
  })
}

function splitEastAsianCue(cue: Cue): Cue[] {
  if (!eastAsianText.test(cue.text)) return [cue]
  const units = Array.from(words.segment(cue.text)).flatMap(({ segment }) =>
    eastAsianText.test(segment) ? Array.from(graphemes.segment(segment), part => part.segment) : [segment])
  if (units.length < 2) return [cue]
  return distributeCueTime(units, cue.start, cue.end)
}

function segments(line: Lyric, cues?: Cue[]): Cue[] {
  if (cues?.length && cues.map(c => c.text).join('').trim() === line.text && cues.every((c,i) => c.start >= line.start-.05 && c.start < line.end && (!i || c.start >= cues[i-1].start))) {
    const timed = cues.map((cue, index) => {
      const start = Math.max(line.start, cue.start)
      const limit = Math.min(line.end, cues[index + 1]?.start ?? line.end)
      return { text: cue.text, start, end: Math.max(start, Math.min(limit, cue.end > cue.start ? cue.end : limit)) }
    })
    // Bridge short timing gaps, but keep the silence between longer phrases.
    const result: Cue[] = []
    let first = 0
    for (let index = 1; index <= timed.length; index++) {
      if (index === timed.length || timed[index].start - timed[index - 1].end > .85) {
        result.push(...smoothCueRun(timed.slice(first, index)))
        first = index
      }
    }
    return result
  }
  const units = Array.from(words.segment(line.text), part => part.segment)
  const span = Math.min(10, Math.max(0, line.end - line.start))
  return distributeCueTime(units, line.start, line.start + span)
}

class TabletRowSpring extends spring.Spring {
  clickDelay?: ReturnType<typeof Duration.fromMillis>

  override setTargetPosition(position: number, delay?: ReturnType<typeof Duration.fromMillis>) {
    super.setTargetPosition(position, this.clickDelay ?? delay)
  }
}

class TabletLyrics extends DomLyricPlayer {
  private selectingLine = false
  private selectedRow: { index: number; time: number; elapsed: number; updatedAt: number } | undefined
  private clearFocusTimer: ReturnType<typeof setTimeout> | undefined

  protected override buildLyricGroups() {
    super.buildLyricGroups()
    this.selectedRow = undefined
    for (const group of this.currentLyricGroups) group.posY = new TabletRowSpring(group.posY.getCurrentPosition())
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

  syncWordAnimations(time: number) {
    // AMLL's Web Animations run on the document clock after a line starts.
    // Correct small drift through playback rate to keep the masks continuous.
    for (const index of this.timelineController.getSnapshot().highlightedGroups) {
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
        ;(group.posY as TabletRowSpring).clickDelay = Duration.fromMillis(delay)
      })
      try {
        super.calcLayout(reason)
      } finally {
        for (const { posY } of this.currentLyricGroups) (posY as TabletRowSpring).clickDelay = undefined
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

export default function AmlLyrics({ p, visible, motion, vertical, romanization }: { p: Props; visible: boolean; motion: boolean; vertical: boolean; romanization?: string[] }) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(p)
  latest.current = p
  const { track, player } = p
  const highlight = p.prefs.ipadHighlight !== false
  const timedLines = useMemo(() => {
    const cues = highlight ? readCues(track.lyricText || '', track.lyricsProvider === 'apple') : undefined
    return (track.lyrics || []).map((line): LyricLine => ({
      // AMLL uses a single word per line to select line-only rendering.
      words: (highlight ? segments(line, cues?.get(line.start)).flatMap(splitEastAsianCue) : [line]).map(part => ({
        word: part.text, startTime: Math.round(part.start * 1000), endTime: Math.round(part.end * 1000),
      })),
      startTime: Math.round(line.start * 1000), endTime: Math.round(line.end * 1000),
      translatedLyric: '', romanLyric: '', isBG: false, isDuet: false,
    }))
  }, [highlight, track.lyrics, track.lyricText, track.lyricsProvider])
  const lines = useMemo(() => romanization ? timedLines.map((line, index) => ({ ...line, romanLyric: romanization[index] || '' })) : timedLines, [timedLines, romanization])
  const engine = useRef<DomLyricPlayer | null>(null)
  useLayoutEffect(() => {
    if (!visible || !host.current) return
    const core = new TabletLyrics()
    engine.current = core
    host.current.append(core.getElement())
    const time = () => {
      const { player, prefs } = latest.current
      const position = player.readPosition?.() ?? player.clock?.getSnapshot() ?? player.position
      return Math.max(0, Math.round((position + prefs.lyricOffset) * 1000))
    }
    core.setAlignPosition(vertical ? .5 : .38)
    core.setAlignAnchor(LayoutAlignAnchor.Center)
    core.setWordFadeWidth(.5)
    core.setEnableSpring(motion)
    core.setEnableScale(false)
    core.setEnableAutoSeekDetection(true)
    core.setOptimizeOptions({resetLineTimestamps:false})
    let previous = time()
    core.setLyricLines(lines, previous)
    core.update()
    const press = motion ? bindLyricPress(core.getElement()) : undefined
    let selected: { index: number; target: number; expires: number } | undefined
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
      const target = Math.max(0, line.start - prefs.lyricOffset)
      const selection = { index, target: Math.max(0, target + prefs.lyricOffset) * 1000, expires: performance.now() + 4000 }
      selected = selection
      const seek = player.seek(target, { text: line.text, occurrence })
      if (seekOptimistic !== false) syncTime(time())
      const ok = await seek
      if (ok === false && selected === selection) selected = undefined
      if (ok !== false && engine.current === core && !latest.current.player.playing) player.setPlaying(true)
    }
    const clicked = (event: Event) => { void select((event as LyricLineMouseEvent).lineIndex) }
    core.addEventListener('line-click', clicked)
    core.currentLyricGroups.forEach((group,index) => {
      const el = group.getElement()
      el.setAttribute('role','button')
      el.setAttribute('aria-label', track.lyrics?.[index]?.text || '')
      if (lines[index]?.romanLyric) el.setAttribute('aria-description', lines[index].romanLyric)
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
  }, [lines, visible, motion, vertical])
  useLayoutEffect(() => {
    const core = engine.current
    if (!core) return
    if (player.playing) core.resume()
    else core.pause()
  }, [player.playing, lines, visible, motion, vertical])
  useLayoutEffect(() => {
    const footer = engine.current?.getBottomLineElement()
    if (!footer) return
    const content = track.songCredits?.length ? track.songCredits.join('\n') : track.artist
    if (footer.textContent !== content) footer.textContent = content
    footer.onclick = p.onArtist || null
  }, [track.songCredits, track.artist, p.onArtist, lines, visible, motion, vertical])
  return <div className="reference-lyrics ipad-amll" data-highlight={highlight} aria-label="滚动歌词" inert={!visible} aria-hidden={!visible}>
    <div ref={host} className="ipad-amll-engine"/>
    {!highlight && <button className="reference-follow" onClick={() => {
      const core = engine.current
      if (!core) return
      core.resetScroll()
      core.calcLayout(LayoutReason.DiscreteScroll)
    }}>回到当前歌词</button>}
  </div>
}
