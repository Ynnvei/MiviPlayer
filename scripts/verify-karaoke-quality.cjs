const fs=require('node:fs'),path=require('node:path');
const {createSeparator,CONFIG:c}=require('../electron/karaoke/separator.cjs');
const {MiviKaraokeAudioCore:Core}=require('../public/karaoke-audio-core.js');
const {encodeWav}=require('../experiments/karaoke/wav.cjs');
function readWav(file){const bytes=fs.readFileSync(file);let data=12;while(data<bytes.length&&bytes.toString('ascii',data,data+4)!=='data')data+=8+bytes.readUInt32LE(data+4);const size=bytes.readUInt32LE(data+4),out=[new Float32Array(size/8),new Float32Array(size/8)];for(let i=0;i<out[0].length;i++)for(let ch=0;ch<2;ch++)out[ch][i]=bytes.readFloatLE(data+8+i*8+ch*4);return out}
async function main(){
  const dir=path.resolve(__dirname,'../docs/verification/karaoke-1.1.21'),samples=path.resolve(__dirname,'../experiments/karaoke/.data/samples');fs.mkdirSync(dir,{recursive:true});
  const original=readWav(path.join(samples,'original.wav')),standard=readWav(path.join(samples,'instrumental.wav')),old=readWav(path.join(samples,'instrumental-short.wav'));
  const s=await createSeparator(),core=new Core(),blocks=[],all=[[],[]],step=c.stride-c.overlap;
  for(let start=0;start<original[0].length;start+=step){
    const input=original.map(a=>Float32Array.from({length:c.frames},(_,i)=>a[start+i-c.trim]||0)),result=await s.process(...input);blocks.push(result.processingMs);
    core.push({position:start/c.sampleRate,overlap:c.overlap,left:result.left.slice(c.trim,c.trim+c.stride),right:result.right.slice(c.trim,c.trim+c.stride),originalLeft:input[0].slice(c.trim,c.trim+c.stride),originalRight:input[1].slice(c.trim,c.trim+c.stride)});
    for(let i=0;i<step;i+=128){const out=[new Float32Array(128),new Float32Array(128)];core.render(out,[0]);for(let ch=0;ch<2;ch++)all[ch].push(...out[ch]);}
  }
  await s.close();
  for(let i=0;i<4096;i+=128){const out=[new Float32Array(128),new Float32Array(128)];core.render(out,[0]);for(let ch=0;ch<2;ch++)all[ch].push(...out[ch])}
  const updated=all.map(a=>Float32Array.from(a.slice(3072,3072+original[0].length)));
  function difference(a,b){let e=0,p=0;for(let ch=0;ch<2;ch++)for(let i=4410;i<Math.min(a[ch].length,b[ch].length)-4410;i++){e+=(a[ch][i]-b[ch][i])**2;p+=b[ch][i]**2}return Math.sqrt(e/p)}
  function stats(a){let peak=0,over=0;for(const ch of a)for(const x of ch){peak=Math.max(peak,Math.abs(x));if(Math.abs(x)>1)over++}return{peak,samplesAboveOne:over}}
  const report={source:'Public Spleeter CC BY 3.0 example; no account audio',config:c,blocks,averageProcessMs:blocks.reduce((a,b)=>a+b,0)/blocks.length,maxProcessMs:Math.max(...blocks),requiredNewInputMs:(c.frames-c.trim)/44.1,effectiveStepMs:step/44.1,old:stats(old),updated:stats(updated),normalizedDifferenceFromLongContext:{old:difference(old,standard),updated:difference(updated,standard)},notes:['A waveform difference is not a perceptual quality score.','The underlying source-separation weights remain unchanged.','Peak limiting affects only samples above .92, with maximum .98.']};
  fs.writeFileSync(path.join(dir,'instrumental-updated.wav'),encodeWav(updated));fs.copyFileSync(path.join(samples,'original.wav'),path.join(dir,'original.wav'));fs.copyFileSync(path.join(samples,'instrumental-short.wav'),path.join(dir,'instrumental-1.1.19.wav'));fs.copyFileSync(path.join(samples,'CREDITS.txt'),path.join(dir,'CREDITS.txt'));fs.writeFileSync(path.join(dir,'quality.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1});
