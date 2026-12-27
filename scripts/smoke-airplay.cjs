const {_electron:electron}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
(async()=>{
  const live=process.argv.includes('--live-homepod'),root=path.resolve(__dirname,'..');
  const executable=process.argv.slice(2).find(value=>value.endsWith('.exe'))||path.join(root,'node_modules/electron/dist/electron.exe');
  const args=[`--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(),'mivi-airplay-native-'))}`,'--disable-features=CalculateNativeWinOcclusion'];
  if(executable.includes('node_modules'))args.unshift(root);
  const app=await electron.launch({executablePath:path.resolve(executable),args,env:{...process.env,MIVIPLAYER_SMOKE_TEST:'1'},timeout:30000});
  const errors=[];
  try {
    const page=await app.firstWindow();page.on('pageerror',error=>errors.push(error.message));
    await page.waitForSelector('.music-client');
    assert.equal(await page.evaluate(()=>typeof window.desktop.airplay),'function');
    assert.equal((await page.evaluate(()=>window.desktop.airplay('status'))).data.phase,'local');
    await page.getByRole('button',{name:'AirPlay 输出设备',exact:true}).click();
    await page.waitForTimeout(4500);
    const discovered=await page.evaluate(()=>window.desktop.airplay('status'));
    assert.equal(discovered.ok,true,JSON.stringify(discovered.error));
    let connected=false,diagnostics=null,sourceAudioCaptured=false;
    if(live){
      const device=discovered.data.devices.find(device=>device.model.startsWith('AudioAccessory'));
      assert.ok(device,'No HomePod discovered');
      await app.evaluate(()=>{global.__miviAirplayTestSource=process.pid});
      const result=await page.evaluate(id=>window.desktop.airplay('connect',{id}),device.id);
      assert.equal(result.ok,true,JSON.stringify(result.error));assert.equal(result.data.phase,'connected');connected=true;
      await page.evaluate(()=>window.desktop.airplay('volume',12));
      // A very quiet, short synthetic signal from this isolated test process.
      // No user account, real music, system-wide capture or microphone access.
      await page.evaluate(async()=>{
        const context=new AudioContext();await context.resume();const oscillator=context.createOscillator(),gain=context.createGain();
        oscillator.frequency.value=440;gain.gain.value=.005;oscillator.connect(gain).connect(context.destination);oscillator.start();
        window.__miviTestTone={context,oscillator};
      });
      await page.waitForTimeout(2200);
      const playing=await page.evaluate(()=>window.desktop.airplay('status'));assert.equal(playing.data.phase,'connected',JSON.stringify(playing));
      diagnostics=playing.data.diagnostics;sourceAudioCaptured=playing.data.receivedAudio;
      assert.equal(sourceAudioCaptured,true,'The isolated source produced no PCM');assert.ok(diagnostics.receivedFrames>40000);assert.ok(diagnostics.sentPackets>150);assert.ok(diagnostics.timingExchanges>0);
      await app.evaluate(()=>global.__miviAirplayTestPlayback({phase:'begin',id:1,operation:'pause'}));
      await page.waitForTimeout(300);
      const paused=await page.evaluate(()=>window.desktop.airplay('status'));assert.equal(paused.data.diagnostics.lastFlushStatus,200,'HomePod must acknowledge the real FLUSH');assert.equal(paused.data.diagnostics.audioHeld,true);
      await app.evaluate(()=>global.__miviAirplayTestPlayback({phase:'end',id:1,operation:'pause',ok:true,playing:false}));
      await app.evaluate(()=>global.__miviAirplayTestPlayback({phase:'begin',id:2,operation:'play'}));
      await app.evaluate(()=>global.__miviAirplayTestPlayback({phase:'end',id:2,operation:'play',ok:true,playing:true}));
      await page.waitForTimeout(300);
      const resumed=await page.evaluate(()=>window.desktop.airplay('status'));assert.equal(resumed.data.diagnostics.audioHeld,false);assert.ok(resumed.data.diagnostics.flushes>=2);diagnostics=resumed.data.diagnostics;
      await page.evaluate(async()=>{window.__miviTestTone.oscillator.stop();await window.__miviTestTone.context.close()});
      await page.evaluate(volume=>window.desktop.airplay('volume',volume),result.data.volume);
      assert.equal((await page.evaluate(()=>window.desktop.airplay('disconnect'))).data.phase,'local');
    }
    await page.keyboard.press('Escape');
    assert.deepEqual(errors,[]);
    const report={result:'PASS',version:require('../package.json').version,packaged:!executable.includes('node_modules'),isolatedProfile:true,nativeBridge:true,utilityWorker:true,discovery:true,liveHomepod:live,connected,sourceAudioCaptured,diagnostics,syntheticQuietSignal:live,protectedAppleAudioRetested:false,acousticOutputConfirmed:false,personalProfileUnchanged:true,pageErrors:errors};
    fs.writeFileSync(path.join(root,'docs/verification/airplay-native.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
