const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {Resampler,PacketBuffer}=require('../electron/airplay/pcm.cjs');
const createSession=require('../electron/airplay/session.cjs');
const createDiscovery=require('../electron/airplay/discovery.cjs');
const createController=require('../electron/airplay/controller.cjs');
const homepodStream=require('../electron/airplay/homepod-stream.cjs');
test('AirPlay Electron cipher matches native ChaCha20-Poly1305 and rejects tampering',()=>{
  const {cipher}=require('../electron/airplay/crypto.cjs'),crypto=require('node:crypto');
  const key=Buffer.alloc(32,7),nonce=Buffer.alloc(12,3),aad=Buffer.from([20,0]),plain=Buffer.from('MiviPlayer test frame');
  const native=crypto.createCipheriv('chacha20-poly1305',key,nonce,{authTagLength:16});native.setAAD(aad);const expected=Buffer.concat([native.update(plain),native.final()]);
  const portable=cipher(key,nonce);portable.setAAD(aad);assert.equal(portable.update(plain).length,0);assert.deepEqual(portable.final(),expected);assert.deepEqual(portable.getAuthTag(),native.getAuthTag());
  const reader=cipher(key,nonce,true);reader.setAAD(aad);reader.setAuthTag(portable.getAuthTag());assert.deepEqual(reader.update(expected),plain);reader.final();
  const bad=cipher(key,nonce,true);bad.setAAD(aad);bad.setAuthTag(Buffer.alloc(16));assert.throws(()=>bad.update(expected));
});
const device={id:'a'.repeat(24),name:'Test speaker',model:'AudioAccessory5,1',host:'192.168.1.2',port:7000};
function fixture(overrides={}){
  const calls=[];let callback,event;
  const capture={start:(pid,cb)=>{calls.push(['capture',pid]);callback=cb;},stop:()=>calls.push(['capture-stop']),lastError:null};
  class Sender{static async bindSockets(){return{data:{close:()=>calls.push(['socket-stop'])},control:{send:(packet,_p,_h,cb)=>{calls.push(['sync',packet]);cb?.();},close:()=>{}},dataPort:1234,controlPort:1235}};constructor(){this.rtpPosition=0;this.packetsSent=0;this.sequence=100;}start(){calls.push(['start']);}stop(){calls.push(['sender-stop']);}sendPacket(buffer){this.packetsSent++;this.sequence=(this.sequence+1)&0xffff;this.rtpPosition+=352;calls.push(['packet',buffer.length]);}}
  const connection={identity:{clockId:1n},hap:{sharedSecret:Buffer.alloc(32)},sessionUrl:'rtsp://local/1',rtsp:{request:async(kind,options)=>{calls.push([kind,options]);return{status:200,body:Buffer.from(JSON.stringify({streams:[{dataPort:111,controlPort:112,arrivalToRenderLatencyMs:69}]}))}}},setupSession:async()=>{},close:()=>calls.push(['close'])};
  const api={buildBinaryPlist:obj=>Buffer.from(JSON.stringify(obj)),parseBinaryPlist:body=>JSON.parse(body.toString()),AirPlayConnection:{open:async options=>{event=options.onEvent;calls.push(['open',options.host]);return connection}},PtpEngine:class{constructor(){this.exchanges=1;this.clockId=1n;}now(){return BigInt(Date.now())*1000000n;}async start(){}stop(){calls.push(['ptp-stop']);}},RealtimeSender:Sender,setupRealtimeStream:async()=>({dataPort:111,controlPort:112}),setVolume:async(_a,_b,value)=>calls.push(['volume',value]),setMetadata:async(_a,_b,value)=>calls.push(['metadata',value])};
  const session=createSession({platform:'win32',release:'10.0.26300',discoveryFactory:()=>({list:()=>[{id:device.id,name:device.name,model:device.model}],get:id=>id===device.id?device:undefined,start:()=>calls.push(['scan']),close:()=>calls.push(['discovery-stop'])}),createCapture:()=>capture,loadProtocol:async()=>api,...overrides});
  return{session,calls,api,feed:buffer=>callback(buffer),event:()=>event('closed')};
}
test('AirPlay resampling preserves channels, DC gain and chunk continuity',()=>{
  const input=Buffer.alloc(48000*4);for(let i=0;i<48000;i++){input.writeInt16LE(Math.round(8000*Math.sin(i*2*Math.PI*1000/48000)),i*4);input.writeInt16LE(1400,i*4+2);}
  const whole=new Resampler().push(input),stream=new Resampler(),chunks=[];
  for(let offset=0;offset<input.length;offset+=768)chunks.push(stream.push(input.subarray(offset,offset+768)));
  assert.deepEqual(Buffer.concat(chunks),whole);assert.ok(Math.abs(whole.length/4-44100)<20);
  for(let i=100;i<whole.length/4;i++)assert.ok(Math.abs(whole.readInt16LE(i*4+2)-1400)<=1);
  assert.throws(()=>stream.push(Buffer.alloc(3)),/invalid-pcm/);
});
test('AirPlay packet queue stays bounded and pads pause with silence',()=>{
  const queue=new PacketBuffer(352*2);queue.push(Buffer.alloc(1408*10,8));assert.equal(queue.buffer.length,2816);
  assert.equal(queue.read().length,1408);queue.clear();assert.deepEqual(queue.read(),Buffer.alloc(1408));
});
test('HomePod SETUP negotiates the selected delay rather than an old two-second range',async()=>{
  const api=await import('@sonn-audio/node-airplay');
  for(const ms of homepodStream.PRESETS){
    const calls=[],connection={sessionUrl:'rtsp://local/1',rtsp:{request:async(kind,options)=>{calls.push({kind,options});return{status:200,body:api.buildBinaryPlist({streams:[{dataPort:5001,controlPort:5002,arrivalToRenderLatencyMs:69}]})}}}};
    const result=await homepodStream.setup(api,connection,{audioKey:Buffer.alloc(32),localDataPort:3001,localControlPort:3002,streamConnectionId:7,latencyMs:ms});
    assert.deepEqual(calls.map(c=>c.kind),['RECORD','SETUP']);const stream=api.parseBinaryPlist(calls[1].options.body).streams[0];
    assert.equal(stream.latencyMin,ms*44.1);assert.equal(stream.latencyMax,ms*44.1);assert.equal(result.receiverRenderMs,69);assert.equal(stream.spf,352);assert.equal(stream.type,96);
  }
  assert.throws(()=>homepodStream.latencyFrames(0));assert.throws(()=>homepodStream.latencyFrames(350));
});
test('HomePod PTP sync maps the same media clock with the delay once, including RTP wrap',()=>{
  for(const ms of homepodStream.PRESETS)for(const position of [0,352,0xffffffff,44100*3600]){
    const latency=homepodStream.latencyFrames(ms),wall=10000000000n;
    const packet=homepodStream.syncPacket({position,latency,wall,clockId:7n,first:true});
    assert.equal(packet.length,28);assert.equal(packet[0],0x90);assert.equal(packet[1],0xd7);assert.equal(packet.readUInt32BE(4),position>>>0);assert.equal(packet.readBigUInt64BE(8),wall);
    assert.equal((packet.readUInt32BE(4)-packet.readUInt32BE(16))>>>0,latency);assert.equal(packet.readBigUInt64BE(20),7n);
  }
});
test('changing HomePod latency rebuilds its negotiated stream and preserves remote volume',async()=>{
  const f=fixture();try{
    await f.session.handle('connect',{id:device.id,pid:process.pid});await f.session.handle('volume',23);
    const reply=await f.session.handle('latency',120);assert.equal(reply.ok,true);assert.equal(reply.data.latencyMs,120);assert.equal(reply.data.diagnostics.appliedLatencyMs,120);assert.equal(reply.data.diagnostics.homepodTiming,true);
    const last=f.calls.filter(c=>c[0]==='SETUP').at(-1);assert.equal(JSON.parse(last[1].body.toString()).streams[0].latencyMin,5292);
    assert.ok(f.calls.some(c=>c[0]==='TEARDOWN'));assert.deepEqual(f.calls.filter(c=>c[0]==='volume').at(-1),['volume',23]);assert.equal((await f.session.handle('latency',20)).ok,false);
  }finally{await f.session.close();}
});
test('a rejected latency reconnect leaves a recoverable error instead of a stuck connecting state',async()=>{
  const f=fixture();try{
    await f.session.handle('connect',{id:device.id,pid:process.pid});
    f.api.AirPlayConnection.open=async()=>{throw Error('connection refused')};
    const reply=await f.session.handle('latency',120);assert.equal(reply.ok,false);assert.equal(reply.data.phase,'error');assert.ok(reply.data.error);
    assert.equal((await f.session.handle('disconnect')).data.phase,'local');
  }finally{await f.session.close();}
});
test('HomePod timeline adapter preserves real ALAC encryption and byte-identical retransmission',async()=>{
  const api=await import('@sonn-audio/node-airplay'),crypto=require('node:crypto'),key=Buffer.alloc(32,7);
  const wire=[],sync=[],data={send:(packet,_p,_h,cb)=>{wire.push(Buffer.from(packet));cb?.();},close:()=>{}},control=new EventEmitter();control.send=(packet,_p,_h,cb)=>{sync.push(Buffer.from(packet));cb?.();};control.close=()=>{};
  const options={host:'127.0.0.1',dataPort:31000,controlPort:31001,audioKey:key,ptp:{clockId:2n,now:()=>10000000000n},leadMs:120};
  const sender=homepodStream.createSender(api,options,data,control);
  try{
    sender.start();const pcm=Buffer.alloc(352*4);for(let i=0;i<352;i++){pcm.writeInt16LE(i*40,i*4);pcm.writeInt16LE(-i*40,i*4+2);}sender.sendPacket(pcm);
    const packet=wire[0],nonce=Buffer.alloc(12);packet.copy(nonce,4,packet.length-8);const tag=packet.subarray(-24,-8),ciphertext=packet.subarray(12,-24);
    const decipher=crypto.createDecipheriv('chacha20-poly1305',key,nonce,{authTagLength:16});decipher.setAAD(packet.subarray(4,12));decipher.setAuthTag(tag);const encoded=Buffer.concat([decipher.update(ciphertext),decipher.final()]);
    const decoder=new api.AlacDecoder({framesPerPacket:352,bitDepth:16,channels:2,sampleRate:44100,riceHistoryMult:40,riceInitialHistory:10,riceKModifier:14});assert.deepEqual(decoder.decode(encoded),pcm);
    const request=Buffer.alloc(8);request[1]=0x55;request.writeUInt16BE(5,2);request.writeUInt16BE(packet.readUInt16BE(2),4);request.writeUInt16BE(1,6);control.emit('message',request,{address:'127.0.0.1',port:31001});
    assert.deepEqual(sync.at(-1).subarray(4),packet);assert.equal(sender.rtxAnswered,1);
    assert.equal((sync[0].readUInt32BE(4)-sync[0].readUInt32BE(16))>>>0,5292);
  }finally{sender.stop();}
});
test('AirPlay discovery only offers private-network AirPlay 2 and hides transport fields',()=>{
  let callback;const browser=new EventEmitter();browser.stop=()=>{};browser.update=()=>{};
  const discovery=createDiscovery({Bonjour:class{find(_opts,cb){callback=cb;return browser;}destroy(){}}});
  discovery.start();
  const base={name:'HomePod',fqdn:'HomePod._airplay._tcp.local',port:7000,txt:{features:'0x0,0x40',model:'AudioAccessory5,1'}};
  callback({...base,addresses:['8.8.8.8']});callback({...base,addresses:['127.0.0.1']});callback({...base,addresses:['192.168.1.4'],txt:{features:'0x1,0x0'}});assert.equal(discovery.list().length,0);
  callback({...base,addresses:['192.168.1.4']});assert.equal(discovery.list().length,1);assert.equal(discovery.list()[0].host,undefined);assert.equal(discovery.list()[0].port,undefined);discovery.close();
});
test('AirPlay status is lazy and unknown devices cannot start capture',async()=>{
  const{session,calls}=fixture();assert.equal((await session.handle('status')).data.phase,'local');assert.equal(calls.length,0);
  assert.equal((await session.handle('connect',{id:'unknown',pid:process.pid})).error.code,'device-unavailable');assert.equal(calls.length,0);await session.close();
});
test('AirPlay captures only its assigned playback PID, negotiates before connected and releases everything',async()=>{
  const{session,calls,feed}=fixture();
  try{
    const reply=await session.handle('connect',{id:device.id,pid:process.pid});assert.equal(reply.ok,true);assert.equal(reply.data.phase,'connected');assert.deepEqual(calls.find(v=>v[0]==='capture'),['capture',process.pid]);
    feed(Buffer.alloc(480*4,12));assert.equal(session.snapshot().receivedAudio,true);assert.equal(session.snapshot().diagnostics.receivedFrames,480);
    assert.equal((await session.handle('volume',0)).ok,true);assert.deepEqual(calls.filter(v=>v[0]==='volume').at(-1),['volume',0]);
    assert.equal((await session.handle('volume',NaN)).ok,false);
    await session.handle('disconnect');assert.equal(session.snapshot().phase,'local');for(const step of ['capture-stop','sender-stop','ptp-stop','TEARDOWN','close'])assert.ok(calls.some(v=>v[0]===step),step);
  }finally{await session.close();}
});
test('AirPlay cancellation closes a connection that arrives after disconnect',async()=>{
  const f=fixture();let release;const original=f.api.AirPlayConnection.open;
  f.api.AirPlayConnection.open=options=>new Promise(resolve=>{release=async()=>resolve(await original(options))});
  const pending=f.session.handle('connect',{id:device.id,pid:process.pid});
  while(!release)await new Promise(resolve=>setImmediate(resolve));
  await f.session.handle('disconnect');await release();await pending;
  assert.equal(f.session.snapshot().phase,'local');assert.ok(f.calls.some(v=>v[0]==='close'));assert.ok(!f.calls.some(v=>v[0]==='start'));await f.session.close();
});
test('AirPlay source failure and socket loss return a visible error and stop capture',async()=>{
  const f=fixture();await f.session.handle('connect',{id:device.id,pid:process.pid});f.event();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.session.snapshot().phase,'error');assert.ok(f.calls.some(v=>v[0]==='capture-stop'));await f.session.close();
  const blocked=fixture({release:'10.0.19045'});assert.equal((await blocked.session.handle('connect',{id:device.id,pid:process.pid})).error.code,'platform-unavailable');await blocked.session.close();
});
test('AirPlay controller never trusts a renderer PID or arbitrary target address',async()=>{
  const worker=new EventEmitter(),sent=[];worker.postMessage=message=>{sent.push(message);if(message.id)queueMicrotask(()=>worker.emit('message',{id:message.id,reply:{ok:true,data:{phase:'connected'}}}));};worker.kill=()=>{};
  let forks=0;const controller=createController({fork:()=>{forks++;return worker},source:async()=>({pid:12345})});
  await controller.handle('status');assert.equal(forks,0);
  assert.equal((await controller.handle('connect',{id:'http://127.0.0.1'})).ok,false);assert.equal(forks,0);
  await controller.handle('connect',{id:device.id,pid:99999,host:'8.8.8.8'});
  assert.equal(sent[0].payload.pid,12345);assert.equal(sent[0].payload.host,undefined);controller.close();
});
test('returning to local output cancels a pending playback-source lookup',async()=>{
  let resolveSource,forks=0;const controller=createController({fork:()=>{forks++;throw Error('should not fork')},source:()=>new Promise(resolve=>{resolveSource=resolve})});
  const pending=controller.handle('connect',{id:device.id});await controller.handle('disconnect');resolveSource({pid:111});await pending;assert.equal(forks,0);controller.close();
});
test('HomePod pause flushes pending receiver audio and gates source PCM until resume',async()=>{
  const f=fixture();try{
    await f.session.handle('connect',{id:device.id,pid:process.pid});f.feed(Buffer.alloc(480*4,1));const count=f.session.snapshot().diagnostics.receivedFrames;
    await f.session.handle('playback',{phase:'begin',id:1,operation:'pause'});await new Promise(resolve=>setImmediate(resolve));
    const flush=f.calls.find(c=>c[0]==='FLUSH');assert.ok(flush);assert.match(flush[1].headers['RTP-Info'],/^seq=\d+;rtptime=\d+$/);assert.equal(f.session.snapshot().diagnostics.lastFlushStatus,200);
    f.feed(Buffer.alloc(480*4,1));assert.equal(f.session.snapshot().diagnostics.receivedFrames,count);
    await f.session.handle('playback',{phase:'end',id:1,operation:'pause',ok:true,playing:false});assert.equal(f.session.snapshot().diagnostics.audioHeld,true);
    await f.session.handle('playback',{phase:'begin',id:2,operation:'play'});await f.session.handle('playback',{phase:'end',id:2,operation:'play',ok:true,playing:true});f.feed(Buffer.alloc(480*4,1));assert.equal(f.session.snapshot().diagnostics.receivedFrames,count+480);
  }finally{await f.session.close();}
});
test('a stale seek completion cannot release a newer song switch, and failed switch restores its gate',async()=>{
  const f=fixture();try{
    await f.session.handle('connect',{id:device.id,pid:process.pid});
    await f.session.handle('playback',{phase:'begin',id:1,operation:'seek'});
    await f.session.handle('playback',{phase:'begin',id:2,operation:'select'});
    await f.session.handle('playback',{phase:'end',id:1,operation:'seek',ok:true,playing:true});assert.equal(f.session.snapshot().diagnostics.audioHeld,true);
    await f.session.handle('playback',{phase:'end',id:2,operation:'select',ok:true,playing:true});assert.equal(f.session.snapshot().diagnostics.audioHeld,false);
    await f.session.handle('playback',{phase:'begin',id:3,operation:'select'});await f.session.handle('playback',{phase:'end',id:3,operation:'select',ok:false});assert.equal(f.session.snapshot().diagnostics.audioHeld,false);
    await f.session.handle('playback',{phase:'begin',id:4,operation:'seek'});await f.session.handle('playback',{phase:'begin',id:5,operation:'select'});await f.session.handle('playback',{phase:'end',id:5,operation:'select',ok:false});assert.equal(f.session.snapshot().diagnostics.audioHeld,false);
  }finally{await f.session.close();}
});
test('playback control validates intent and dispatches MusicKit without waiting for remote flush',async()=>{
  const calls=[];const dispatch=require('../electron/airplay/playback-control.cjs')(()=>({playback:message=>{calls.push(message);return new Promise(()=>{});}}));
  const result=await dispatch('command',{operation:'pause'},async()=>({ok:true,data:{playing:false}}));assert.equal(result.ok,true);assert.deepEqual(calls.map(c=>c.phase),['begin','end']);assert.equal(calls[1].playing,false);
  const before=calls.length;await dispatch('command',{operation:'seek',value:-1},async()=>({ok:false}));await dispatch('command',{operation:'volume',value:.5},async()=>({ok:true}));assert.equal(calls.length,before);
  await assert.rejects(()=>dispatch('play',{kind:'song',id:'123'},async()=>{throw Error('failed')}));assert.equal(calls.at(-1).ok,false);
});
