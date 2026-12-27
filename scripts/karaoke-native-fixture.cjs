// Test-only synthetic Apple-session shape. Never loaded by the normal app.
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright-core');
const sourcePage = require('../electron/karaoke/source-page.cjs');
module.exports = async function createFixture({ profile }) {
  if (!process.env.MIVIPLAYER_SMOKE_TEST) throw Error('Isolated smoke profile required');
  const sourceBytes = fs.readFileSync(path.resolve(__dirname, '../experiments/karaoke/.data/samples/original.wav'));
  const server = http.createServer((req,res) => {
    if(req.url==='/tone.wav'){
      const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/),headers={'Content-Type':'audio/wav','Accept-Ranges':'bytes'};
      if(range){const start=Number(range[1]),end=Math.min(Number(range[2]||sourceBytes.length-1),sourceBytes.length-1);if(start>end)return res.writeHead(416).end();return res.writeHead(206,{...headers,'Content-Length':end-start+1,'Content-Range':`bytes ${start}-${end}/${sourceBytes.length}`}).end(sourceBytes.subarray(start,end+1))}
      return res.writeHead(200,{...headers,'Content-Length':sourceBytes.length}).end(sourceBytes);
    }
    res.end('<!doctype html><title>MiviPlayer isolated source</title><audio id="source" loop src="/tone.wav"></audio>');
  });await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const context = await chromium.launchPersistentContext(profile,{channel:'msedge',headless:true,ignoreDefaultArgs:['--mute-audio'],args:['--auto-accept-this-tab-capture','--autoplay-policy=no-user-gesture-required']});
  const page=context.pages()[0];await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.evaluate(async()=>{
    window.__offset=0;window.__lastTime=0;window.__readPosition=()=>{const a=document.getElementById('source'),t=a.currentTime;if(!a.seeking&&!window.__fixtureSeeking&&t<window.__lastTime-1)window.__offset+=a.duration;if(!a.seeking&&!window.__fixtureSeeking)window.__lastTime=t;return window.__offset+t};
    window.MusicKit={getInstance:()=>({get currentPlaybackTime(){return window.__readPosition()},get volume(){return document.getElementById('source').volume},set volume(v){document.getElementById('source').volume=v}})};await document.getElementById('source').play()
  });
  let current, track='991', count=0, lastInput;
  await page.exposeBinding('__miviKaraokeInput',(_origin,m)=>{lastInput={epoch:m.epoch,position:m.position,ended:m.ended};if(current?.token===m.token)current.receive(m)});
  const item=()=>({id:track,kind:'song',title:'Karaoke integration test',artist:'Public demo',album:'Isolated test',artwork:'./artwork/placeholder.svg',duration:180});
  const catalogSong=()=>({id:track,type:'songs',attributes:{name:'Karaoke integration test',artistName:'Public demo',albumName:'Isolated test',durationInMillis:180000,artwork:{url:`http://127.0.0.1:${process.env.MIVI_SMOKE_PORT||17756}/artwork/placeholder.svg`},playParams:{id:track}}});
  const status=async()=>{const s=await page.evaluate(()=>{const a=document.getElementById('source');return{position:window.__readPosition(),playing:!a.paused,volume:a.volume}});return{...s,ready:true,authorized:true,storefront:'us',subscription:true,cacheScope:'karaoke-isolated-account',generation:1,duration:180,item:item()}};
  const fixture={
    status,
    async captureKaraoke(token,receive){current={token,receive};const c=await context.newCDPSession(page);try{const r=await c.send('Runtime.evaluate',{expression:`(${sourcePage.toString()})(${JSON.stringify({action:'start',token})})`,userGesture:true,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));count++;return{...r.result.value,stop:()=>fixture.stopKaraoke(token),reset:(epoch,playing)=>page.evaluate(sourcePage,{action:'reset',token,epoch,playing})}}finally{await c.detach()}},
    async stopKaraoke(token){if(current?.token!==token)return;current=null;await page.evaluate(sourcePage,{action:'stop',token})},
    async handle(action,payload){
      if(action==='status'||action==='connect')return{ok:true,data:await status()};
      if(action==='command'){await page.evaluate(async p=>{const a=document.getElementById('source');if(p.operation==='pause')a.pause();if(p.operation==='play')await a.play();if(p.operation==='seek'){const t=p.value%a.duration;window.__fixtureSeeking=true;window.__offset=p.value-t;await new Promise(resolve=>{a.addEventListener('seeked',resolve,{once:true});a.currentTime=t});window.__lastTime=a.currentTime;window.__fixtureSeeking=false}if(p.operation==='volume')a.volume=p.value},payload);return{ok:true,data:await status()}};
      if(action==='play'){track=String(payload.id);await page.evaluate(async()=>{const a=document.getElementById('source');window.__offset=0;window.__lastTime=0;a.currentTime=0;await a.play()});return{ok:true,data:await status()}};
      if(action==='profile')return{ok:true,data:{name:'Isolated test'}};
      if(action==='catalog'){
        const p=payload.path;
        if(p==='/v1/me/storefront')return{ok:true,data:{data:[{id:'us'}]}};
        if(p.endsWith('/charts'))return{ok:true,data:{results:{songs:{data:[catalogSong()]},albums:{data:[]},playlists:{data:[]}}}};
        return{ok:true,data:{data:[]}};
      }
      return{ok:true,data:{}};
    },
    api:async()=>({data:[]}),
    async diagnostics(){return{captures:count,lastInput,...await page.evaluate(()=>({active:!!window.__miviKaraokeSource,sourcePaused:document.getElementById('source').paused,context:window.__miviKaraokeSource?.context?.state,epoch:window.__miviKaraokeSource?.epoch,gated:window.__miviKaraokeSource?.gated,position:window.__readPosition(),mediaPosition:document.getElementById('source').currentTime,offset:window.__offset}))}},
    async close(){await context.close();await new Promise(r=>server.close(r))},
  };return fixture;
};
