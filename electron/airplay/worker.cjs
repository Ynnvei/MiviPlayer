// Dedicated Node utility process: capture, resampling, HAP and timing never run
// on the renderer or Electron's window/IPC thread.
const port=process.parentPort;
require('./crypto.cjs').install();
const session=require('./session.cjs')({changed:state=>port.postMessage({state})});
port.on('message',async({data})=>{
  if(data.close){await session.close();process.exit(0);return;}
  const reply=await session.handle(data.action,data.payload);port.postMessage({id:data.id,reply});
});
