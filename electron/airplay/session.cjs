const { randomBytes } = require('node:crypto');
const os = require('node:os');
const createDiscovery = require('./discovery.cjs');
const { Resampler, PacketBuffer } = require('./pcm.cjs');
const homepodStream=require('./homepod-stream.cjs');
const messages = {
  'device-unavailable':'设备已离线，请刷新后重试。',
  'source-unavailable':'请先连接 Apple Music，再选择 HomePod。',
  'platform-unavailable':'AirPlay 需要 Windows 11 或支持应用音频转送的 Windows 版本。',
  'discovery-unavailable':'未能扫描局域网，请检查网络及 Windows 防火墙的专用网络权限。',
  'timing-unavailable':'HomePod 未完成时钟同步，请允许 MiviPlayer 通过 Windows 防火墙的专用网络后重试。',
  'capture-unavailable':'未能读取播放器音频，请重新连接 Apple Music 后重试。',
  'connection-lost':'与 HomePod 的连接已断开，已恢复本机播放。',
  'invalid-request':'无法执行这个 AirPlay 操作。',
};
module.exports = function createAirplaySession({ changed = () => {}, discoveryFactory = createDiscovery, loadProtocol = () => import('@sonn-audio/node-airplay'), createCapture = () => new (require('loopback-capture').LoopbackCapture)(), now = () => performance.now(), platform = process.platform, release = os.release() } = {}) {
  let revision=0, active, closed=false, scanning=false, scanTimer, volume=35, metadata={};
  let state={phase:'local',device:null,error:'',latencyMs:200,receivedAudio:false};
  const discovery=discoveryFactory({changed:error=>{if(error)state={...state,error:messages[error]};publish();}});
  const snapshot=()=>({...state,devices:discovery.list(),scanning,volume,diagnostics:{timingExchanges:active?.ptp?.exchanges||0,sentPackets:active?.sender?.packetsSent||0,receivedFrames:active?.receivedFrames||0,homepodTiming:!!active?.homepod,appliedLatencyMs:active?.latencyMs??null,receiverRenderMs:active?.stream?.receiverRenderMs??null,queuedAudioMs:active?active.buffer.buffer.length/4/44.1:0,discardedCaptureFrames:active?.buffer.droppedFrames||0,retransmitRequests:active?.sender?.rtxRequested||0,flushes:active?.flushes||0,lastFlushStatus:active?.lastFlushStatus??null,audioHeld:!!active?.audioHeld}});
  function publish() { if(!closed)changed(snapshot()); }
  function update(value) { state={...state,...value};publish(); }
  async function dispose(resource) {
    if(!resource || resource.disposed)return;resource.disposed=true;
    clearTimeout(resource.timer);clearInterval(resource.health);
    try{resource.capture?.stop();}catch{}
    try{resource.sender?.stop();}catch{}
    if(!resource.sender)for(const socket of [resource.sockets?.data,resource.sockets?.control])try{socket?.close();}catch{}
    try{resource.ptp?.stop();}catch{}
    const connection=resource.connection;
    if(connection) {
      // Closing the control socket is the final fallback for a disappeared sink.
      await connection.rtsp.request('TEARDOWN',{uri:connection.sessionUrl,timeoutMs:800}).catch(()=>{});
      connection.close();
    }
  }
  async function disconnect() { revision++;const previous=active;active=undefined;update({phase:'local',device:null,error:'',receivedAudio:false});await dispose(previous);return snapshot(); }
  async function failed(resource,code) {
    if(active!==resource)return;
    revision++;active=undefined;update({phase:'error',device:null,error:messages[code]||messages['connection-lost'],receivedAudio:false});await dispose(resource);
  }
  async function pushMetadata(resource) {
    if(!resource?.sender || active!==resource)return;
    await resource.api.setMetadata(resource.connection.rtsp,resource.connection.sessionUrl,metadata,resource.sender.rtpPosition).catch(()=>{});
  }
  async function playback(input){
    const resource=active;
    if(!resource?.homepod||!resource.sender||!['begin','end'].includes(input?.phase)||!Number.isSafeInteger(input.id)||input.id<1||!['select','play','pause','seek'].includes(input.operation))return;
    if(input.phase==='end'){
      if(resource.controlId!==input.id)return;
      resource.audioHeld=input.ok?(typeof input.playing==='boolean'?!input.playing:input.operation==='pause'):resource.gateBefore;
      resource.confirmedHeld=resource.audioHeld;
      resource.buffer.clear();resource.resampler.reset();publish();return;
    }
    if(resource.controlId>=input.id)return;
    resource.controlId=input.id;resource.gateBefore=!!resource.confirmedHeld;resource.audioHeld=true;
    resource.buffer.clear();resource.resampler.reset();
    const run=async()=>{
      if(active!==resource||resource.disposed||resource.controlId!==input.id)return;
      try{
        const point=resource.sender.flushPoint;
        const reply=await resource.connection.rtsp.request('FLUSH',{uri:resource.connection.sessionUrl,headers:{'RTP-Info':`seq=${point.sequence};rtptime=${point.rtp}`},timeoutMs:1200,urgent:true});
        if(active!==resource)return;
        resource.lastFlushStatus=reply.status;if(reply.status>=200&&reply.status<300)resource.flushes=(resource.flushes||0)+1;
      }catch{if(active===resource)resource.lastFlushStatus='unavailable';}
      publish();
    };
    resource.flushTail=(resource.flushTail||Promise.resolve()).catch(()=>{}).then(run);
    publish();
    // Do not wait for the remote response before dispatching the local transport.
  }
  async function connect(input) {
    if(platform!=='win32'||Number(release.split('.')[2])<20348)throw Error('platform-unavailable');
    const device=discovery.get(input?.id);
    if(!device)throw Error('device-unavailable');
    if(!Number.isInteger(input?.pid)||input.pid<=0)throw Error('source-unavailable');
    const ticket=++revision,previous=active;
    const homepod=/^(?:AudioAccessory|HomePod)/i.test(device.model),latencyMs=homepod?state.latencyMs:350;
    const resource={pid:input.pid,input:{...input},homepod,latencyMs,disposed:false,buffer:new PacketBuffer(homepod?1540:4410),resampler:new Resampler(),lastAudio:0,receivedFrames:0};
    active=resource;update({phase:'connecting',device:{id:device.id,name:device.name,model:device.model},error:'',receivedAudio:false});
    const current=()=>!closed&&active===resource&&ticket===revision;
    const checkpoint=()=>{if(!current())throw Error('superseded');};
    await dispose(previous);
    try {
      checkpoint();resource.api=await loadProtocol();checkpoint();
      resource.capture=createCapture();
      try {resource.capture.start(input.pid,chunk=>{
        if(!current()||!resource.sender||resource.audioHeld)return;
        resource.buffer.push(resource.resampler.push(chunk));resource.lastAudio=now();resource.receivedFrames+=chunk.length/4;
        if(!state.receivedAudio)update({receivedAudio:true});
      });}catch{throw Error('capture-unavailable');}
      resource.connection=await resource.api.AirPlayConnection.open({host:device.host,port:device.port,name:'MiviPlayer',timeoutMs:6000,identity:randomBytes(8),password:typeof input.password==='string'&&input.password?input.password:undefined,onEvent:()=>{if(current()&&state.phase==='connected')void failed(resource,'connection-lost');}});checkpoint();
      resource.ptp=new resource.api.PtpEngine({clockId:resource.connection.identity.clockId,peers:[device.host]});
      try{await resource.ptp.start();}catch{throw Error('timing-unavailable');}checkpoint();
      await resource.connection.setupSession('MiviPlayer');checkpoint();
      resource.sockets=await resource.api.RealtimeSender.bindSockets();checkpoint();
      const streamOptions={audioKey:resource.connection.hap.sharedSecret,localDataPort:resource.sockets.dataPort,localControlPort:resource.sockets.controlPort,streamConnectionId:randomBytes(4).readUInt32BE()&0x7fffffff,latencyMs};
      const stream=resource.stream=await (homepod?homepodStream.setup(resource.api,resource.connection,streamOptions):resource.api.setupRealtimeStream(resource.connection.rtsp,resource.connection.sessionUrl,streamOptions));checkpoint();
      const senderOptions={host:device.host,...stream,audioKey:resource.connection.hap.sharedSecret,ptp:resource.ptp,leadMs:latencyMs,onLog:text=>{if(/send failed/.test(text)&&current())void failed(resource,'connection-lost');}};
      resource.sender=homepod?homepodStream.createSender(resource.api,senderOptions,resource.sockets.data,resource.sockets.control):new resource.api.RealtimeSender(senderOptions,resource.sockets.data,resource.sockets.control);
      await resource.api.setVolume(resource.connection.rtsp,resource.connection.sessionUrl,volume);checkpoint();
      await pushMetadata(resource);checkpoint();
      resource.sender.start();const started=now();let packets=0;
      const pump=()=>{
        if(!current())return;
        const elapsed=now()-started,target=Math.floor(elapsed*44.1/352)+1;
        // A stalled sender must not replay seconds of stale music in a burst.
        if(target-packets>32){void failed(resource,'connection-lost');return;}
        try{while(packets<target){resource.sender.sendPacket(resource.buffer.read());packets++;}}catch{void failed(resource,'connection-lost');return;}
        resource.timer=setTimeout(pump,Math.max(1,packets*352/44.1-(now()-started)));
      };pump();
      const timingDeadline=now()+4500;
      while(!resource.ptp.exchanges&&now()<timingDeadline){await new Promise(resolve=>setTimeout(resolve,80));checkpoint();}
      if(!resource.ptp.exchanges)throw Error('timing-unavailable');
      resource.health=setInterval(()=>{
        if(!current())return;
        if(resource.capture.lastError){void failed(resource,'capture-unavailable');return;}
        try{process.kill(resource.pid,0);}catch{void failed(resource,'source-unavailable');}
      },1000);
      update({phase:'connected'});return snapshot();
    } catch(error) {
      // An in-flight open can finish after disconnect. Dispose its newly acquired
      // resources too, even when the earlier cancellation already ran cleanup.
      resource.disposed=false;await dispose(resource);
      if(current()){active=undefined;throw error;}
      return snapshot();
    }
  }
  return {
    snapshot,
    async handle(action,input) {
      try {
        if(closed)throw Error('invalid-request');
        if(action==='scan') {discovery.start();scanning=true;clearTimeout(scanTimer);scanTimer=setTimeout(()=>{scanning=false;discovery.pause?.();publish();},4000);publish();}
        else if(action==='connect')return {ok:true,data:await connect(input)};
        else if(action==='disconnect')return {ok:true,data:await disconnect()};
        else if(action==='playback')await playback(input);
        else if(action==='latency') {
          homepodStream.latencyFrames(input);
          if(state.phase==='connecting')throw Error('invalid-request');
          if(state.latencyMs===input)return {ok:true,data:snapshot()};
          state={...state,latencyMs:input};publish();
          if(active?.homepod)return {ok:true,data:await connect(active.input)};
        }
        else if(action==='volume') {
          if(typeof input!=='number'||!Number.isFinite(input)||input<0||input>100)throw Error('invalid-request');
          volume=input;const resource=active;
          if(resource?.sender)await resource.api.setVolume(resource.connection.rtsp,resource.connection.sessionUrl,volume);
          publish();
        } else if(action==='metadata') {
          metadata=Object.fromEntries(['title','artist','album'].map(key=>[key,typeof input?.[key]==='string'?input[key].slice(0,300):'']));
          await pushMetadata(active);
        } else if(action!=='status')throw Error('invalid-request');
        return {ok:true,data:snapshot()};
      }catch(error){
        const message=messages[error.message]||(/470|403|password|PIN|SRP|pair/i.test(error.message)?'HomePod 拒绝连接。请在 iPhone「家庭」的扬声器与电视访问权限中允许同一网络用户；如设置了密码，请填写后重试。':'未能连接 HomePod，请检查设备、网络及防火墙后重试。');
        if(action==='connect'||action==='latency'&&state.phase==='connecting'&&!active)update({phase:'error',device:null,error:message,receivedAudio:false});
        return {ok:false,error:{code:error.message in messages?error.message:'airplay-unavailable',message,...(process.env.MIVIPLAYER_SMOKE_TEST?{testDetail:error.stack}: {})},data:snapshot()};
      }
    },
    async close(){closed=true;clearTimeout(scanTimer);await disconnect();discovery.close();},
  };
};
