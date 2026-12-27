// Executed only in the app-owned Apple Music page, on explicit microphone click.
async function sourcePage({ action, token, epoch = 0, binding = '__miviKaraokeInput', playing = true }) {
  const previous = window.__miviKaraokeSource;
  if (action === 'stop') { if (previous?.token === token) await previous.close(); return; }
  if (action === 'reset') { if (previous?.token === token && epoch >= previous.epoch) { previous.epoch = epoch; previous.gated = !playing; previous.partial = 0; previous.node?.port?.postMessage({epoch}); } return; }
  if (action !== 'start' || typeof window[binding] !== 'function') throw Error('karaoke-capture-unavailable');
  if (previous) await previous.close();
  const state = { token, epoch, gated: false, closed: false, pending: 0, partial: 0 };const startedAt=performance.now(),timings={};
  window.__miviKaraokeSource = state;
  let volumeOwner;
  try { const kit = window.MusicKit?.getInstance?.(); if (typeof kit?.volume === 'number') volumeOwner = kit; } catch {}
  volumeOwner ||= [...document.querySelectorAll('audio,video')].find(el => !el.paused && !el.muted);
  const fadeVolume = async (from, to, milliseconds) => {
    if (!volumeOwner) return;
    const generation = state.fadeGeneration = (state.fadeGeneration || 0) + 1;
    const begin = performance.now();
    while (performance.now() - begin < milliseconds) {
      if (state.fadeGeneration !== generation) return;
      const t = Math.min(1, (performance.now() - begin) / milliseconds);
      volumeOwner.volume = from + (to - from) * (.5 - .5 * Math.cos(Math.PI * t));
      await new Promise(resolve => setTimeout(resolve, 12));
    }
    if (state.fadeGeneration === generation) volumeOwner.volume = to;
  };
  state.close = async () => {
    if (state.closing) return state.closing;
    state.closed = true;
    state.closing = (async () => {
    try { state.node?.disconnect(); state.input?.disconnect(); } catch {}
    if (state.node) state.node.onaudioprocess = null;
    state.node?.port?.close();
    const restore = state.restoreVolume ?? volumeOwner?.volume;
    if (volumeOwner && state.stream) volumeOwner.volume = 0;
    state.stream?.getTracks().forEach(t => t.stop());
    await state.context?.close().catch(() => {});
    if (volumeOwner && typeof restore === 'number') await fadeVolume(volumeOwner.volume, restore, 120);
    if (window.__miviKaraokeSource === state) delete window.__miviKaraokeSource;
    })(); return state.closing;
  };
  const deliver = message => window[binding](message).catch(() => {});
  try {
    const preparing = navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser', frameRate: 30 }, audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } }, preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'exclude', surfaceSwitching: 'exclude' }).then(stream=>({stream}),error=>({error}));
    if (volumeOwner) { state.restoreVolume = volumeOwner.volume; await fadeVolume(volumeOwner.volume, 0, 90); }
    timings.fadeMs=performance.now()-startedAt;
    const prepared=await preparing;if(prepared.error)throw prepared.error;state.stream=prepared.stream;
    if (state.closed) { state.stream.getTracks().forEach(t => t.stop()); throw Error('karaoke-cancelled'); }
    timings.captureMs=performance.now()-startedAt;
    const video = state.stream.getVideoTracks()[0], audio = state.stream.getAudioTracks()[0];
    if (!audio || video?.getSettings().displaySurface !== 'browser' || audio.getSettings().suppressLocalAudioPlayback !== true) throw Error('karaoke-capture-unavailable');
    video.enabled = false;
    if (volumeOwner) { volumeOwner.volume = state.restoreVolume; state.restoreVolume = undefined; }
    for (const track of state.stream.getTracks()) track.addEventListener('ended', () => { if (!state.closed) { void state.close(); void deliver({ token, ended: true }); } }, { once: true });
    state.context = new AudioContext({ sampleRate: 44100 });
    await state.context.resume();
    // ScriptProcessor runs only for this small capture bridge; inference runs in
    // a separate utility process. Its output is silence to avoid capturing itself.
    state.input = state.context.createMediaStreamSource(state.stream);
    const send = (left, right, capturedEpoch = state.epoch) => {
      if (state.closed || state.gated || capturedEpoch !== state.epoch) return;
      if (state.pending >= 8) { void state.close(); void deliver({ token, ended: true, reason: 'karaoke-overloaded' }); return; }
      const samples = left.length, data = new Float32Array(samples * 2);
      data.set(left); data.set(right, samples);
      const bytes = new Uint8Array(data.buffer); let binary = '';
      for (let at = 0; at < bytes.length; at += 4096) binary += String.fromCharCode(...bytes.subarray(at, at + 4096));
      const kit = window.MusicKit?.getInstance?.();
      const position = Number(kit?.currentPlaybackTime);
      state.pending++;
      void deliver({ token, epoch: state.epoch, pcm: btoa(binary), position: Number.isFinite(position) ? Math.max(0, position - samples / 44100) : null }).finally(() => { state.pending--; });
    };
    try {
      const code = `class Input extends AudioWorkletProcessor {constructor(){super();this.l=new Float32Array(2048);this.r=new Float32Array(2048);this.n=0;this.epoch=0;this.port.onmessage=({data})=>{if(data.epoch>=this.epoch){this.epoch=data.epoch;this.n=0;}};}process(inputs,outputs){for(const c of outputs[0]||[])c.fill(0);const a=inputs[0];if(!a?.[0])return true;for(let i=0;i<a[0].length;i++){this.l[this.n]=a[0][i];this.r[this.n]=(a[1]||a[0])[i];if(++this.n===2048){this.port.postMessage({left:this.l.buffer,right:this.r.buffer,epoch:this.epoch},[this.l.buffer,this.r.buffer]);this.l=new Float32Array(2048);this.r=new Float32Array(2048);this.n=0;}}return true;}}registerProcessor('mivi-karaoke-input',Input);`;
      const blob = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      try { await state.context.audioWorklet.addModule(blob); } finally { URL.revokeObjectURL(blob); }
      state.node = new AudioWorkletNode(state.context, 'mivi-karaoke-input', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      state.node.port.onmessage = ({data}) => send(new Float32Array(data.left),new Float32Array(data.right),data.epoch);
    } catch {
      // Some official pages forbid blob worklets; retain a bounded native audio bridge.
      state.node = state.context.createScriptProcessor(2048, 2, 2);
      state.node.onaudioprocess = event => { for (let c=0;c<event.outputBuffer.numberOfChannels;c++)event.outputBuffer.getChannelData(c).fill(0); send(event.inputBuffer.getChannelData(0),event.inputBuffer.getChannelData(event.inputBuffer.numberOfChannels>1?1:0)); };
    }
    state.input.connect(state.node); state.node.connect(state.context.destination);
    timings.totalMs=performance.now()-startedAt;
    return { sampleRate: state.context.sampleRate, channels: audio.getSettings().channelCount || 2, suppressLocalAudioPlayback: true,timings };
  } catch (e) { await state.close(); throw Error(['karaoke-cancelled','karaoke-capture-unavailable'].includes(e.message) ? e.message : 'karaoke-capture-unavailable'); }
}
module.exports = sourcePage;
