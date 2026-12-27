const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { CONFIG } = require('./separator.cjs');
const MESSAGES = {
  'karaoke-restart-required': '当前播放服务来自旧版本。请退出并重新打开 MiviPlayer 后使用 K 歌，登录资料会保留。',
  'karaoke-capture-unavailable': '当前 Apple Music 音频无法用于 K 歌，已恢复原声。',
  'karaoke-model-invalid': 'K 歌模型文件不完整，请重新安装此版本。',
  'karaoke-overloaded': '当前设备无法及时处理伴奏，已停止 K 歌并恢复原声。',
  'karaoke-no-audio': '未收到可处理的歌曲音频，已恢复原声。请确认当前歌曲可以正常播放。',
  'karaoke-unavailable': 'K 歌服务暂时不可用，已恢复原声。',
  'karaoke-airplay': '请先切回本机输出，再开启 K 歌伴奏。',
  'sign-in-required': '请先连接 Apple Music 并播放歌曲，再开启 K 歌。',
};
class PCMQueue {
  constructor(prefix) { this.chunks = [new Float32Array(prefix)]; this.offset = 0; this.length = prefix; }
  push(data) { this.chunks.push(data); this.length += data.length; }
  block(length) { const out = new Float32Array(length); let at = 0, index = 0, offset = this.offset; while (at < length && index < this.chunks.length) { const c = this.chunks[index++], count = Math.min(c.length - offset, length - at); out.set(c.subarray(offset, offset + count), at); at += count; offset = 0; } return out; }
  discard(count) { count = Math.min(count, this.length); this.length -= count; while (count && this.chunks.length) { const n = Math.min(count, this.chunks[0].length - this.offset); this.offset += n; count -= n; if (this.offset === this.chunks[0].length) { this.chunks.shift(); this.offset = 0; } } }
}
module.exports = function createKaraoke({ fork, status, capture, cancelCapture, changed = () => {}, audio = () => {}, airplayActive = () => false, now = () => performance.now() }) {
  let active, warm, preparing, warmRevision=0, revision = 0, closed = false;
  let state = { phase: 'idle', token: '', epoch: 0, error: '', position: 0, processingMs: 0, enabled:false, modeRevision:0 };
  const snapshot = () => ({ ...state });
  const publish = value => {
    const previous = state; state = { ...state, ...value };
    // Keep current diagnostics in status(), without invalidating the whole
    // renderer for every processed audio block.
    if (!closed && ['phase','token','epoch','error','enabled','modeRevision'].some(key => previous[key] !== state[key])) changed(snapshot());
  };
  function request(resource, action, payload = {}) {
    return new Promise((resolve, reject) => {
      if (resource.disposed) return reject(Error('karaoke-cancelled'));
      const id = ++resource.sequence;
      const timer = setTimeout(() => { resource.pending.delete(id); reject(Error('karaoke-overloaded')); }, action === 'init' ? 30000 : 4000);
      resource.pending.set(id, { resolve, reject, timer });
      try { resource.worker.postMessage({ id, action, ...payload }); } catch { clearTimeout(timer); resource.pending.delete(id); reject(Error('karaoke-unavailable')); }
    });
  }
  async function dispose(resource) {
    if (!resource || resource.disposed) return;
    resource.disposed = true; clearInterval(resource.health);
    for (const pending of resource.pending.values()) { clearTimeout(pending.timer); pending.reject(Error('karaoke-cancelled')); } resource.pending.clear();
    try { resource.worker?.kill(); } catch {}
    await Promise.allSettled([Promise.resolve().then(() => resource.source?.stop()), Promise.resolve().then(() => cancelCapture(resource.token))]);
  }
  function initialize(resource) {
    resource.worker = fork(path.join(__dirname, 'worker.cjs'), [], { serviceName: 'MiviPlayer Karaoke', stdio: 'ignore' });
    resource.worker.on('message', m => { const p = resource.pending.get(m.id); if (!p) return; resource.pending.delete(m.id); clearTimeout(p.timer); m.error ? p.reject(Error(m.error)) : p.resolve(m); });
    resource.worker.once('exit', () => { if (warm===resource)warm=undefined;if (active===resource&&!resource.disposed) void fail(resource, 'karaoke-unavailable'); });
    resource.modelTask = request(resource, 'init').then(reply=>{resource.config=reply.config;resource.ready=true;return reply});
    return resource.modelTask;
  }
  async function releaseWarm() { warmRevision++;const previous=warm;warm=undefined;await dispose(previous); }
  async function prepare() {
    if(closed||active||warm||preparing||airplayActive())return snapshot();
    const ticket=revision,heat=warmRevision;
    preparing=(async()=>{
      const current=await status();if(closed||active||warm||ticket!==revision||heat!==warmRevision||!current.authorized||!current.item)return;
      const resource={token:randomUUID(),pending:new Map(),sequence:0,disposed:false};warm=resource;
      try{await initialize(resource)}catch{if(warm===resource)warm=undefined;if(active===resource)await fail(resource,'karaoke-unavailable');else await dispose(resource)}
    })().finally(()=>{preparing=null});await preparing;return snapshot();
  }
  async function stop(error = '') {
    revision++;
    const previous = active; active = undefined;
    publish({ phase: error ? 'error' : 'idle', token: '', epoch: 0, error, processingMs: 0, enabled:false, modeRevision:0 });
    await dispose(previous); return snapshot();
  }
  async function fail(resource, code) {
    if (active !== resource || resource.disposed) return;
    resource.timings.failure={code,queuedFrames:resource.left?.length||0,slowBlocks:resource.slowBlocks||0};publish({timings:resource.timings});
    await stop(MESSAGES[code] || MESSAGES['karaoke-unavailable']);
  }
  function clear(resource, position, playing) {
    resource.epoch++; resource.position = position; resource.gated = true;
    resource.left = new PCMQueue(resource.config.trim); resource.right = new PCMQueue(resource.config.trim); resource.consumed = 0;
    resource.nonSilent = 0; resource.received = 0; resource.basePosition = null;
    resource.slowBlocks = 0;
    publish({ epoch: resource.epoch, phase: playing ? 'buffering' : 'paused', position, processingMs: 0 });
  }
  async function reset(resource, position, playing, seekTarget = null) {
    if (active !== resource || resource.disposed || !resource.config) return;
    clear(resource, position, playing); const epoch = resource.epoch;
    resource.seekTarget = seekTarget; resource.lastAudio = now();
    try { await resource.source?.reset(epoch, playing); }
    catch(error) { if(active===resource&&!resource.disposed&&resource.epoch===epoch)throw error; return; }
    if (active === resource && resource.epoch === epoch) resource.gated = !playing;
  }
  async function pump(resource) {
    if (!resource.ready || resource.processing || resource.gated || resource.disposed || active !== resource) return;
    resource.processing = true;
    try {
      const c = resource.config, step = c.stride - c.overlap;
      while (active === resource && !resource.gated && !resource.disposed && resource.left.length >= c.frames) {
        const epoch = resource.epoch, position = (resource.basePosition ?? resource.position) + resource.consumed / c.sampleRate;
        const left = resource.left.block(c.frames), right = resource.right.block(c.frames);
        resource.left.discard(step); resource.right.discard(step); resource.consumed += step;
        resource.timings.firstRequestMs ??= now()-resource.startedAt;
        const result = await request(resource, 'process', { left, right });
        resource.timings.firstProcessingMs ??= result.processingMs;
        if (active !== resource || resource.disposed || resource.epoch !== epoch || resource.gated) continue;
        resource.slowBlocks = result.processingMs > step / c.sampleRate * 1000 ? (resource.slowBlocks || 0) + 1 : 0;
        // A first GPU dispatch can be slower while kernels initialize. Bound
        // the actual queue and reject sustained overload, not one warm-up block.
        if (resource.slowBlocks >= 3) throw Error('karaoke-overloaded');
        if (result.left?.length !== c.frames || result.right?.length !== c.frames) throw Error('karaoke-unavailable');
        audio({ token: resource.token, epoch, sampleRate: c.sampleRate, overlap: c.overlap, position, left: result.left.slice(c.trim, c.trim + c.stride), right: result.right.slice(c.trim, c.trim + c.stride), originalLeft: left.slice(c.trim, c.trim + c.stride), originalRight: right.slice(c.trim, c.trim + c.stride) });
        resource.timings.firstAudioMs ??= now()-resource.startedAt;
        publish({ phase: 'active', processingMs: Math.round(result.processingMs), timings:resource.timings });
      }
    } catch (e) { if (!resource.disposed) await fail(resource, e.message); }
    finally { resource.processing = false; }
  }
  function receive(resource, input) {
    if (active !== resource || resource.disposed || input?.token !== resource.token) return;
    if (input.ended) { void fail(resource, input.reason || 'karaoke-capture-unavailable'); return; }
    if (!resource.config || resource.gated || input.epoch !== resource.epoch || typeof input.pcm !== 'string' || ![21848,43692].includes(input.pcm.length)) return;
    if (resource.seekTarget !== null && resource.seekTarget !== undefined) {
      if (!Number.isFinite(input.position) || Math.abs(input.position - resource.seekTarget) > 1) return;
      resource.seekTarget = null;
      resource.anchor = { position: input.position, at: now() };
    }
    const bytes = Buffer.from(input.pcm, 'base64'); if (![16384,32768].includes(bytes.length)) return;
    const copy = Uint8Array.from(bytes), all = new Float32Array(copy.buffer);
    if (all.some(x => !Number.isFinite(x) || Math.abs(x) > 16)) { void fail(resource, 'karaoke-unavailable'); return; }
    const samples = all.length / 2, left = all.slice(0, samples), right = all.slice(samples);
    if (resource.basePosition === null) resource.basePosition = Number.isFinite(input.position) ? input.position : resource.position;
    resource.received += samples;
    if (all.some(x => Math.abs(x) > 1e-6)) resource.nonSilent++;
    if (!resource.nonSilent && resource.received > 8 * resource.config.sampleRate) { void fail(resource, 'karaoke-no-audio'); return; }
    resource.lastAudio = now(); resource.left.push(left); resource.right.push(right);
    resource.timings.firstInputMs ??= now()-resource.startedAt;
    if (resource.left.length > resource.config.frames * 2) { void fail(resource, 'karaoke-overloaded'); return; }
    void pump(resource);
  }
  async function start() {
    const previous = active, ticket = ++revision;
    if (closed) throw Error('karaoke-unavailable');
    const cached=warm;warm=undefined;
    const resource = Object.assign(cached||{}, { token: cached?.token||randomUUID(), epoch: 0, disposed: false, pending: cached?.pending||new Map(), sequence: cached?.sequence||0, lastAudio: now(), position: 0, gated: false, basePosition: null, received: 0, nonSilent: 0, consumed: 0,startedAt:now(),timings:{} });
    active = resource; publish({ phase: 'loading', token: resource.token, epoch: 0, error: '', position: 0, enabled:true, modeRevision:0 });
    const current = () => !closed && active === resource && revision === ticket && !resource.disposed;
    try {
      await dispose(previous);
      if (!current()) return snapshot();
      if (airplayActive()) throw Error('karaoke-airplay');
      const state = await status();
      if (!current()) return snapshot();
      if (!state.authorized || !state.item || state.item.kind === 'station') throw Error('sign-in-required');
      resource.item = state.item.id; resource.position = state.position || 0; resource.playing = !!state.playing; resource.gated = !state.playing;
      resource.anchor = { position: resource.position, at: now() };
      resource.config = CONFIG;
      resource.left = new PCMQueue(resource.config.trim); resource.right = new PCMQueue(resource.config.trim);
      const initializing = (cached?resource.modelTask:initialize(resource)).then(reply=>{resource.timings.modelReadyMs=now()-resource.startedAt;resource.timings.prepared=!!cached;return reply});
      const capturing = capture(resource.token, input => receive(resource, input)).then(async source => { resource.source = source;resource.timings.sourceReadyMs=now()-resource.startedAt;resource.timings.source=source.timings; if (!current()) await source.stop(); return source; });
      const [initialized] = await Promise.all([initializing, capturing]);
      resource.config = initialized.config; resource.ready = true;
      if (!current()) { await resource.source.stop(); return snapshot(); }
      await resource.source.reset(resource.epoch, resource.playing);
      resource.lastAudio = now();
      resource.health = setInterval(() => { if (active === resource && resource.playing && !resource.gated && now() - resource.lastAudio > 6000) void fail(resource, 'karaoke-no-audio'); }, 1000);
      publish({ phase: resource.playing ? 'buffering' : 'paused', position: resource.position });
      void pump(resource);
      return snapshot();
    } catch (e) { if (current()) await fail(resource, e.message); else await dispose(resource); return snapshot(); }
  }
  function observe(next) {
    const r = active; if (!r || !r.config || !r.source || r.control || !next || r.disposed) return;
    if (!next.authorized || !next.item) { void stop(); return; }
    if (next.buffering) return;
    const position = next.position || 0, playing = !!next.playing;
    if (r.seekTarget != null && next.item.id === r.item && playing === r.playing) return;
    const predicted = r.anchor.position + (r.playing ? (now() - r.anchor.at) / 1000 : 0);
    const jump = next.item.id !== r.item || playing !== r.playing || Math.abs(position - predicted) > 2.5;
    r.item = next.item.id; r.playing = playing; r.anchor = { position, at: now() };
    if (jump) void reset(r, position, playing).catch(() => fail(r, 'karaoke-capture-unavailable'));
  }
  return {
    snapshot,
    async handle(action, payload) {
      if (action === 'status') return { ok: true, data: snapshot() };
      if (action === 'mode') {
        if(!active||payload?.token!==active.token||typeof payload.enabled!=='boolean'||!Number.isSafeInteger(payload.revision)||payload.revision<1)return {ok:false,error:{code:'karaoke-unavailable',message:MESSAGES['karaoke-unavailable']}};
        if(payload.revision>state.modeRevision)publish({enabled:payload.enabled,modeRevision:payload.revision});
        return {ok:true,data:snapshot()};
      }
      if (action === 'prepare') return { ok:true,data:await prepare() };
      if (action === 'unprepare') { await releaseWarm();return {ok:true,data:snapshot()} };
      if (action === 'stop') {
        if (typeof payload?.token === 'string' && active?.token !== payload.token) return { ok: true, data: snapshot() };
        const stopped = await stop(); await releaseWarm(); return { ok: true, data: stopped };
      }
      if (action === 'output-error') { if (payload?.token === active?.token) await fail(active, 'karaoke-overloaded'); return { ok: true, data: snapshot() }; }
      if (action !== 'start' || closed) return { ok: false, error: { code: 'karaoke-unavailable', message: MESSAGES['karaoke-unavailable'] } };
      return { ok: true, data: await start() };
    },
    observe,
    beforePlayback(action, payload) {
      const r = active; if (!r?.config || r.disposed) return null;
      const operation = randomUUID(), seekTarget = action === 'command' && payload?.operation === 'seek' && Number.isFinite(payload.value) ? payload.value : null;
      r.control = operation; clear(r, seekTarget ?? r.position, seekTarget !== null && r.playing);
      return { resource: r, operation, seekTarget, resumeAfterBuffering: action === 'play' || ['play','next','previous'].includes(payload?.operation) || (seekTarget !== null && r.playing) };
    },
    async afterPlayback(operation, snapshot) {
      const r = active; if (!operation || r !== operation.resource || r.control !== operation.operation || r.disposed) return;
      const epoch=r.epoch;let next;
      try{next=snapshot||await status()}catch{return fail(r,'karaoke-capture-unavailable')}
      if(active!==r||r.disposed||r.epoch!==epoch||r.control!==operation.operation)return;
      if (!next.authorized || !next.item) return stop();
      const target = snapshot && operation.seekTarget != null ? operation.seekTarget : null;
      const position = target ?? (next.position || 0);
      r.item = next.item.id; r.playing = next.buffering ? operation.resumeAfterBuffering : !!next.playing; r.anchor = { position, at: now() };
      try { await reset(r, position, r.playing, target); }
      catch { if(active===r&&r.control===operation.operation)await fail(r,'karaoke-capture-unavailable'); }
      finally { if(r.control===operation.operation)r.control=null; }
    },
    stop,
    async close() { closed = true; await Promise.allSettled([stop(),releaseWarm()]); },
  };
};
module.exports.PCMQueue = PCMQueue;
