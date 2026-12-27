const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {_electron:electron}=require('playwright-core');
async function main(){
  const candidate=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../release/candidate-native.json'))),root=path.resolve(__dirname,'..'),profile=fs.mkdtempSync(path.join(os.tmpdir(),'mivi-karaoke-clean-'));
  let app;
  try{
    app=await electron.launch({executablePath:path.join(root,candidate.runtimeDir,'MiviPlayer.exe'),args:[`--user-data-dir=${profile}`],env:{...process.env,MIVIPLAYER_SMOKE_TEST:'1',MIVI_SMOKE_PORT:'17758'}});
    const page=await app.firstWindow();
    await page.addInitScript(()=>{const Real=window.AudioContext;window.__contexts=0;window.AudioContext=class extends Real{constructor(o){super(o);window.__contexts++}}});await page.reload();
    const result=await page.evaluate(async()=>({account:await window.desktop.appleClient('status'),karaoke:await window.desktop.karaoke('status'),audioContexts:window.__contexts,bridge:typeof window.desktop.karaoke}));
    assert.equal(result.account.data.authorized,false);assert.ok(!result.account.data.cacheScope);assert.equal(result.karaoke.data.phase,'idle');assert.equal(result.karaoke.data.token,'');assert.equal(result.audioContexts,0);
    const processes=await app.evaluate(({app})=>app.getAppMetrics().map(x=>({type:x.type,serviceName:x.serviceName||''})));assert.ok(!processes.some(x=>x.serviceName==='MiviPlayer Karaoke'));
    const report={passed:true,version:candidate.version,signedOut:true,accountScopeAbsent:true,audioContexts:0,lazyKaraoke:true,processes};fs.writeFileSync(path.join(root,'docs/verification/karaoke-clean-first-run.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  }finally{await app?.close();if(path.dirname(profile)===fs.realpathSync(os.tmpdir())&&path.basename(profile).startsWith('mivi-karaoke-clean-'))await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100})}
}
main().catch(e=>{console.error(e);process.exitCode=1});
