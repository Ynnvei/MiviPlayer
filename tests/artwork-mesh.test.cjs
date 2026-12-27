const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
const root=path.resolve(__dirname,'..'),source=require('esbuild').buildSync({stdin:{contents:"export {extractMeshPalette} from './src/artworkMeshPalette';export {artworkMeshState,mapMeshPalette} from './src/artworkMeshMotion';export {tessellate} from './src/artworkMesh';",resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false}).outputFiles[0].text;
const filename=path.join(__dirname,'mesh-module.cjs'),mod=new Module(filename);mod._compile(source,filename);const {extractMeshPalette,artworkMeshState,mapMeshPalette,tessellate}=mod.exports;
const pixels=colors=>Uint8ClampedArray.from(Array.from({length:4096},(_,i)=>[...colors[i%colors.length],255]).flat());
test('new background retains cover colours independently of its silhouette',()=>{
 const a=pixels([[220,30,55],[30,170,70],[5,5,7],[210,201,190]]),b=new Uint8ClampedArray(a.length);
 for(let i=0;i<4096;i++)b.set(a.subarray(i*4,i*4+4),(i*997%4096)*4);
 assert.deepEqual(extractMeshPalette(a),extractMeshPalette(b));assert.equal(extractMeshPalette(new Uint8ClampedArray(4096*4)),null);
});
test('arbitrary cover hues all earn colour roles without importing reference colours',()=>{
 const palette=extractMeshPalette(pixels([[220,30,55],[30,170,70],[5,5,7],[210,201,190],[60,80,220],[180,90,210],[230,160,30],[20,140,180]])),mapping=mapMeshPalette(palette);
 assert.equal(palette.roles.length,8);
 for(const role of palette.roles)assert(mapping.swatches.some(rgb=>rgb.every((v,c)=>Math.abs(v-role.rgb[c])<1e-6)));
 for(const time of [0,6,23,180,3600,100000]){const state=artworkMeshState(time,mapping);for(const p of state.points)assert(p.every(Number.isFinite));for(const rgb of state.colors)assert(rgb.every(v=>Number.isFinite(v)&&v>=0&&v<=.98));}
});
test('monochrome and black covers stay monochrome with no artificial grey floor',()=>{
 for(const colors of [[[0,0,0]],[[5,5,5],[90,90,90],[230,230,230]]]){
  const palette=extractMeshPalette(pixels(colors)),mapping=mapMeshPalette(palette);
  for(const t of [0,3,19,34,180])for(const rgb of artworkMeshState(t,mapping).colors){assert(Math.max(...rgb)-Math.min(...rgb)<1e-6);if(colors.length===1)assert(rgb.every(v=>v===0));}
 }
});
test('continuous motion survives many loops without folded patches or a reset jump',()=>{
 const mapping=mapMeshPalette(extractMeshPalette(pixels([[220,30,55],[30,170,70],[5,5,7],[210,201,190]])));let min=Infinity;
 for(let t=0;t<=180;t+=.25){const {vertices:v,indices}=tessellate(artworkMeshState(t,mapping));for(let i=0;i<indices.length;i+=3){const a=indices[i]*5,b=indices[i+1]*5,c=indices[i+2]*5;min=Math.min(min,(v[b]-v[a])*(v[c+1]-v[a+1])-(v[b+1]-v[a+1])*(v[c]-v[a]));}}
 assert(min>0,'Mesh folds during the cycle: '+min);
 for(const t of [11,13,18,22,34,68,102]){
  const a=artworkMeshState(t-.0001,mapping),b=artworkMeshState(t+.0001,mapping);
  for(let i=0;i<a.points.length;i++)for(let c=0;c<2;c++)assert(Math.abs(a.points[i][c]-b.points[i][c])<.001);
  for(let i=0;i<a.colors.length;i++)for(let c=0;c<3;c++)assert(Math.abs(a.colors[i][c]-b.colors[i][c])<.001);
 }
});
