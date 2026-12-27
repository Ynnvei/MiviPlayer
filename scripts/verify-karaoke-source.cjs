const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const sourcePage = require('../electron/karaoke/source-page.cjs');
async function main() {
  const server = http.createServer((_q, s) => s.end('<!doctype html><title>MiviPlayer synthetic karaoke source</title>'));
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mivi-karaoke-selftab-'));
  let context; const packets = [];
  try {
    context = await chromium.launchPersistentContext(profile, { channel: 'msedge', headless: true, ignoreDefaultArgs: ['--mute-audio'], args: ['--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required'] });
    const page = context.pages()[0]; await page.goto(url);
    await page.exposeBinding('__miviKaraokeInput', (_origin, data) => { packets.push(data); });
    await page.evaluate(async () => { const c = window.toneContext = new AudioContext(); const o = c.createOscillator(), g = c.createGain(); g.gain.value = .008; o.frequency.value = 440; o.connect(g); g.connect(c.destination); o.start(); await c.resume(); });
    const session = await context.newCDPSession(page), token = 'self-tab-test';
    const response = await session.send('Runtime.evaluate', { expression: `(${sourcePage.toString()})(${JSON.stringify({action:'start',token})})`, awaitPromise: true, userGesture: true, returnByValue: true });
    if (response.exceptionDetails) throw Error(JSON.stringify(response.exceptionDetails));
    await page.waitForTimeout(600);
    let peak = 0;
    for (const p of packets) if (p.pcm) { const b=Buffer.from(p.pcm,'base64');for(let i=0;i<b.length;i+=4)peak=Math.max(peak,Math.abs(b.readFloatLE(i))); }
    assert.ok(peak>.001); assert.equal(response.result.value.suppressLocalAudioPlayback,true);
    await page.evaluate(sourcePage,{action:'reset',token,epoch:2,playing:false}); const before=packets.length;await page.waitForTimeout(250);assert.equal(packets.length,before);
    await page.evaluate(sourcePage,{action:'reset',token,epoch:3,playing:true});await page.waitForTimeout(250);assert.ok(packets.some(x=>x.epoch===3));
    const tracks=await page.evaluate(()=>{window.capturedTracks=window.__miviKaraokeSource.stream.getTracks();return capturedTracks.map(t=>({kind:t.kind,settings:t.getSettings()}));});
    await page.evaluate(sourcePage,{action:'stop',token});
    const after=await page.evaluate(()=>({ended:capturedTracks.every(t=>t.readyState==='ended'),sourceRunning:toneContext.state==='running',captureRemoved:!window.__miviKaraokeSource}));assert.ok(after.ended&&after.sourceRunning&&after.captureRemoved);
    const result={passed:true,kind:'isolated self-tab synthetic audio, no account',capture:response.result.value,packets:packets.length,peak,tracks,after};
    fs.mkdirSync(path.resolve('docs/verification'),{recursive:true});fs.writeFileSync(path.resolve('docs/verification/karaoke-self-tab.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
  } finally { await context?.close();await new Promise(r=>server.close(r));if(path.dirname(profile)===fs.realpathSync(os.tmpdir())&&path.basename(profile).startsWith('mivi-karaoke-selftab-'))await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100}); }
}
main().catch(e=>{console.error(e);process.exitCode=1});
