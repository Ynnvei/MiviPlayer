import { memo } from 'react'
import Cover, { CoverMotionContext } from './OfficialCover'
import type { MediaItem } from './types'
export default memo(function SidebarPlaylists({ items, selected, onOpen, onHint }: { items: MediaItem[]; selected: string; onOpen: (item: MediaItem) => void; onHint:(item:MediaItem,active?:boolean)=>void }) {
  return <CoverMotionContext.Provider value={false}><div className="sidebar-playlists">{items.map(item => <button className={selected === item.key ? 'sidebar-playlist-current' : ''} aria-current={selected === item.key ? 'page' : undefined} key={item.key} onPointerEnter={()=>onHint(item)} onPointerLeave={()=>onHint(item,false)} onFocus={()=>onHint(item)} onBlur={()=>onHint(item,false)} onClick={() => onOpen(item)} title={item.title} aria-label={item.title}><Cover item={item} /><b>{item.title}</b></button>)}</div></CoverMotionContext.Provider>
})
