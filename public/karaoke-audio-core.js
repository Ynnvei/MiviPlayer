// Shared deterministic audio-thread core, also used by offline continuity checks.
class MiviKaraokeAudioCore {
  constructor(rate = 44100) { this.rate = rate; this.capacity = 131072; this.mask = this.capacity - 1; this.reset(); }
  reset() {
    this.streams ||= Array.from({ length: 4 }, () => new Float32Array(this.capacity)); this.weights ||= new Float32Array(this.capacity);
    for(const stream of this.streams)stream.fill(0);this.weights.fill(0);
    this.read = 0; this.write = 0; this.safeEnd = 0; this.segments = []; this.started = false; this.wait = 3072;
    this.underruns = 0; this.limited = 0; this.peak = 0; this.rendered = 0; this.fade = 0; this.last = [0,0]; this.starved = false;
  }
  push(packet) {
    const arrays = [packet.left, packet.right, packet.originalLeft, packet.originalRight];
    const length = arrays[0]?.length, overlap = packet.overlap;
    if (length !== 8192 || overlap !== 2048 || arrays.some(a => a?.length !== length || !a.every(Number.isFinite)) || !Number.isFinite(packet.position)) throw Error('Invalid accompaniment packet');
    if (this.write + length - this.read >= this.capacity) throw Error('Accompaniment queue overflow');
    const at = this.write, first = !this.segments.length && this.read === 0;
    for (let i = 0; i < length; i++) {
      const entrance = i < overlap && !first ? .5 - .5 * Math.cos(Math.PI * i / overlap) : 1;
      const exit = i >= length - overlap ? .5 + .5 * Math.cos(Math.PI * (i - length + overlap) / overlap) : 1;
      const weight = Math.min(entrance, exit), index = (at + i) & this.mask;
      this.weights[index] += weight;
      for (let ch = 0; ch < 4; ch++) this.streams[ch][index] += arrays[ch][i] * weight;
    }
    this.segments.push({ sample: at, position: packet.position }); this.write += length - overlap; this.safeEnd = this.write;
  }
  static protect(value) {
    const magnitude = Math.abs(value);
    return magnitude <= .92 ? value : Math.sign(value) * (.92 + .06 * Math.tanh((magnitude - .92) / .06));
  }
  render(output, voices = [0], masters = [1]) {
    const count = output[0].length;
    if (!this.started && this.safeEnd - this.read >= 4096) this.started = true;
    for (let i = 0; i < count; i++) {
      const voice = Math.max(0,Math.min(1,voices.length === 1 ? voices[0] : voices[i])), master = Math.max(0,Math.min(1,masters.length === 1 ? masters[0] : masters[i]));
      if (!this.started || this.wait > 0) { if (this.started) this.wait--; output[0][i] = output[1][i] = 0; continue; }
      if (this.read >= this.safeEnd) {
        if (!this.starved) { this.underruns++; this.starved = true; }
        this.fade = Math.max(0,this.fade - 1 / 441);
        for (let ch=0;ch<2;ch++)output[ch][i]=this.last[ch]*this.fade*master;
        continue;
      }
      this.starved = false; this.fade = Math.min(1,this.fade + 1 / 441);
      const index = this.read & this.mask, weight = Math.max(1e-9,this.weights[index]);
      for (let ch = 0; ch < 2; ch++) {
        const instrumental = this.streams[ch][index] / weight, original = this.streams[ch + 2][index] / weight;
        const mixed = instrumental + voice * (original - instrumental);
        if (Math.abs(mixed) > .92) this.limited++;
        const protectedSample = MiviKaraokeAudioCore.protect(mixed); this.last[ch] = protectedSample;
        const sample = protectedSample * this.fade * master; output[ch][i] = sample; this.peak = Math.max(this.peak,Math.abs(sample));
      }
      this.weights[index] = 0; for (const channel of this.streams) channel[index] = 0;
      this.read++; this.rendered++;
    }
    while (this.segments.length > 1 && this.segments[1].sample <= this.read) this.segments.shift();
    const segment = this.segments[0];
    return { position: segment ? segment.position + Math.max(0,this.read-segment.sample)/this.rate : null, queuedFrames: this.safeEnd-this.read, underruns: this.underruns, limitedSamples:this.limited, peak:this.peak, renderedFrames:this.rendered };
  }
}
globalThis.MiviKaraokeAudioCore = MiviKaraokeAudioCore;
if (typeof module !== 'undefined') module.exports = { MiviKaraokeAudioCore };
