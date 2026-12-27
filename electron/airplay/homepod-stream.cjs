// HomePod's realtime PTP stream uses the negotiated presentation delay in both
// SETUP and the sync packet's two RTP positions. Wire references (independent
// implementation): AirFlash rtp.rs sync_packet and saundo docs/protocol.md §7.
// Keep the upstream encryption/retransmit path; do not use its fixed
// shairport/macOS anchor offsets for an AudioAccessory receiver.
const RATE=44100,PRESETS=[120,200,500];
function latencyFrames(ms){if(!PRESETS.includes(ms))throw Error('invalid-request');return Math.round(ms*RATE/1000);}
function syncPacket({position,latency,wall,clockId,first=false}){
  const packet=Buffer.alloc(28);packet[0]=first?0x90:0x80;packet[1]=0xd7;packet.writeUInt16BE(6,2);
  packet.writeUInt32BE(position>>>0,4);packet.writeBigUInt64BE(wall,8);
  packet.writeUInt32BE((position-latency)>>>0,16);packet.writeBigUInt64BE(clockId,20);return packet;
}
async function setup(api,connection,options){
  const latency=latencyFrames(options.latencyMs),rtsp=connection.rtsp,uri=connection.sessionUrl;
  const record=await rtsp.request('RECORD',{uri});if(record.status!==200)throw Error('stream-setup-unavailable');
  const body=api.buildBinaryPlist({streams:[{audioFormat:1<<18,audioMode:'default',controlPort:options.localControlPort,ct:2,dataPort:options.localDataPort,isMedia:true,latencyMax:latency,latencyMin:latency,shk:options.audioKey,spf:352,sr:RATE,streamConnectionID:options.streamConnectionId,supportsDynamicStreamID:false,type:96}]});
  const response=await rtsp.request('SETUP',{uri,contentType:'application/x-apple-binary-plist',body});
  if(response.status!==200)throw Error('stream-setup-unavailable');
  const stream=api.parseBinaryPlist(response.body)?.streams?.[0];
  for(const port of [stream?.dataPort,stream?.controlPort])if(!Number.isInteger(port)||port<1||port>65535)throw Error('stream-setup-unavailable');
  const render=stream.arrivalToRenderLatencyMs;
  return {dataPort:stream.dataPort,controlPort:stream.controlPort,receiverRenderMs:typeof render==='number'&&Number.isFinite(render)&&render>=0?render:null};
}
function createSender(api,options,data,control){
  const transport=new api.RealtimeSender(options,data,control);
  const latency=latencyFrames(options.leadMs);
  let timer,epoch,base=0,stopped=false;
  function sync(first){
    if(stopped)return;
    try{
      const wall=options.ptp.now(),elapsed=(wall-epoch)*BigInt(RATE)/1000000000n;
      const position=(base+Number(elapsed))>>>0;
      const packet=syncPacket({position,latency,wall,clockId:options.ptp.clockId,first});
      control.send(packet,options.controlPort,options.host,error=>{if(error)options.onLog?.('sync send failed');});
    }catch{options.onLog?.('sync send failed');}
  }
  return {
    start(){epoch=options.ptp.now();base=transport.rtpPosition;sync(true);timer=setInterval(()=>sync(false),100);},
    stop(){stopped=true;clearInterval(timer);transport.stop();},
    sendPacket:pcm=>transport.sendPacket(pcm),
    get rtpPosition(){return transport.rtpPosition;},get packetsSent(){return transport.packetsSent;},
    // Pinned upstream 0.1.3 exposes its next sequence as an emitted JS field.
    // FLUSH must name the NEXT unsent media packet, never rewind RTP or reuse a nonce.
    get flushPoint(){if(!Number.isInteger(transport.sequence))throw Error('flush-unavailable');return {sequence:transport.sequence&0xffff,rtp:transport.rtpPosition};},
    get rtxRequested(){return transport.rtxRequested;},get rtxAnswered(){return transport.rtxAnswered;},
  };
}
module.exports={RATE,PRESETS,latencyFrames,syncPacket,setup,createSender};
