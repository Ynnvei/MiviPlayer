import { artistProfile, collectionTracks } from './catalog'
import type { ArtistProfile } from './catalog'
import { observeClientCache, peekClientCache, readClientCache, writeClientCache } from './localCache'
import type { MediaItem } from './types'
export type CollectionData = MediaItem[]|ArtistProfile
type Entry={data?:CollectionData;at:number;complete:boolean;task?:Promise<CollectionData>;listeners:Set<(data:CollectionData)=>void>}
const memory=new Map<string,Entry>(),blocked=new Set<string>()
const libraryUpdated=new Map<string,number>()
const freshAge=10*60000
export const collectionKey=(item:MediaItem,region:string)=>`${item.kind==='artist'&&!item.libraryGroup?'artist':'tracks'}:${region}:${item.key}`
const idFor=(scope:string,item:MediaItem,region:string)=>`${scope}:${collectionKey(item,region)}`
function remember(id:string,entry:Entry){memory.delete(id);memory.set(id,entry);if(memory.size>70)for(const [key,value]of memory){if(memory.size<=70)break;if(!value.task)memory.delete(key)}}
export function peekCollection(scope:string,item:MediaItem,region:string):CollectionData|undefined {return blocked.has(scope)?undefined:memory.get(idFor(scope,item,region))?.data||peekClientCache<CollectionData>(scope,collectionKey(item,region))?.data}
observeClientCache(change=>{
  if(!change.key){blocked.add(change.scope);for(const key of memory.keys())if(key.startsWith(change.scope+':'))memory.delete(key);return}
  if(change.key==='library'){libraryUpdated.set(change.scope,change.record?.at||Date.now());for(const [key,entry]of memory)if(key.startsWith(change.scope+':')){entry.complete=false;entry.at=0};return}
  if(!/^(?:tracks|artist):/.test(change.key)||!change.record)return
  const id=`${change.scope}:${change.key}`,entry=memory.get(id)||{at:0,complete:false,listeners:new Set()}
  entry.data=change.record.data;entry.at=change.record.at;entry.complete=true;remember(id,entry)
})
export async function loadCollection(scope:string,item:MediaItem,region:string,progress?:(data:CollectionData)=>void,previewOnly=false):Promise<CollectionData>{
  if(blocked.has(scope))throw Error('这个账号连接已退出。')
  const id=idFor(scope,item,region),entry=memory.get(id)||{at:0,complete:false,listeners:new Set<(data:CollectionData)=>void>()}
  remember(id,entry)
  if(progress)entry.listeners.add(progress)
  const emit=(data:CollectionData)=>{entry.data=data;if(!blocked.has(scope))entry.listeners.forEach(listener=>listener(data))}
  const compatible = (data: CollectionData) => item.kind !== 'artist' || !Array.isArray(data) && (data.viewsVersion || 0) >= 2
  try{
    if(entry.data&&progress)progress(entry.data)
    if(!item.favoritesPlaylist&&entry.complete&&Date.now()-entry.at<freshAge&&entry.data&&compatible(entry.data))return entry.data
    if(entry.task){const data=await entry.task;if(!previewOnly&&!entry.complete)return await loadCollection(scope,item,region,progress);return data}
    entry.task=(async()=>{
      if(!entry.data&&scope){const saved=await readClientCache<CollectionData>(scope,collectionKey(item,region));if(blocked.has(scope))throw Error('这个账号连接已退出。');if(saved){entry.at=saved.at;entry.complete=true;emit(saved.data);if(!item.favoritesPlaylist&&compatible(saved.data)&&Date.now()-saved.at<freshAge&&saved.at>=(libraryUpdated.get(scope)||0))return saved.data}}
      let complete=true
      const data=item.kind==='artist'?await artistProfile(item,region):await collectionTracks(item,region,(items,done)=>{complete=done;emit(items)},previewOnly?1:Infinity)
      if(blocked.has(scope))throw Error('这个账号连接已退出。')
      entry.at=complete?Date.now():0;entry.complete=complete;emit(data);if(scope&&complete)void writeClientCache(scope,collectionKey(item,region),data);return data
    })().finally(()=>{entry.task=undefined})
    return await entry.task
  }finally{if(progress)entry.listeners.delete(progress)}
}
let prefetching=0
const intentions=new Map<string,ReturnType<typeof setTimeout>>()
export function hintCollection(scope:string,item:MediaItem,region:string){
  if(!scope||item.libraryGroup||!['album','playlist','artist'].includes(item.kind))return
  const id=idFor(scope,item,region);if(intentions.has(id)||memory.get(id)?.task)return
  const timer=setTimeout(()=>{intentions.delete(id);if(prefetching>=3||blocked.has(scope))return;prefetching++;void loadCollection(scope,item,region,undefined,true).catch(()=>{}).finally(()=>{prefetching--})},120)
  intentions.set(id,timer)
}
export function cancelCollectionHint(scope:string,item:MediaItem,region:string){const id=idFor(scope,item,region),timer=intentions.get(id);if(timer){clearTimeout(timer);intentions.delete(id)}}
