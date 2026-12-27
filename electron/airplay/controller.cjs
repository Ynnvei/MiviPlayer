module.exports=function createController({fork,source,changed=()=>{},workerPath=require('node:path').join(__dirname,'worker.cjs')}) {
  let worker,sequence=0,routeRevision=0,closed=false;
  let state={phase:'local',device:null,error:'',devices:[],scanning:false,volume:35,latencyMs:200,receivedAudio:false};
  const pending=new Map();
  const fail=()=>{worker=undefined;for(const {resolve,timer} of pending.values()){clearTimeout(timer);resolve({ok:false,error:{code:'airplay-closed',message:'AirPlay 服务已关闭，请重新选择设备。'}});}pending.clear();state={...state,phase:'error',device:null,error:'AirPlay 服务已关闭，请重新选择设备。'};if(!closed)changed(state);};
  function start(){
    if(worker)return worker;
    worker=fork(workerPath,[],{serviceName:'MiviPlayer AirPlay',stdio:'ignore'});
    worker.on('message',message=>{if(message.state){state=message.state;changed(state);}if(message.id){const request=pending.get(message.id);if(request){pending.delete(message.id);clearTimeout(request.timer);request.resolve(message.reply);}}});
    worker.once('exit',fail);return worker;
  }
  return {
    snapshot: () => state,
    playback(payload){if(worker&&!closed)worker.postMessage({action:'playback',payload});},
    async handle(action,payload){
      if(closed)return {ok:false,error:{code:'airplay-closed',message:'AirPlay 服务已关闭。'}};
      if(action==='status'&&!worker)return {ok:true,data:state};
      if(!['status','scan','connect','disconnect','volume','metadata','latency'].includes(action))return {ok:false,error:{code:'invalid-request',message:'不支持的 AirPlay 操作。'}};
      if(action==='disconnect')routeRevision++;
      if(action==='disconnect'&&!worker)return {ok:true,data:state};
      if(action==='metadata'&&!worker)return {ok:true,data:state};
      if(action==='connect'){
        if(typeof payload?.id!=='string'||!/^[a-f0-9]{24}$/.test(payload.id)||typeof payload.password!=='undefined'&&(typeof payload.password!=='string'||payload.password.length>128))return {ok:false,error:{code:'invalid-request',message:'请选择已发现的 AirPlay 设备。'}};
        const ticket=++routeRevision;
        const audio=await source().catch(()=>null);
        if(closed||ticket!==routeRevision)return {ok:true,data:state};
        if(!audio?.pid)return {ok:false,error:{code:'source-unavailable',message:'请先连接 Apple Music，再选择 HomePod。'}};
        payload={id:payload.id,password:payload.password,pid:audio.pid};
      }
      return new Promise(resolve=>{
        const id=++sequence;
        const timer=setTimeout(()=>{pending.delete(id);resolve({ok:false,error:{code:'airplay-timeout',message:'AirPlay 响应超时，请重试。'}});if(action==='connect')worker?.postMessage({action:'disconnect'});},35000);
        pending.set(id,{resolve,timer});
        try{start().postMessage({id,action,payload});}catch{fail();}
      });
    },
    close(){closed=true;routeRevision++;worker?.postMessage({close:true});const current=worker;const timer=setTimeout(()=>current?.kill(),2000);timer.unref();},
  };
};
