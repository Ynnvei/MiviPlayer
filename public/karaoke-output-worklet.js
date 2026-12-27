import './karaoke-audio-core.js';
class KaraokeOutput extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name:'voice', defaultValue:0, minValue:0, maxValue:1, automationRate:'a-rate' },{ name:'master',defaultValue:1,minValue:0,maxValue:1,automationRate:'a-rate' }]; }
  constructor() {
    super(); this.core = new globalThis.MiviKaraokeAudioCore(sampleRate); this.counter = 0; this.heard = false; this.resetIn=0;this.pending=[];this.generation=0;
    this.port.onmessage = ({data}) => {
      try {
        if(data.reset){this.generation=data.generation;this.pending=[];this.heard=false;if(this.core.rendered>0)this.resetIn=441;else this.core.reset();}
        else if(data.generation!==this.generation)return;
        else if(this.resetIn>0){if(this.pending.length>=4)throw Error('reset queue');this.pending.push(data);}
        else this.core.push(data);
      }
      catch { this.port.postMessage({ error:true,generation:this.generation }); }
    };
  }
  process(_input, outputs, parameters) {
    const out=outputs[0];if(out.length<2)return true;
    const metrics=this.core.render(out,parameters.voice,parameters.master);
    if(this.resetIn>0){for(let i=0;i<out[0].length;i++){const gain=Math.max(0,this.resetIn/441);out[0][i]*=gain;out[1][i]*=gain;this.resetIn=Math.max(0,this.resetIn-1)}if(this.resetIn===0){this.core.reset();for(const packet of this.pending)this.core.push(packet);this.pending=[];}return true;}
    if(metrics.renderedFrames>0&&!this.heard){this.heard=true;this.port.postMessage({...metrics,generation:this.generation,firstOutputContextTime:currentTime});}
    else if(++this.counter%16===0)this.port.postMessage({...metrics,generation:this.generation});
    return true;
  }
}
registerProcessor('mivi-karaoke-output',KaraokeOutput);
