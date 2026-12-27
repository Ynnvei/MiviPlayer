import { memo, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import type { Playback } from '../playerTypes'
import { formatTime } from '../library'

const noSubscription = () => () => {}
export default memo(function PlaybackProgress({ player, radio, active, disabled }: { player: Playback; radio: boolean; active: boolean; disabled: boolean }) {
  const position = useSyncExternalStore(active ? player.clock?.subscribe || noSubscription : noSubscription, player.clock?.getSnapshot || (() => player.position))
  const { duration } = player
  return <div className="bar-progress">
    <input aria-label="播放进度" type="range" min="0" max={duration || 1} step=".1"
      value={Math.min(position, duration || 1)} disabled={disabled || radio}
      aria-valuetext={radio ? '电台直播' : formatTime(position) + '，共 ' + formatTime(duration)}
      onChange={event => void player.seek(+event.target.value)}
      style={{ '--progress': `${duration ? Math.min(100, position / duration * 100) : 0}%` } as CSSProperties} />
  </div>
})
