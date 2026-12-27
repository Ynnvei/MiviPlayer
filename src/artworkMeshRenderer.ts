import { tessellate } from './artworkMesh'
import type { MeshState } from './artworkMesh'

// Both backends consume the same forward-tessellated Bezier surface. Canvas
// rasterizes those triangles; it does not revert to a warped cover texture.
export function createMeshRenderer(canvas:HTMLCanvasElement){
 let gl:WebGLRenderingContext|null=null,program:WebGLProgram|null=null
 let vertexBuffer:WebGLBuffer|null=null,indexBuffer:WebGLBuffer|null=null
 const shaders:WebGLShader[]=[]
 try{
  gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,preserveDrawingBuffer:true})
  if(gl){
   const compile=(kind:number,text:string)=>{const s=gl!.createShader(kind)!;shaders.push(s);gl!.shaderSource(s,text);gl!.compileShader(s);if(!gl!.getShaderParameter(s,gl!.COMPILE_STATUS))throw Error('Mesh shader unavailable');return s}
   program=gl.createProgram()!
   gl.attachShader(program,compile(gl.VERTEX_SHADER,'attribute vec2 point;attribute vec3 color;varying vec3 rgb;void main(){rgb=color;gl_Position=vec4(point.x*2.-1.,1.-point.y*2.,0.,1.);}'))
   gl.attachShader(program,compile(gl.FRAGMENT_SHADER,'precision mediump float;varying vec3 rgb;void main(){gl_FragColor=vec4(rgb,1.);}'))
   gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Mesh program unavailable');gl.useProgram(program)
   vertexBuffer=gl.createBuffer();indexBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,vertexBuffer)
   for(const [name,size,offset]of [['point',2,0],['color',3,8]] as const){const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,20,offset)}
  }
 }catch{if(gl&&program)gl.deleteProgram(program);program=null}
 const fallback=program?null:document.createElement('canvas')
 if(fallback){fallback.className='artwork-background-fallback';canvas.after(fallback);canvas.style.display='none'}
 const ctx=fallback?.getContext('2d',{alpha:false}),sample=ctx?document.createElement('canvas'):null,sampleCtx=sample?.getContext('2d',{alpha:false})
 let image:ImageData|undefined,topology=''
 const resize=(width:number,height:number)=>{
  canvas.width=width;canvas.height=height;gl?.viewport(0,0,width,height)
  if(fallback&&sample&&sampleCtx){fallback.width=width;fallback.height=height;sample.width=192;sample.height=Math.max(72,Math.round(192*height/width));image=sampleCtx.createImageData(sample.width,sample.height)}
 }
 const render=(state:MeshState)=>{
  const {vertices:v,indices}=tessellate(state)
  if(gl&&program){
   gl.bindBuffer(gl.ARRAY_BUFFER,vertexBuffer);gl.bufferData(gl.ARRAY_BUFFER,v,gl.DYNAMIC_DRAW);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer)
   const key=state.columns+'x'+state.rows;if(key!==topology){gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);topology=key}
   gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0)
  }else if(ctx&&fallback&&sample&&sampleCtx&&image){
   const {width:w,height:h,data}=image;data.fill(0);for(let i=3;i<data.length;i+=4)data[i]=255
   for(let k=0;k<indices.length;k+=3){
    const a=indices[k]*5,b=indices[k+1]*5,c=indices[k+2]*5
    const ax=v[a]*w,ay=v[a+1]*h,bx=v[b]*w,by=v[b+1]*h,cx=v[c]*w,cy=v[c+1]*h,den=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
    if(den<=.0000001)continue
    const x0=Math.max(0,Math.floor(Math.min(ax,bx,cx))),x1=Math.min(w-1,Math.ceil(Math.max(ax,bx,cx))),y0=Math.max(0,Math.floor(Math.min(ay,by,cy))),y1=Math.min(h-1,Math.ceil(Math.max(ay,by,cy)))
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
     const u=((by-cy)*(x+.5-cx)+(cx-bx)*(y+.5-cy))/den,s=((cy-ay)*(x+.5-cx)+(ax-cx)*(y+.5-cy))/den,t=1-u-s
     if(u<-.000001||s<-.000001||t<-.000001)continue
     const i=(y*w+x)*4;for(let channel=0;channel<3;channel++)data[i+channel]=(v[a+2+channel]*u+v[b+2+channel]*s+v[c+2+channel]*t)*255
    }
   }
   sampleCtx.putImageData(image,0,0);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(sample,0,0,fallback.width,fallback.height)
  }
 }
 return {gpu:!!program,resize,render,dispose(){fallback?.remove();canvas.style.removeProperty('display');if(gl){shaders.forEach(s=>gl!.deleteShader(s));if(vertexBuffer)gl.deleteBuffer(vertexBuffer);if(indexBuffer)gl.deleteBuffer(indexBuffer);if(program)gl.deleteProgram(program)}}}
}
