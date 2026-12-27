const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const createKaraoke = require('../electron/karaoke/controller.cjs');
const { CONFIG } = require('../electron/karaoke/separator.cjs');
const delay = () => new Promise(r => setImmediate(r));
function fixture({ delayedCapture = false, delayedProcess = false, unauthorized = false, airplay = false, processingMs = 10 } = {}) {
  const workers = [], captures = [], audio = [], states = [], cancelled = [];
  let releaseCapture, releaseProcess;
  const status = { authorized: !unauthorized, item: { id: '1', kind: 'song' }, playing: true, position: 40 };
  const fork = () => {
    const w = new EventEmitter(); w.killed = false; w.kill = () => { w.killed = true; w.emit('exit'); };
    w.postMessage = m => {
      if (m.action === 'init') setImmediate(() => w.emit('message', { id: m.id, config: CONFIG }));
      else {
        const reply = () => w.emit('message', { id: m.id, left: new Float32Array(CONFIG.frames).fill(.1), right: new Float32Array(CONFIG.frames).fill(.1), processingMs });
        if (delayedProcess) releaseProcess = reply; else setImmediate(reply);
      }
    }; workers.push(w); return w;
  };
  const c = createKaraoke({ fork, status: async () => status, airplayActive: () => airplay, cancelCapture: async token => { cancelled.push(token); },
    capture: async (token, receive) => {
      const capture = { token, receive, stopped: false, resets: [], stop: async () => { capture.stopped = true; }, reset: async (epoch, playing) => { capture.resets.push({ epoch, playing }); } }; captures.push(capture);
      if (delayedCapture) await new Promise(resolve => { releaseCapture = resolve; }); return capture;
    }, audio: p => audio.push(p), changed: s => states.push(s),
  });
  const feed = (count = 16, epoch = c.snapshot().epoch, position = 40) => {
    const capture = captures.at(-1), floats = new Float32Array(8192).fill(.1), pcm = Buffer.from(floats.buffer).toString('base64');
    for (let i=0;i<count;i++) capture.receive({ token: capture.token, epoch, pcm, position: position + i*4096/44100 });
  };
  return { c, workers, captures, audio, states, status, cancelled, feed, releaseCapture: () => releaseCapture(), releaseProcess: () => releaseProcess() };
}
test('karaoke status is lazy; normal startup does not create capture, inference or audio', async () => {
  const f=fixture();assert.equal((await f.c.handle('status')).data.phase,'idle');assert.equal(f.workers.length,0);assert.equal(f.captures.length,0);await f.c.close();
});
test('no authorization and AirPlay reject before allocating audio resources', async () => {
  for(const options of [{unauthorized:true},{airplay:true}]){const f=fixture(options);const reply=await f.c.handle('start');assert.equal(reply.data.phase,'error');assert.equal(f.workers.length,0);assert.equal(f.captures.length,0);await f.c.close();}
});
test('a microphone start emits only current processed accompaniment and stop restores its source', async () => {
  const f=fixture();await f.c.handle('start');f.feed(4);await delay();await delay();assert.equal(f.audio.length,1);assert.equal(f.audio[0].left.length,CONFIG.stride);assert.equal(f.audio[0].originalLeft.length,CONFIG.stride);assert.equal(f.audio[0].position,40);const token=f.c.snapshot().token;
  await f.c.handle('stop',{token});assert.equal(f.c.snapshot().phase,'idle');assert.equal(f.captures[0].stopped,true);assert.equal(f.workers[0].killed,true);assert.ok(f.cancelled.includes(token));await f.c.close();
});
test('a late capture completion after cancellation is released rather than reactivated', async () => {
  const f=fixture({delayedCapture:true});const starting=f.c.handle('start');while(!f.captures.length)await delay();const token=f.c.snapshot().token;await f.c.handle('stop',{token});f.releaseCapture();await starting;await delay();assert.equal(f.captures[0].stopped,true);assert.equal(f.c.snapshot().phase,'idle');await f.c.close();
});
test('old stop does not release a newly started microphone session', async () => {
  const f=fixture();await f.c.handle('start');const old=f.c.snapshot().token;await f.c.handle('start');const current=f.c.snapshot().token;await f.c.handle('stop',{token:old});assert.equal(f.c.snapshot().token,current);assert.equal(f.captures[1].stopped,false);await f.c.close();
});
test('seek and pause drop in-flight old audio, reset input epochs and resume at actual song time', async () => {
  const f=fixture({delayedProcess:true});await f.c.handle('start');f.feed(4);const old=f.c.snapshot().epoch;const operation=f.c.beforePlayback();f.status.position=100;await f.c.afterPlayback(operation,f.status);f.releaseProcess();await delay();assert.equal(f.audio.length,0);assert.ok(f.c.snapshot().epoch>old);
  f.feed(3,old);await delay();assert.equal(f.audio.length,0);assert.equal(f.captures[0].resets.at(-1).playing,true);
  const pause=f.c.beforePlayback();f.status.playing=false;await f.c.afterPlayback(pause,f.status);f.feed(16);await delay();assert.equal(f.audio.length,0);assert.equal(f.c.snapshot().phase,'paused');await f.c.close();
});
test('a failed renderer output or ended source releases capture and returns a visible error', async () => {
  for(const endSource of [false,true]){const f=fixture();await f.c.handle('start');const token=f.c.snapshot().token;if(endSource)f.captures[0].receive({token,ended:true});else await f.c.handle('output-error',{token});await delay();assert.equal(f.c.snapshot().phase,'error');assert.equal(f.captures[0].stopped,true);assert.equal(f.workers[0].killed,true);await f.c.close();}
});
test('malformed and stale PCM never enters the model', async () => {
  const f=fixture();await f.c.handle('start');const source=f.captures[0];source.receive({token:source.token,epoch:0,pcm:'x'});source.receive({token:'other',epoch:0,pcm:Buffer.from(new Float32Array(8192).buffer).toString('base64')});await delay();assert.equal(f.audio.length,0);assert.equal(f.c.snapshot().phase,'buffering');await f.c.close();
});
test('one GPU warm-up block is allowed while sustained overload restores the original', async () => {
  const f=fixture({processingMs:1100});await f.c.handle('start');f.feed(4);await delay();await delay();assert.equal(f.audio.length,1);assert.equal(f.c.snapshot().phase,'active');
  f.feed(1);await delay();await delay();f.feed(2);await delay();await delay();assert.equal(f.c.snapshot().phase,'error');assert.equal(f.captures[0].stopped,true);await f.c.close();
});
test('fullscreen model preparation captures no sound and is reused by the microphone start',async()=>{
  const f=fixture();await f.c.handle('prepare');assert.equal(f.workers.length,1);assert.equal(f.captures.length,0);assert.equal(f.c.snapshot().token,'');await f.c.handle('start');assert.equal(f.workers.length,1);assert.equal(f.captures.length,1);await f.c.close();
});
test('leaving fullscreen releases preparation while stale stop still cannot touch an active model',async()=>{
  const f=fixture();await f.c.handle('prepare');await f.c.handle('unprepare');assert.equal(f.workers[0].killed,true);assert.equal(f.captures.length,0);await f.c.handle('start');await f.c.handle('unprepare');assert.equal(f.workers[1].killed,false);await f.c.close();
});
test('original/accompaniment modes keep the same capture, worker and audio epoch',async()=>{
  const f=fixture();await f.c.handle('start');f.feed(4);await delay();await delay();const {token,epoch}=f.c.snapshot();
  for(let revision=1;revision<=12;revision++){const enabled=revision%2===0;await f.c.handle('mode',{token,enabled,revision});assert.equal(f.c.snapshot().enabled,enabled);assert.equal(f.c.snapshot().epoch,epoch);assert.equal(f.c.snapshot().token,token)}
  assert.equal(f.captures.length,1);assert.equal(f.captures[0].stopped,false);assert.equal(f.workers.length,1);assert.equal(f.workers[0].killed,false);
  await f.c.handle('mode',{token,enabled:false,revision:3});assert.equal(f.c.snapshot().enabled,true);
  await f.c.handle('stop',{token});assert.equal(f.captures[0].stopped,true);await f.c.close();
});
test('steady AI processing updates diagnostics without publishing whole-interface state for every block',async()=>{
  const f=fixture();try{
    await f.c.handle('start');f.feed(4);await delay();await delay();
    const before=f.states.length;
    for(let index=0;index<8;index++){f.feed(2);await delay();await delay()}
    assert.ok(f.audio.length>8);assert.equal(f.states.length,before);
    assert.equal(f.c.snapshot().processingMs,10);
  }finally{await f.c.close()}
});
test('seek rejects pre-jump capture even when the SDK acknowledgment still reports its old position',async()=>{
  const f=fixture();try{
    await f.c.handle('start');const token=f.c.snapshot().token;
    const operation=f.c.beforePlayback('command',{operation:'seek',value:100});
    await f.c.afterPlayback(operation,f.status);
    f.c.observe(f.status); // Old SDK status must not start another reset.
    const epoch=f.c.snapshot().epoch;
    f.feed(4,epoch,40);await delay();await delay();assert.equal(f.audio.length,0);
    f.feed(4,epoch,100);await delay();await delay();
    assert.equal(f.audio.length,1);assert.equal(f.audio[0].position,100);assert.equal(f.c.snapshot().token,token);
  }finally{await f.c.close()}
});
test('an older playback completion cannot reopen or flush a newer seek',async()=>{
  const f=fixture();try{
    await f.c.handle('start');const old=f.c.beforePlayback('command',{operation:'seek',value:80});
    const latest=f.c.beforePlayback('command',{operation:'seek',value:120});
    await f.c.afterPlayback(latest,{...f.status,position:120});const epoch=f.c.snapshot().epoch;
    await f.c.afterPlayback(old,{...f.status,position:80});assert.equal(f.c.snapshot().epoch,epoch);
    f.feed(4,epoch,120);await delay();await delay();assert.equal(f.audio[0].position,120);
  }finally{await f.c.close()}
});
