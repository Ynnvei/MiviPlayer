const {playRequest,commandRequest}=require('../client/policy.cjs');
// Observe validated user transport operations at the main-process boundary.
// Never create an AirPlay service or wait for its network ACK before MusicKit.
module.exports=function createPlaybackControl(getAirplay){
  let sequence=0;
  function send(message){try{void Promise.resolve(getAirplay()?.playback(message)).catch(()=>{});}catch{}}
  return async function dispatch(action,payload,perform){
    let operation;
    try{
      if(action==='play'){playRequest(payload);operation='select';}
      else if(action==='command'){const command=commandRequest(payload);if(['play','pause','seek'].includes(command.operation))operation=command.operation;}
    }catch{}
    if(!operation||!getAirplay())return perform();
    const id=++sequence;send({phase:'begin',id,operation});
    try{const reply=await perform();send({phase:'end',id,operation,ok:reply?.ok===true,playing:typeof reply?.data?.playing==='boolean'?reply.data.playing:undefined});return reply;}
    catch(error){send({phase:'end',id,operation,ok:false});throw error;}
  };
};
