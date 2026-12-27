const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron:electron}=require('playwright');
(async()=>{
 const root=path.resolve(__dirname,'..'),executable=path.resolve(process.argv[2]),profile=fs.mkdtempSync(path.join(os.tmpdir(),'mivi-clean-first-run-'));
 const app=await electron.launch({executablePath:executable,args:[`--user-data-dir=${profile}`,'--mute-audio','--disable-features=CalculateNativeWinOcclusion'],env:{...process.env,MIVIPLAYER_SMOKE_TEST:'1'},timeout:30000});
 try{
  const page=await app.firstWindow();await page.waitForSelector('.music-client[data-startup="ready"]',{timeout:60000});
  const data=await page.evaluate(async()=>{
   const reply=await window.desktop.appleClient('status');
   const parse=key=>{try{return JSON.parse(localStorage.getItem('sequoia.'+key)||'null')}catch{return null}};
   return{authorized:reply.data?.authorized===true,scopePresent:!!reply.data?.cacheScope,itemPresent:!!reply.data?.item,history:parse('client.recent'),eqAbsent:!document.querySelector('[aria-label="EQ 均衡器"]')&&typeof window.desktop.onEqualizerAudio==='undefined',search:document.querySelector('.client-search input')?.value,sidebarPlaylists:document.querySelectorAll('.sidebar-playlists>button').length,profileImages:document.querySelectorAll('.account-avatar img').length};
  });
  assert.equal(data.authorized,false);assert.equal(data.scopePresent,false);assert.equal(data.itemPresent,false);assert.deepEqual(data.history,[]);assert.equal(data.eqAbsent,true);assert.equal(data.search,'');assert.equal(data.sidebarPlaylists,0);assert.equal(data.profileImages,0);
  const report={result:'PASS',version:require('../package.json').version,isolatedNewProfile:true,initiallySignedOut:true,accountScopeAbsent:true,personalTrackAbsent:true,playbackHistoryEmpty:true,searchEmpty:true,personalPlaylistsEmpty:true,avatarAbsent:true,eqRemoved:true};
  fs.writeFileSync(path.join(root,'docs/verification/clean-first-run.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{await app.close()}
})().then(()=>process.exit(0),error=>{console.error(error);process.exit(1)});
