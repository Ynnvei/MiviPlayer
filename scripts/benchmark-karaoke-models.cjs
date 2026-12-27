// Isolated model comparison. It never changes the model used by the player.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const ort=require('onnxruntime-node');
const {onnx}=require('../experiments/karaoke/node_modules/onnx-proto');
const {Spectral}=require('../electron/karaoke/spectral.cjs');
const {CONFIG}=require('../electron/karaoke/separator.cjs');
const {encodeWav}=require('../experiments/karaoke/wav.cjs');
const modelDir=path.resolve(__dirname,'../experiments/karaoke/.data/models'),out=path.resolve(__dirname,'../docs/verification/karaoke-models-20261219');
async function main(){
  fs.mkdirSync(out,{recursive:true});
  const meta=JSON.parse(fs.readFileSync(path.join(modelDir,'inst-main-metadata.json'))),source=fs.readFileSync(path.join(modelDir,'UVR-MDX-NET-Inst_Main.onnx'));
  if(createHash('sha256').update(source).digest('hex')!==meta.sha256)throw Error('Model checksum mismatch');
  const model=onnx.ModelProto.decode(source),before=createHash('sha256').update(Buffer.from(onnx.GraphProto.encode({initializer:model.graph.initializer}).finish())).digest('hex');
  for(const info of [...model.graph.input,...model.graph.output,...model.graph.valueInfo]){const dims=info.type?.tensorType?.shape?.dim;if(dims?.length===4&&Number(dims[3].dimValue)===256){dims[3].dimValue=64;delete dims[3].dimParam}}
  const transformed=Buffer.from(onnx.ModelProto.encode(model).finish()),check=onnx.ModelProto.decode(transformed);
  if(createHash('sha256').update(Buffer.from(onnx.GraphProto.encode({initializer:check.graph.initializer}).finish())).digest('hex')!==before)throw Error('Weights changed');
  const raw=fs.readFileSync(path.resolve(__dirname,'../experiments/karaoke/.data/samples/original.wav')),frames=(raw.length-44)/8,channels=[new Float32Array(frames),new Float32Array(frames)];
  for(let i=0;i<frames;i++)for(let ch=0;ch<2;ch++)channels[ch][i]=raw.readFloatLE(44+i*8+ch*4);
  const candidates=[{name:'MDX Inst HQ 3',bytes:fs.readFileSync(path.resolve(__dirname,'../electron/karaoke/models/instrumental.onnx')),nfft:6144,dimF:3072,compensate:1.022},{name:'MDX Inst Main',bytes:transformed,nfft:meta.mdx_n_fft_scale_set,dimF:meta.mdx_dim_f_set,compensate:meta.compensate}];
  const report={createdAt:new Date().toISOString(),source:'Slow Motion Dream, public Spleeter excerpt, CC BY 3.0. No account audio.',comparison:'Same stereo 44.1kHz input, 64-frame input, same historical crop and output positions.',models:[],limitations:['Speed is not a listening quality rating.','These are two MDX candidates; RoFormer/SCNet are not measured here.','The main model is experimental and is not bundled or activated.']};
  for(const candidate of candidates){
    const config={...CONFIG,...candidate},spectral=new Spectral(config),loadAt=performance.now(),session=await ort.InferenceSession.create(candidate.bytes,{executionProviders:['dml'],executionMode:'sequential',enableMemPattern:false,intraOpNumThreads:4});
    const blockTimes=[],sum=[new Float64Array(frames),new Float64Array(frames)],norm=new Float64Array(frames),step=CONFIG.stride-CONFIG.overlap;
    async function process(input){const at=performance.now(),tensor=new ort.Tensor('float32',spectral.stft(input),[1,4,candidate.dimF,64]);const result=await session.run({[session.inputNames[0]]:tensor});try{return{audio:spectral.istft(result[session.outputNames[0]].data,{start:CONFIG.trim,end:CONFIG.trim+CONFIG.stride}),ms:performance.now()-at}}finally{tensor.dispose?.();for(const x of Object.values(result))x.dispose?.()}}
    await process([new Float32Array(CONFIG.frames),new Float32Array(CONFIG.frames)]);const readyMs=performance.now()-loadAt;
    for(let start=0;start<frames;start+=step){const input=channels.map(c=>Float32Array.from({length:CONFIG.frames},(_,i)=>c[start+i-CONFIG.trim]||0)),result=await process(input);blockTimes.push(result.ms);
      for(let i=0;i<Math.min(CONFIG.stride,frames-start);i++){const enter=start&&i<CONFIG.overlap?.5-.5*Math.cos(Math.PI*i/CONFIG.overlap):1,exit=i>=CONFIG.stride-CONFIG.overlap?.5+.5*Math.cos(Math.PI*(i-CONFIG.stride+CONFIG.overlap)/CONFIG.overlap):1,w=Math.min(enter,exit);norm[start+i]+=w;for(let ch=0;ch<2;ch++)sum[ch][start+i]+=result.audio[ch][CONFIG.trim+i]*candidate.compensate*w}}
    await session.release();
    const audio=sum.map(c=>Float32Array.from(c,(v,i)=>v/Math.max(1e-9,norm[i]))),sorted=[...blockTimes].sort((a,b)=>a-b),stem=candidate.name.includes('HQ')?'hq3':'inst-main';
    fs.writeFileSync(path.join(out,`${stem}-instrumental.wav`),encodeWav(audio));
    report.models.push({name:candidate.name,bytes:candidate.bytes.length,sha256:createHash('sha256').update(candidate.bytes).digest('hex'),nfft:candidate.nfft,frequencyBins:candidate.dimF,highestModelBinHz:(candidate.dimF-1)*44100/candidate.nfft,readyMs,meanBlockMs:blockTimes.reduce((a,b)=>a+b,0)/blockTimes.length,p95BlockMs:sorted[Math.floor(sorted.length*.95)],maxBlockMs:sorted.at(-1),effectiveStepMs:step/44.1,measuredRealtime:sorted[Math.floor(sorted.length*.95)]<step/44.1});
  }
  fs.copyFileSync(path.resolve(__dirname,'../experiments/karaoke/.data/samples/CREDITS.txt'),path.join(out,'CREDITS.txt'));
  fs.writeFileSync(path.join(out,'models.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1});
