// Audio sink: a stereo ring buffer fed with Int16 chunks; reports how many frames it has played.
class Sink extends AudioWorkletProcessor{
  constructor(){super();this.cap=32768;this.buf=new Float32Array(this.cap*2);this.r=this.w=this.played=this.told=0;
    this.port.onmessage=e=>{const s=e.data;if(!s){this.r=this.w;return}
      for(let i=0;i<s.length&&this.w-this.r<this.cap;i+=2){const k=this.w++%this.cap*2;this.buf[k]=s[i]/32768;this.buf[k+1]=s[i+1]/32768}}}
  process(_,[o]){const L=o[0],R=o[1]||o[0];
    for(let i=0;i<L.length;i++)if(this.r<this.w){const k=this.r++%this.cap*2;L[i]=this.buf[k];R[i]=this.buf[k+1]}
    // Report what is still queued, so the page never drifts from the real buffer.
    if((this.played+=L.length)-this.told>=512){this.told=this.played;this.port.postMessage(this.w-this.r)}
    return true}}
registerProcessor('sink',Sink);
