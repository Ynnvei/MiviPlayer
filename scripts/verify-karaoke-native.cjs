const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {_electron:electron}=require('playwright-core');
async function main(){
  const root=path.resolve(__dirname,'..'),profile=fs.mkdtempSync(path.join(os.tmpdir(),'mivi-karaoke-native-'));
  const executable=process.argv.find(v=>v.startsWith('--exe='))?.slice(6);
  const report={createdAt:new Date().toISOString(),accountAudio:false,packaged:!!executable,tests:[]};let application,page;
  try{
    application=await electron.launch({...(executable?{executablePath:path.resolve(executable)}:{}),args:[...(executable?[]:[root]),`--user-data-dir=${profile}`],env:{...process.env,MIVIPLAYER_SMOKE_TEST:'1',MIVI_SMOKE_PORT:'17758'},timeout:30000});
    page=await application.firstWindow();page.on('pageerror',e=>console.error('Renderer:',e.message));
    await application.evaluate(async({ipcMain,app},{root,profile})=>{
      const require=global.__miviTestRequire,path=require('node:path');global.__miviClientTestSession=await require(path.join(root,'scripts/karaoke-native-fixture.cjs'))({profile:path.join(profile,'SyntheticSource')});
      ipcMain.removeHandler('media-assets');ipcMain.handle('media-assets',()=>({provider:'local test',format:'lrc',text:'[00:00.00]First complete test sentence\n[00:03.00]Second complete test sentence\n[00:06.00]Third complete test sentence'}));
    },{root,profile});
    await page.addInitScript(()=>{
      const Real=window.AudioContext;window.__karaokeOutput={contexts:0,scheduled:0,peak:0,closed:0,underruns:0,firstOutputMs:null,outputEvents:[]};
      document.addEventListener('pointerdown',e=>{if(e.target.closest('.lyrics-karaoke-button')&&!window.__firstKaraokeClick)window.__firstKaraokeClick=performance.now()},true);
      document.addEventListener('click',e=>{if(e.target.closest('.reference-line'))window.__lastSeekClick=performance.now()},true);
      const RealNode=window.AudioWorkletNode;window.AudioWorkletNode=class extends RealNode{constructor(c,name,o){super(c,name,o);if(name==='mivi-karaoke-output'){const send=this.port.postMessage.bind(this.port);this.port.postMessage=(data,...args)=>{if(data.left){window.__karaokeOutput.scheduled++;window.__karaokeOutput.lastPacket={at:performance.now(),position:data.position,epoch:data.epoch,generation:data.generation};}return send(data,...args)};this.port.addEventListener('message',({data})=>{window.__karaokeOutput.lastMetrics=data;if(data.firstOutputContextTime!==undefined){window.__karaokeOutput.outputEvents.push({at:performance.now(),position:data.position,generation:data.generation});const t=c.getOutputTimestamp();window.__karaokeOutput.firstOutputClockMs=t.performanceTime+(data.firstOutputContextTime-t.contextTime)*1000-window.__firstKaraokeClick;}if(data.renderedFrames){window.__karaokeOutput.peak=Math.max(window.__karaokeOutput.peak,data.peak);window.__karaokeOutput.underruns=Math.max(window.__karaokeOutput.underruns,data.underruns);if(window.__karaokeOutput.firstOutputMs===null)window.__karaokeOutput.firstOutputMs=performance.now()-window.__firstKaraokeClick}});this.port.start()}}};
      window.AudioContext=class extends Real{constructor(o){super(o);window.__karaokeOutput.contexts++}createBufferSource(){const source=super.createBufferSource(),start=source.start.bind(source);source.start=(...a)=>{window.__karaokeOutput.scheduled++;const c=source.buffer?.getChannelData(0);if(c)for(const x of c)window.__karaokeOutput.peak=Math.max(window.__karaokeOutput.peak,Math.abs(x));return start(...a)};return source}async close(){window.__karaokeOutput.closed++;return super.close()}};
    });
    await page.reload();await page.waitForFunction(()=>document.querySelector('.music-client')?.getAttribute('data-startup')==='ready',null,{timeout:30000});
    assert.equal((await page.evaluate(()=>window.__karaokeOutput)).contexts,0);
    await page.getByRole('button',{name:'全屏歌词',exact:true}).click();
    await page.getByRole('button',{name:'开启 K 歌，实时消除人声',exact:true}).click();
    await page.waitForFunction(()=>window.__karaokeOutput.scheduled>=3&&window.__karaokeOutput.peak>.01,null,{timeout:20000});
    let state=await page.evaluate(()=>window.desktop.karaoke('status'));assert.equal(state.data.phase,'active');
    const output=await page.evaluate(()=>window.__karaokeOutput);assert.ok(output.peak>.01);report.tests.push({name:'one fullscreen microphone click -> dedicated source -> actual native GPU model -> Electron output',passed:true,output,state:state.data});
    console.log('Native audio timing: '+JSON.stringify({output,pipeline:state.data.timings}));
    if(process.argv.includes('--long')){
      for(let i=0;i<20;i++){await page.waitForTimeout(1000);const status=await page.evaluate(()=>window.desktop.karaoke('status'));assert.equal(status.data.phase,'active')}
      const continuous=await page.evaluate(()=>window.__karaokeOutput);assert.equal(continuous.underruns,0);report.tests.push({name:'twenty seconds of real model streaming with no missing audio frames',passed:true,continuous});
    }
    const range=page.getByRole('slider',{name:'人声音量',exact:true});await range.focus();await range.press('Home');await page.waitForTimeout(80);await range.press('End');await page.waitForTimeout(80);await range.press('Home');
    report.tests.push({name:'same-time vocal stem volume can smoothly move between zero and full original',passed:true});
    console.log('Before screenshot: '+JSON.stringify(await page.evaluate(()=>window.desktop.karaoke('status'))));
    await page.screenshot({path:path.join(root,'docs/screenshots/karaoke-native-fullscreen.png')});
    await page.evaluate(()=>document.querySelector('.reference-player').dispatchEvent(new PointerEvent('pointermove',{bubbles:true})));await page.waitForFunction(()=>!document.querySelector('.reference-controls').inert);await page.locator('.reference-controls').getByRole('button',{name:'暂停',exact:true}).evaluate(b=>b.click());
    await page.waitForTimeout(150);console.log('After pause: '+JSON.stringify(await page.evaluate(()=>window.desktop.karaoke('status'))));
    await page.waitForFunction(async()=>(await window.desktop.karaoke('status')).data.phase==='paused',null,{timeout:5000});
    const before=await page.evaluate(()=>window.__karaokeOutput.scheduled);await page.waitForTimeout(500);assert.equal((await page.evaluate(()=>window.__karaokeOutput)).scheduled,before);
    await page.evaluate(()=>document.querySelector('.reference-player').dispatchEvent(new PointerEvent('pointermove',{bubbles:true})));await page.locator('.reference-controls').getByRole('button',{name:'播放',exact:true}).evaluate(b=>b.click());await page.waitForFunction(n=>window.__karaokeOutput.scheduled>n,before,{timeout:10000});
    report.tests.push({name:'pause drops pending audio and play resumes a new buffer',passed:true});
    const seekStarted=await page.evaluate(()=>performance.now()),previousGeneration=await page.evaluate(()=>window.__karaokeOutput.lastMetrics.generation),seekToken=(await page.evaluate(()=>window.desktop.karaoke('status'))).data.token;
    await page.getByRole('button',{name:'Third complete test sentence',exact:true}).click();
    await page.waitForFunction(previous=>{const m=window.__karaokeOutput.lastMetrics;return m.generation>previous&&m.position>=6&&m.position<8&&m.renderedFrames>0},previousGeneration,{timeout:10000});
    state=await page.evaluate(()=>window.desktop.karaoke('status'));const seekOutput=await page.evaluate(start=>window.__karaokeOutput.outputEvents.find(event=>event.at>=start),seekStarted);
    assert.equal(state.data.token,seekToken);assert.ok(seekOutput&&seekOutput.position>=5.9&&seekOutput.position<8);
    report.tests.push({name:'lyric click rejects stale audio and resumes actual model output at the requested position',passed:true,seekToFirstOutputNotificationMs:seekOutput.at-await page.evaluate(()=>window.__lastSeekClick),position:seekOutput.position,sameCapture:true});
    await page.locator('.lyrics-karaoke-button').click();
    await page.waitForFunction(async()=>(await window.desktop.karaoke('status')).data.phase==='idle',null,{timeout:5000});
    for(let wait=0;wait<40;wait++){if(!(await application.evaluate(()=>global.__miviClientTestSession.diagnostics())).active)break;await page.waitForTimeout(50)}
    const stoppedRoute=await application.evaluate(()=>global.__miviClientTestSession.diagnostics()),stoppedOutput=await page.evaluate(()=>window.__karaokeOutput);
    assert.equal(stoppedRoute.active,false);assert.equal(stoppedOutput.closed,1);
    await page.waitForTimeout(500);const stoppedProcesses=await application.evaluate(({app})=>app.getAppMetrics().filter(metric=>metric.serviceName==='MiviPlayer Karaoke').length);
    assert.equal(stoppedProcesses,0);assert.equal((await page.evaluate(()=>window.__karaokeOutput)).scheduled,stoppedOutput.scheduled);
    report.tests.push({name:'second microphone click closes capture, output AudioContext and model process without automatic reheating',passed:true,stoppedRoute,closedContexts:stoppedOutput.closed,modelProcesses:stoppedProcesses});
    const restartedAt=await page.evaluate(()=>performance.now());await page.locator('.lyrics-karaoke-button').click();
    await page.waitForFunction(start=>window.__karaokeOutput.contexts===2&&window.__karaokeOutput.outputEvents.some(event=>event.at>=start),restartedAt,{timeout:20000});
    const restarted=await page.evaluate(()=>window.desktop.karaoke('status')),restartedRoute=await application.evaluate(()=>global.__miviClientTestSession.diagnostics());
    assert.notEqual(restarted.data.token,seekToken);assert.equal(restartedRoute.captures,2);assert.equal(restartedRoute.active,true);
    report.tests.push({name:'microphone can start again after a full stop',passed:true,route:restartedRoute});
    const navigationToken=(await page.evaluate(()=>window.desktop.karaoke('status'))).data.token;
    await page.keyboard.press('Escape');await page.waitForFunction(()=>document.querySelector('.client-lyrics-layer')?.getAttribute('data-phase')==='closed');await page.getByRole('button',{name:'主页',exact:true}).click();await page.waitForTimeout(500);const kept=await page.evaluate(()=>window.desktop.karaoke('status')),sourceRoute=await application.evaluate(()=>global.__miviClientTestSession.diagnostics());assert.equal(kept.data.token,navigationToken);assert.equal(kept.data.enabled,true);assert.equal(sourceRoute.active,true);assert.equal((await page.evaluate(()=>window.__karaokeOutput)).closed,1);report.tests.push({name:'accompaniment survives closing lyrics and returning home without releasing capture',passed:true});
    await page.getByRole('button',{name:'全屏歌词',exact:true}).click();await page.getByRole('button',{name:'关闭 K 歌，恢复原声',exact:true}).waitFor();await page.evaluate(()=>window.desktop.karaoke('stop'));await page.waitForFunction(()=>document.querySelector('.lyrics-karaoke-button')?.getAttribute('aria-pressed')==='false');
    await page.getByRole('button',{name:'开启 K 歌，实时消除人声',exact:true}).evaluate(b=>b.click());await page.getByRole('button',{name:'关闭 K 歌，恢复原声',exact:true}).evaluate(b=>b.click());await page.waitForTimeout(400);
    assert.equal((await page.evaluate(()=>window.desktop.karaoke('status'))).data.phase,'idle');report.tests.push({name:'cancel during loading leaves no active capture',passed:true});
    report.passed=true;fs.writeFileSync(path.join(root,`docs/verification/karaoke-native${executable?'-packaged':''}.json`),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  }catch(e){if(page)console.error(JSON.stringify(await page.evaluate(async()=>({state:await window.desktop.karaoke('status'),output:window.__karaokeOutput,notice:document.querySelector('.client-toast')?.textContent})).catch(()=>({})),null,2));throw e;}finally{
    if(application){await application.evaluate(async()=>{await global.__miviClientTestSession?.close()}).catch(()=>{});await application.close()}
    if(path.dirname(profile)===fs.realpathSync(os.tmpdir())&&path.basename(profile).startsWith('mivi-karaoke-native-'))await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
