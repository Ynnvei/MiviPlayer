import fs from 'node:fs/promises'
import path from 'node:path'
const root = new URL('../', import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, '')
const dest = path.join(decodeURIComponent(root), 'public/artwork')
await fs.mkdir(dest, { recursive: true })
const terms = ['Billie Eilish BIRDS OF A FEATHER','Taylor Swift cardigan','Sabrina Carpenter Espresso','The Weeknd Out of Time','SZA Snooze','Coldplay Sparks','Laufey From The Start','Daft Punk Instant Crush']
const colors = [['#172b47','#32777f','#768ba0','#0a1424'],['#65645b','#c5bfb0','#969b8a','#363b38'],['#6a4354','#b57f77','#d5b7a8','#473b5b'],['#371c29','#8a2c35','#df7b46','#242139'],['#182c4a','#335175','#a6bdcf','#172139'],['#c48336','#eac557','#77682a','#403b21'],['#39291e','#765c40','#bfa67c','#453b36'],['#332b30','#9e7b45','#cbad76','#1a2835']]
const results=[]
for (let i=0;i<terms.length;i++) {
 try {
  const res=await fetch('https://itunes.apple.com/search?'+new URLSearchParams({term:terms[i],entity:'song',limit:'1',country:'us'}), { signal: AbortSignal.timeout(25000) })
  const item=(await res.json()).results[0]
  if(!item) throw new Error('No match')
  const artwork=item.artworkUrl100.replace('100x100bb','800x800bb')
  const img=await fetch(artwork, {signal:AbortSignal.timeout(20000)})
  if(!img.ok) throw new Error('Artwork unavailable')
  await fs.writeFile(path.join(dest,`${item.trackId}.jpg`),Buffer.from(await img.arrayBuffer()))
  results.push({id:String(item.trackId),title:item.trackName,artist:item.artistName,album:item.collectionName,artwork:`./artwork/${item.trackId}.jpg`,src:item.previewUrl,duration:30,fullDuration:Math.round(item.trackTimeMillis/1000),source:'preview',genre:item.primaryGenreName,year:item.releaseDate.slice(0,4),url:item.trackViewUrl,colors:colors[i]})
  console.log('Prepared:',item.artistName,item.trackName)
 } catch(error) {console.error('Could not prepare',terms[i],error.message)}
}
await fs.writeFile(path.join(decodeURIComponent(root),'src/catalog.json'),JSON.stringify(results,null,2)+'\n')
