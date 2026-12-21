import { useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { usePlayerStore } from '../stores/playerStore'
import type { SongListHandle } from '../components/SongList'

/**
 * 列表视图的「正在播放」定位逻辑：
 * 点击标题栏按钮时滚动到当前播放歌曲并短暂高亮；不在当前列表（筛选 / 排序 / 不可见）时给出文字提示。
 */
export function useLocateCurrentSong(missingMessage = '当前播放的歌曲不在当前列表中') {
  const listRef = useRef<SongListHandle>(null)
  const currentSong = usePlayerStore((s) => s.currentSong)

  const locateCurrent = useCallback(() => {
    if (!currentSong) {
      toast('当前没有正在播放的歌曲')
      return
    }
    if (!listRef.current?.scrollToPath(currentSong.path)) {
      toast(missingMessage)
    }
  }, [currentSong, missingMessage])

  return { listRef, currentSong, locateCurrent }
}
