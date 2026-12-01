export type ClockSource = { id: string; title: string; artist?: string; position: number; duration: number; status: string; rate?: number; capturedAt?: number }
const identity = (source: ClockSource) => `${source.id}|${source.artist || ''}|${source.title}`

// Keep a continuous local clock between native samples. Small backwards
// corrections are quantization/jitter; deliberate seeks still move both ways.
export class MediaClock {
  private key = ''
  private position = 0
  private anchor = 0
  private playing = false
  private duration = 0
  private rate = 1
  private native = 0
  private sampleAt = -Infinity
  private sequence = 0
  private pending: { token: number; target: number; started: number; confirmed: boolean; optimistic: boolean } | null = null

  read(now: number) {
    const time = this.position + (this.playing ? Math.max(0, now - this.anchor) / 1000 * this.rate : 0)
    return Math.max(0, this.duration ? Math.min(time, this.duration) : time)
  }
  accept(source: ClockSource | undefined, now: number, wallNow = Date.now(), requestedAt = now) {
    if (!source) { this.key = ''; this.position = 0; this.anchor = now; this.playing = false; this.pending = null; return }
    const key = identity(source)
    const stamp = source.capturedAt ?? requestedAt
    if (key === this.key && stamp < this.sampleAt) return
    const age = source.capturedAt ? Math.max(0, Math.min(3, (wallNow - source.capturedAt) / 1000)) : 0
    const playing = source.status === 'Playing', rate = source.rate ?? 1
    const raw = Math.max(0, source.position + (playing ? age * rate : 0))
    const current = this.read(now)
    const changed = key !== this.key
    this.sampleAt = stamp; this.native = raw
    this.duration = source.duration; this.rate = rate
    if (changed) this.pending = null
    if (this.pending?.optimistic) {
      const expected = this.pending.target + (playing ? (now - this.pending.started) / 1000 * rate : 0)
      if (this.pending.confirmed && Math.abs(raw - expected) <= 1.2 && now - this.pending.started > 80) this.pending = null
      else if (now - this.pending.started < 6500) { this.playing = playing; return }
      else this.pending = null
    }
    const delta = raw - current
    // A new song and real backwards seeks must be applied immediately. Small
    // native corrections must never take the current lyric back over a boundary.
    const next = !changed && playing && this.playing && delta > -1.35 && delta < .65
      ? Math.max(current, current + delta * .2) : raw
    this.key = key; this.position = next; this.anchor = now; this.playing = playing
  }
  beginSeek(target: number, now: number, optimistic = true) {
    const token = ++this.sequence
    const value = Math.max(0, this.duration ? Math.min(target, this.duration) : target)
    if (optimistic) { this.position = value; this.anchor = now }
    this.pending = { token, target: value, started: now, confirmed: false, optimistic }
    return token
  }
  finishSeek(token: number, ok: boolean, position: number | undefined, now: number) {
    if (this.pending?.token !== token) return false
    if (!ok) {
      if (this.pending.optimistic) { this.position = this.native; this.anchor = now }
      this.pending = null; return true
    }
    this.pending.confirmed = true
    if (!this.pending.optimistic && position === undefined) position = this.pending.target
    this.pending.optimistic = true
    if (position !== undefined && Number.isFinite(position)) {
      const current = this.read(now)
      if (this.playing && Math.abs(position - current) < 1.35) position = Math.max(position, current)
      this.position = position; this.anchor = now
      this.pending.target = position; this.pending.started = now
    }
    return true
  }
}
