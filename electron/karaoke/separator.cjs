const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Spectral } = require('./spectral.cjs');
// Retain the full model context, with more history and a shorter future window.
const CONFIG = Object.freeze({ sampleRate: 44100, nfft: 6144, hop: 1024, dimF: 3072, dimT: 64, frames: 64512, trim: 49152, stride: 8192, overlap: 2048, compensate: 1.022 });
const SHA256 = 'acc2c3dd52306cf906417ab77a1faf73d087a8d84c318035eab406e9b5e750ec';
async function createSeparator() {
  const ort = require('onnxruntime-node');
  const model = path.join(__dirname, 'models', 'instrumental.onnx').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  const bytes = fs.readFileSync(model);
  if (bytes.length !== 66759155 || createHash('sha256').update(bytes).digest('hex') !== SHA256) throw Error('karaoke-model-invalid');
  const options = { graphOptimizationLevel: 'all', executionMode: 'sequential', enableMemPattern: false, intraOpNumThreads: 4 };
  let session, provider = 'dml';
  const spectral = new Spectral(CONFIG);
  const loading = ort.InferenceSession.create(bytes, { ...options, executionProviders: ['dml'] });
  // Compile the GPU path before live input reaches the first inference block.
  const probe=Float32Array.from({length:CONFIG.frames},(_,i)=>.08*Math.sin(i*.071+i*i*.0000001));
  const warm = new ort.Tensor('float32', spectral.stft([probe,Float32Array.from(probe,x=>x*.97)]), [1, 4, CONFIG.dimF, CONFIG.dimT]);
  spectral.istft(new Float32Array(4*CONFIG.dimF*CONFIG.dimT),{start:CONFIG.trim,end:CONFIG.trim+CONFIG.stride});
  try { session = await loading; }
  catch { provider = 'cpu'; session = await ort.InferenceSession.create(bytes, { ...options, executionProviders: ['cpu'] }); }
  const warmed = await session.run({ [session.inputNames[0]]: warm }); warm.dispose?.();
  spectral.istft(warmed[session.outputNames[0]].data,{start:CONFIG.trim,end:CONFIG.trim+CONFIG.stride});
  for (const t of Object.values(warmed)) t.dispose?.();
  return {
    config: { ...CONFIG, provider },
    async process(left, right) {
      if (left.length !== CONFIG.frames || right.length !== CONFIG.frames || left.some(x => !Number.isFinite(x)) || right.some(x => !Number.isFinite(x))) throw Error('karaoke-invalid-audio');
      const started = performance.now();
      if (left.every(x => Math.abs(x) < 1e-8) && right.every(x => Math.abs(x) < 1e-8)) return { left: new Float32Array(CONFIG.frames), right: new Float32Array(CONFIG.frames), processingMs: 0 };
      const input = new ort.Tensor('float32', spectral.stft([left, right]), [1, 4, CONFIG.dimF, CONFIG.dimT]);
      const result = await session.run({ [session.inputNames[0]]: input });
      try {
        const output = result[session.outputNames[0]];
        if (!output || output.dims.join(',') !== `1,4,${CONFIG.dimF},${CONFIG.dimT}`) throw Error('karaoke-invalid-audio');
        const audio = spectral.istft(output.data, { start: CONFIG.trim, end: CONFIG.trim + CONFIG.stride });
        for(const channel of audio)for(let i=CONFIG.trim;i<CONFIG.trim+CONFIG.stride;i++)channel[i]*=CONFIG.compensate;
        if (audio.some(c => c.some(x => !Number.isFinite(x)))) throw Error('karaoke-invalid-audio');
        return { left: audio[0], right: audio[1], processingMs: performance.now() - started };
      } finally { input.dispose?.(); for (const tensor of Object.values(result)) tensor.dispose?.(); }
    },
    async close() { await session.release(); },
  };
}
module.exports = { createSeparator, CONFIG };
