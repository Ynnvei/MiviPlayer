// Forward bicubic Hermite patches, equivalent to cubic Bezier patches with
// controls p +/- tangent/3. No image/UV/sampler is accepted by this renderer.
export type MeshState={columns:number;rows:number;points:number[][];colors:number[][];tension?:number}
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x))
const steps=20
const basis=(t:number)=>[2*t*t*t-3*t*t+1,t*t*t-2*t*t+t,-2*t*t*t+3*t*t,t*t*t-t*t]
const ease=(t:number)=>t*t*(3-2*t)

export function patchTangents(state:MeshState){
 const {columns:w,rows:h,points:p}=state,t=state.tension??1
 const at=(x:number,y:number)=>p[clamp(y,0,h-1)*w+clamp(x,0,w-1)]
 const dx:number[][]=[],dy:number[][]=[],dxy:number[][]=[]
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const l=at(x-1,y),r=at(x+1,y),u=at(x,y-1),d=at(x,y+1),sx=x===0||x===w-1?1:2,sy=y===0||y===h-1?1:2
  dx.push([t*(r[0]-l[0])/sx,t*(r[1]-l[1])/sx]);dy.push([t*(d[0]-u[0])/sy,t*(d[1]-u[1])/sy])
  const tl=at(x-1,y-1),tr=at(x+1,y-1),bl=at(x-1,y+1),br=at(x+1,y+1)
  dxy.push([t*t*(br[0]-bl[0]-tr[0]+tl[0])/(sx*sy),t*t*(br[1]-bl[1]-tr[1]+tl[1])/(sx*sy)])
 }
 return {dx,dy,dxy}
}

export function tessellate(state:MeshState){
 const {columns:w,rows:h,points:p,colors}=state,{dx,dy,dxy}=patchTangents(state)
 const width=(w-1)*steps+1,height=(h-1)*steps+1,vertices=new Float32Array(width*height*5)
 for(let row=0;row<height;row++)for(let col=0;col<width;col++){
  const gx=col/steps,gy=row/steps,x=Math.min(w-2,Math.floor(gx)),y=Math.min(h-2,Math.floor(gy)),u=gx-x,v=gy-y,bx=basis(u),by=basis(v)
  const ids=[y*w+x,y*w+x+1,(y+1)*w+x,(y+1)*w+x+1]
  let px=0,py=0
  for(let j=0;j<2;j++)for(let i=0;i<2;i++){
   const id=ids[j*2+i],a=bx[i*2]*by[j*2],b=bx[i*2+1]*by[j*2],c=bx[i*2]*by[j*2+1],d=bx[i*2+1]*by[j*2+1]
   px+=p[id][0]*a+dx[id][0]*b+dy[id][0]*c+dxy[id][0]*d
   py+=p[id][1]*a+dx[id][1]*b+dy[id][1]*c+dxy[id][1]*d
  }
  const su=ease(u),sv=ease(v),weights=[(1-su)*(1-sv),su*(1-sv),(1-su)*sv,su*sv],rgb=[0,0,0]
  // Local interpolation preserves endpoint hues and never involves remote
  // swatches. A bounded peak correction protects junction exposure.
  let peak=0
  for(let j=0;j<4;j++){const color=colors[ids[j]];for(let c=0;c<3;c++)rgb[c]+=color[c]*weights[j];peak+=Math.max(...color)*weights[j]}
  const high=Math.max(...rgb),gain=high>.000001?peak/high:1,k=(row*width+col)*5
  vertices[k]=px;vertices[k+1]=py
  for(let c=0;c<3;c++)vertices[k+2+c]=clamp(rgb[c]*gain,0,1)
 }
 const indices=new Uint16Array((width-1)*(height-1)*6);let n=0
 for(let y=0;y<height-1;y++)for(let x=0;x<width-1;x++){const i=y*width+x;indices.set([i,i+1,i+width,i+1,i+width+1,i+width],n);n+=6}
 return {vertices,indices,width,height}
}

