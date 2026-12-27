// Streaming, band-limited 48 kHz -> 44.1 kHz stereo PCM16 conversion.
// All 147 rational phases use a 32-tap windowed sinc, with a continuous
// position/history across WASAPI chunks. No files or protected media URLs.
const INPUT = 48000, OUTPUT = 44100, TAPS = 32, PHASES = 147, HALF = TAPS / 2;
const phases = Array.from({ length: PHASES }, (_, phase) => {
  const fraction = phase / PHASES, weights = [];
  for (let j=0;j<TAPS;j++) {
    const x=j-HALF+1-fraction, cutoff=.9, u=Math.PI*x*cutoff;
    const window=.42+.5*Math.cos(Math.PI*x/HALF)+.08*Math.cos(2*Math.PI*x/HALF);
    weights.push((Math.abs(u)<1e-12?cutoff:Math.sin(u)/(Math.PI*x))*window);
  }
  const sum=weights.reduce((a,b)=>a+b,0); return weights.map(v=>v/sum);
});
class Resampler {
  constructor() { this.reset(); }
  reset() { this.buffer=Buffer.alloc(HALF*4); this.position=HALF*PHASES; }
  push(chunk) {
    if (!Buffer.isBuffer(chunk) || chunk.length%4) throw Error('invalid-pcm');
    this.buffer=Buffer.concat([this.buffer,chunk]);
    const frames=this.buffer.length/4, samples=[];
    while (Math.floor(this.position/PHASES)+HALF<frames) {
      const base=Math.floor(this.position/PHASES), weights=phases[this.position%PHASES];
      for(let channel=0;channel<2;channel++) {
        let value=0;for(let j=0;j<TAPS;j++)value+=this.buffer.readInt16LE((base-HALF+1+j)*4+channel*2)*weights[j];
        samples.push(Math.max(-32768,Math.min(32767,Math.round(value))));
      }
      this.position+=160;
    }
    const discard=Math.max(0,Math.floor(this.position/PHASES)-HALF);
    this.buffer=Buffer.from(this.buffer.subarray(discard*4));this.position-=discard*PHASES;
    const result=Buffer.allocUnsafe(samples.length*2);samples.forEach((v,i)=>result.writeInt16LE(v,i*2));return result;
  }
}
class PacketBuffer {
  constructor(maxFrames=4410) { this.maxBytes=maxFrames*4; this.clear(); }
  clear() { this.buffer=Buffer.alloc(0); this.droppedFrames=0; }
  push(chunk) {
    if(!chunk.length)return;
    this.buffer=Buffer.concat([this.buffer,chunk]);
    if(this.buffer.length>this.maxBytes){this.droppedFrames+=(this.buffer.length-this.maxBytes)/4;this.buffer=Buffer.from(this.buffer.subarray(this.buffer.length-this.maxBytes));}
  }
  read(bytes=1408) {
    const result=Buffer.alloc(bytes), length=Math.min(bytes,this.buffer.length);
    this.buffer.copy(result,0,0,length);this.buffer=Buffer.from(this.buffer.subarray(length));return result;
  }
}
module.exports={Resampler,PacketBuffer,INPUT,OUTPUT};
