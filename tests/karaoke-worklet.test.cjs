const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {MiviKaraokeAudioCore:Core}=require('../public/karaoke-audio-core.js');
function fixture(){
  let Processor;const messages=[];
  const context=vm.createContext({sampleRate:44100,currentTime:0,globalThis:{MiviKaraokeAudioCore:Core},AudioWorkletProcessor:class{constructor(){this.port={postMessage:data=>messages.push(data)}}},registerProcessor:(_name,value)=>{Processor=value}});
  vm.runInContext(fs.readFileSync(require.resolve('../public/karaoke-output-worklet.js'),'utf8').replace("import './karaoke-audio-core.js';",''),context);
  const node=new Processor(),send=data=>node.port.onmessage({data});
  const render=()=>node.process([],[Array.from({length:2},()=>new Float32Array(128))],{voice:[0],master:[1]});
  const packet=generation=>({generation,position:100,overlap:2048,...Object.fromEntries(['left','right','originalLeft','originalRight'].map(name=>[name,new Float32Array(8192).fill(.1)]))});
  return{node,messages,send,render,packet};
}
test('output reset discards old queued generations and labels all clock notifications',()=>{
  const f=fixture();f.send({reset:true,generation:1});f.send(f.packet(1));for(let i=0;i<30;i++)f.render();
  assert.ok(f.messages.some(m=>m.generation===1&&m.renderedFrames>0));
  f.send({reset:true,generation:2});f.send(f.packet(1));for(let i=0;i<5;i++)f.render();
  assert.equal(f.node.core.safeEnd,0);assert.equal(f.node.pending.length,0);
  f.send(f.packet(2));for(let i=0;i<30;i++)f.render();assert.ok(f.messages.some(m=>m.generation===2&&m.position>=100&&m.renderedFrames>0));
});
test('frequent audio resets reuse the allocated sample rings and clear old audio',()=>{
  const f=fixture(),streams=[...f.node.core.streams],weights=f.node.core.weights;
  for(let i=1;i<20;i++){f.send({reset:true,generation:i});f.send(f.packet(i));f.send({reset:true,generation:i+1});}
  streams.forEach((stream,index)=>{assert.equal(f.node.core.streams[index],stream);assert.ok(stream.every(x=>x===0))});
  assert.equal(f.node.core.weights,weights);assert.ok(weights.every(x=>x===0));
});
