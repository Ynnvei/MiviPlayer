import { test,expect } from '@playwright/test'

test('production mesh has matching Canvas/WebGL output, stable pause, and reversible cover changes',async({page})=>{
 await page.goto('/');await page.clock.install()
 await page.evaluate(async()=>{
  const {createMeshFlow}=await import('/src/artworkMeshFlow.ts' as string),{extractMeshPalette}=await import('/src/artworkMeshPalette.ts' as string)
  const make=(colors:number[][])=>extractMeshPalette(Uint8ClampedArray.from(Array.from({length:4096},(_,i)=>[...colors[i%colors.length],255]).flat()))!
  const palettes=[make([[220,40,65],[30,170,70],[5,5,7],[210,201,190]]),make([[30,50,190],[200,160,70],[15,20,50]])]
  const fixtures=[false,true].map(fallback=>{
   const host=document.createElement('div');host.style.cssText='position:fixed;width:640px;height:360px;inset:0;z-index:9999';const canvas=document.createElement('canvas');host.append(canvas);document.body.append(host)
   if(fallback)Object.defineProperty(canvas,'getContext',{value:function(kind:string,opts?:unknown){return kind==='webgl'?null:HTMLCanvasElement.prototype.getContext.call(this,kind as any,opts as any)}})
   const flow=createMeshFlow(canvas,false,120);flow.palette(palettes[0]);return {host,canvas,flow}
  })
  ;(window as any).__mesh={fixtures,palettes,sample:()=>fixtures.map(({host,canvas})=>{
   const source=host.querySelector<HTMLCanvasElement>('.artwork-background-fallback')||canvas,c=document.createElement('canvas');c.width=96;c.height=54;const ctx=c.getContext('2d')!;ctx.drawImage(source,0,0,96,54);return [...ctx.getImageData(0,0,96,54).data]
  })}
 })
 await page.clock.runFor(100)
 const difference=()=>page.evaluate(()=>{const [a,b]=(window as any).__mesh.sample();return a.reduce((s:number,v:number,i:number)=>s+Math.abs(v-b[i]),0)/a.length})
 expect(await difference()).toBeLessThan(3)
 const initial=await page.evaluate(()=>(window as any).__mesh.sample())
 await page.evaluate(()=>(window as any).__mesh.fixtures.forEach((f:any)=>f.flow.moving(true)));await page.clock.runFor(1500)
 expect(await difference()).toBeLessThan(3)
 expect(await page.evaluate(()=>(window as any).__mesh.sample())).not.toEqual(initial)
 await page.evaluate(()=>{const m=(window as any).__mesh;m.fixtures.forEach((f:any)=>f.flow.palette(m.palettes[1]))});await page.clock.runFor(200)
 await page.evaluate(()=>{const m=(window as any).__mesh;m.fixtures.forEach((f:any)=>f.flow.palette(m.palettes[0]))});await page.clock.runFor(2800)
 expect(await difference()).toBeLessThan(3)
 await page.evaluate(()=>(window as any).__mesh.fixtures.forEach((f:any)=>f.flow.moving(false)));await page.clock.runFor(50)
 const stopped=await page.evaluate(()=>(window as any).__mesh.sample());await page.clock.runFor(500)
 expect(await page.evaluate(()=>(window as any).__mesh.sample())).toEqual(stopped)
 await page.evaluate(()=>(window as any).__mesh.fixtures.forEach((f:any)=>{f.flow.dispose();f.host.remove()}))
})

test('production scheduler respects the 60/120 ceiling with no image texture uploads',async({page})=>{
 await page.goto('/')
 const result=await page.evaluate(async()=>{
  const {createMeshFlow}=await import('/src/artworkMeshFlow.ts' as string)
  const raf=window.requestAnimationFrame,cancel=window.cancelAnimationFrame,queue=new Map<number,FrameRequestCallback>();let id=0
  window.requestAnimationFrame=callback=>{queue.set(++id,callback);return id};window.cancelAnimationFrame=key=>{queue.delete(key)}
  try{return [60,120].map(rate=>{
   const host=document.createElement('div');host.style.cssText='width:640px;height:360px;position:fixed;inset:0';const canvas=document.createElement('canvas');host.append(canvas);document.body.append(host)
   const gl=canvas.getContext('webgl')!,draw=gl.drawElements.bind(gl),texture=gl.texImage2D.bind(gl);let draws=0,uploads=0
   Object.defineProperty(gl,'drawElements',{value:(...args:Parameters<typeof gl.drawElements>)=>{draws++;draw(...args)}})
   Object.defineProperty(gl,'texImage2D',{value:(...args:any[])=>{uploads++;(texture as any)(...args)}})
   const flow=createMeshFlow(canvas,true,rate),start=performance.now()
   for(let i=0;i<120;i++){const callbacks=[...queue.values()];queue.clear();callbacks.forEach(callback=>callback(start+i*1000/120))}
   flow.dispose();host.remove();queue.clear();return {draws,uploads}
  })}finally{window.requestAnimationFrame=raf;window.cancelAnimationFrame=cancel}
 })
 expect(result[0].draws).toBeGreaterThanOrEqual(59);expect(result[0].draws).toBeLessThanOrEqual(62)
 expect(result[1].draws).toBeGreaterThanOrEqual(118);expect(result[1].draws).toBeLessThanOrEqual(121)
 expect(result.every(r=>r.uploads===0)).toBeTruthy()
})
