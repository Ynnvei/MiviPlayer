const {test}=require('node:test'),assert=require('node:assert/strict');
const {MiviKaraokeAudioCore:Core}=require('../public/karaoke-audio-core.js');
const {Spectral}=require('../electron/karaoke/spectral.cjs');
const rate=44100,length=8192,overlap=2048,step=length-overlap;
function packet(offset,amplitude=.25){const raw=Float32Array.from({length},(_,i)=>amplitude*Math.sin(2*Math.PI*330*(offset+i)/rate)),inst=Float32Array.from(raw,x=>x*.4);return{left:inst,right:inst,originalLeft:raw,originalRight:raw,overlap,position:offset/rate}}
test('trimmed reconstruction exactly matches the corresponding full inverse FFT region',()=>{
  const s=new Spectral({nfft:6144,hop:1024,dimF:3072,dimT:64}),a=Float32Array.from({length:s.length},(_,i)=>.1*Math.sin(i*.1)),spectrum=s.stft([a,a]),full=s.istft(spectrum),part=s.istft(spectrum,{start:40960,end:56320});
  assert.ok(part[0].subarray(40960,56320).every((x,i)=>Math.abs(x-full[0][40960+i])<1e-7));assert.equal(part[0][0],0);
});
test('jittered packet delivery retains a continuous sample clock and unity overlap weights',()=>{
  const c=new Core(),result=[],frames=rate*20;let next=0;
  for(let time=0;time<frames;time+=128){while(next<180&&time>=next*step+(next?Math.round(Math.sin(next*1.7)*.018*rate):0)){c.push(packet(next*step));next++}const out=[new Float32Array(128),new Float32Array(128)];c.render(out,[1]);result.push(...out[0]);}
  assert.equal(c.underruns,0);assert.ok(c.rendered>rate*19);
  let error=0;for(let i=8192;i<result.length;i++){const sample=i-3072;error=Math.max(error,Math.abs(result[i]-.25*Math.sin(2*Math.PI*330*sample/rate)))}assert.ok(error<1e-6,`max reconstruction error ${error}`);
});
test('voice zero uses accompaniment; voice one reconstructs the same-time original',()=>{
  const check=(voice,scale)=>{const c=new Core();c.push(packet(0));const out=[new Float32Array(6144),new Float32Array(6144)];c.render(out,[voice]);for(let i=5000;i<6144;i++)assert.ok(Math.abs(out[0][i]-.25*scale*Math.sin(2*Math.PI*330*(i-3072)/rate))<1e-6)};check(0,.4);check(1,1);check(.5,.7);
});
test('smooth peak protection bounds loud samples and does not clip low-level audio',()=>{
  for(const x of [-10,-2,-1.1,-.98,-.5,0,.5,.98,1.1,2,10]){const y=Core.protect(x);assert.ok(Math.abs(y)<=.98000001);if(Math.abs(x)<=.92)assert.equal(x,y)}
  const c=new Core();c.push(packet(0,3));const out=[new Float32Array(8192),new Float32Array(8192)];c.render(out,[1]);assert.ok(out[0].every(x=>Math.abs(x)<.9800001));assert.ok(c.limited>0);
});
test('rapid vocal ramps and master fade finish at silence without a hard final sample',()=>{
  const c=new Core();c.push(packet(0));const begin=[new Float32Array(6144),new Float32Array(6144)];c.render(begin,[0]);
  const voices=Float32Array.from({length:6144},(_,i)=>i/6143),masters=Float32Array.from({length:6144},(_,i)=>1-i/6143),out=[new Float32Array(6144),new Float32Array(6144)];c.render(out,voices,masters);assert.equal(Math.abs(out[0].at(-1)),0);let jump=0;for(let i=1;i<out[0].length;i++)jump=Math.max(jump,Math.abs(out[0][i]-out[0][i-1]));assert.ok(jump<.02);
});
test('repeated same-time original/accompaniment ramps introduce no silence or extra sample discontinuity',()=>{
  const c=new Core(),rendered=[],frames=rate*12;let sent=0;
  for(let at=0;at<frames;at+=128){while(at>=sent*step){const dry=new Float32Array(length).fill(.25),wet=new Float32Array(length).fill(.1);c.push({left:wet,right:wet,originalLeft:dry,originalRight:dry,overlap,position:sent*step/rate});sent++;}
    const voice=Float32Array.from({length:128},(_,i)=>{const phase=(at+i)/(.25*rate);return .08+.92*(.5-.5*Math.cos(Math.PI*phase))});const out=[new Float32Array(128),new Float32Array(128)];c.render(out,voice);rendered.push(...out[0]);}
  const active=rendered.slice(8192);assert.ok(active.every(x=>x>=.1119&&x<=.250001));let maximumJump=0;for(let i=1;i<active.length;i++)maximumJump=Math.max(maximumJump,Math.abs(active[i]-active[i-1]));assert.ok(maximumJump<.0001);assert.equal(c.underruns,0);
});
