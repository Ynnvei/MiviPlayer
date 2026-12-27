const FFT = require('fft.js');

// Mixed-radix transform: MDX models commonly use 6144/7680 sample windows.
// The power-of-two factor uses fft.js; the small odd factor is combined here.
class Transform {
  constructor(n) {
    let m = n; while (m % 2 === 0) m /= 2;
    this.n = n; this.r = m; this.m = n / m;
    if (m > 15 || this.m < 2) throw Error('Unsupported transform size');
    this.fft = new FFT(this.m);
    this.input = new Float64Array(2 * this.m);
    this.output = new Float64Array(2 * this.m);
    this.parts = new Float64Array(2 * n);
    this.real = new Float64Array(n); this.imag = new Float64Array(n);
    this.cos = new Float64Array(n * m); this.sin = new Float64Array(n * m);
    for (let k = 0; k < n; k++) for (let j = 0; j < m; j++) {
      this.cos[k * m + j] = Math.cos(-2 * Math.PI * j * k / n);
      this.sin[k * m + j] = Math.sin(-2 * Math.PI * j * k / n);
    }
  }
  run(real, imag, inverse = false) {
    const { n, r, m, fft, input, output, parts, cos, sin } = this;
    for (let j = 0; j < r; j++) {
      for (let t = 0; t < m; t++) { input[2 * t] = real[t * r + j]; input[2 * t + 1] = (imag?.[t * r + j] || 0) * (inverse ? -1 : 1); }
      fft.transform(output, input); parts.set(output, 2 * j * m);
    }
    const re = this.real, im = this.imag;
    for (let k = 0; k < n; k++) {
      let a = 0, b = 0;
      for (let j = 0; j < r; j++) {
        const p = 2 * (j * m + k % m), q = k * r + j;
        a += parts[p] * cos[q] - parts[p + 1] * sin[q];
        b += parts[p] * sin[q] + parts[p + 1] * cos[q];
      }
      re[k] = inverse ? a / n : a; im[k] = inverse ? -b / n : b;
    }
    return { real: re, imag: im };
  }
}

class Spectral {
  constructor({ nfft, hop, dimF, dimT }) {
    if (!Number.isInteger(nfft) || nfft % 2 || nfft < 1024 || nfft > 16384 || !Number.isInteger(hop) || hop < 1 || hop > nfft || !Number.isInteger(dimF) || dimF < 4 || ![32, 64, 128, 256, 512].includes(dimT) || dimF > nfft / 2 + 1) throw Error('Invalid spectral configuration');
    Object.assign(this, { nfft, hop, dimF, dimT });
    this.length = hop * (dimT - 1); this.trim = nfft / 2;
    this.fft = new Transform(nfft);
    this.window = Float64Array.from({ length: nfft }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / nfft));
  }
  stft(channels, zeroLow = true) {
    const { nfft, hop, dimF, dimT, window, length } = this;
    if (channels.length !== 2 || channels.some(c => c.length !== length)) throw Error('Invalid stereo block');
    const result = new Float32Array(4 * dimF * dimT);
    const frame = new Float64Array(nfft);
    for (let ch = 0; ch < 2; ch++) for (let t = 0; t < dimT; t++) {
      for (let i = 0; i < nfft; i++) {
        let p = t * hop + i - nfft / 2;
        // torch.stft(center=True, pad_mode='reflect') convention.
        if (p < 0) p = -p;
        else if (p >= length) p = 2 * length - 2 - p;
        frame[i] = channels[ch][p] * window[i];
      }
      const spectrum = this.fft.run(frame);
      for (let f = zeroLow ? 3 : 0; f < dimF; f++) {
        result[(2 * ch * dimF + f) * dimT + t] = spectrum.real[f];
        result[((2 * ch + 1) * dimF + f) * dimT + t] = spectrum.imag[f];
      }
    }
    return result;
  }
  istft(spectrum, region) {
    const { nfft, hop, dimF, dimT, window, length } = this;
    if (spectrum.length !== 4 * dimF * dimT) throw Error('Unexpected model output size');
    const norm = new Float64Array(length + nfft), sums = [new Float64Array(length + nfft), new Float64Array(length + nfft)];
    const real = new Float64Array(nfft), imag = new Float64Array(nfft);
    const start = region?.start ?? 0, end = region?.end ?? length;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > length || start >= end) throw Error('Invalid reconstruction region');
    for (let t = 0; t < dimT; t++) {
      if (t * hop + nfft <= start + nfft / 2 || t * hop >= end + nfft / 2) continue;
      for (let i = 0; i < nfft; i++) norm[t * hop + i] += window[i] ** 2;
      for (let ch = 0; ch < 2; ch++) {
        real.fill(0); imag.fill(0);
        for (let f = 0; f < dimF; f++) {
          real[f] = spectrum[(2 * ch * dimF + f) * dimT + t]; imag[f] = spectrum[((2 * ch + 1) * dimF + f) * dimT + t];
          if (f > 0 && f < nfft / 2) { real[nfft - f] = real[f]; imag[nfft - f] = -imag[f]; }
        }
        const frame = this.fft.run(real, imag, true).real;
        for (let i = 0; i < nfft; i++) sums[ch][t * hop + i] += frame[i] * window[i];
      }
    }
    return sums.map(sum => { const out=new Float32Array(length);for(let i=start;i<end;i++)out[i]=sum[i+nfft/2]/Math.max(1e-12,norm[i+nfft/2]);return out; });
  }
}
module.exports = { Transform, Spectral };
