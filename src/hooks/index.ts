import { useState, useEffect, useMemo } from 'react'
import { debounce } from 'es-toolkit'
import { readStorageString, writeStorageString } from '../utils/storage'
import { loadPinyinEngine } from '../utils/pinyinMatch'

export function useDebouncedValue<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value)

  // 仅 delay 变化时重建 debounce 实例，避免每次 value 变化都创建新对象
  const debouncedSet = useMemo(() => debounce(setDebouncedValue, delay), [delay])

  useEffect(() => {
    debouncedSet(value)
    return () => debouncedSet.cancel()
  }, [value, debouncedSet])

  return debouncedValue
}

/**
 * 「清空当前视图搜索词」事件名。
 *
 * ESC 清空搜索必须走状态而不是直接改 DOM：受控 input 的 `value` 被 React 的
 * value tracker 跟踪，直接赋值后派发 `input` 事件时 React 会认为值没变，
 * 不触发 onChange —— 搜索词实际不会被清空。由 [`usePersistedSearch`] 订阅。
 */
export const CLEAR_SEARCH_EVENT = 'jlocal:clear-search'

/**
 * 「请求关闭歌词页」事件名。
 *
 * 歌词页的退场是一段 200ms 淡出动画，真正的卸载由 LyricsView 自己在动画结束后
 * 回调 `onClose`。外部（App）若直接改 `showLyrics` 会让歌词页瞬间消失、动画丢失，
 * 所以统一派发事件，由 LyricsView 走自己的 `handleClose`。
 */
export const CLOSE_LYRICS_EVENT = 'jlocal:close-lyrics'

/** Agent 触发「正在播放」定位：由当前可见视图自行滚动到当前歌曲 / 专辑 / 歌手 / 歌单 */
export const LOCATE_CURRENT_EVENT = 'jlocal:locate-current'

/**
 * 侧栏重新点击「本地 / 我喜欢」时，让当前列表回到顶部。
 * 切到这两个列表不应该等同于点了「正在播放」自动定位当前歌曲。
 */
export const RESET_SONG_LIST_SCROLL_EVENT = 'jlocal:reset-song-list-scroll'

/**
 * 按视图 key 持久化搜索词到 sessionStorage，切换视图再切回时搜索词不丢失。
 * 与 useSongSort 的持久化策略对齐。
 */
export function usePersistedSearch(viewKey: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => {
    return readStorageString('session', `search:${viewKey}`) ?? ''
  })

  useEffect(() => {
    writeStorageString('session', `search:${viewKey}`, value)
  }, [viewKey, value])

  // 输入或恢复持久化搜索词时按需加载拼音词典（词典本身不进入首屏包）
  useEffect(() => {
    if (!value) return
    void loadPinyinEngine().catch(() => {})
  }, [value])

  // ESC 清空搜索：App 统一派发事件，当前挂载的视图自行响应
  useEffect(() => {
    const clear = () => setValue('')
    window.addEventListener(CLEAR_SEARCH_EVENT, clear)
    return () => window.removeEventListener(CLEAR_SEARCH_EVENT, clear)
  }, [])

  return [value, setValue]
}

export { useSongSort } from './useSongSort'
export type {
  TitleSortType,
  ArtistSortType,
  AlbumSortType,
  LikeSortType,
  PlayCountSortType,
  DurationSortType,
} from './useSongSort'
export { useInView } from './useInView'
export { usePointerHint } from './usePointerHint'
export type { PointerHintPosition } from './usePointerHint'
export { useCurrentLyricLine, useCurrentLyricWindow } from './useCurrentLyricLine'
export type { LyricWindow } from './useCurrentLyricLine'
export { useUpdateCheck } from './useUpdateCheck'
export { useScanProgress } from './useScanProgress'
export {
  usePlayerBarSurface,
  usePlayerBarSurfaceVars,
  raisedPlayerBarSurface,
  DEFAULT_PLAYER_BAR_SURFACE,
} from './usePlayerBarSurface'

export {
  useLyricOffsetValue,
  setLyricOffsetMs,
  formatLyricOffset,
  LYRIC_OFFSET_STEP_MS,
  MIN_LYRIC_OFFSET_MS,
  MAX_LYRIC_OFFSET_MS,
} from './useLyricOffset'
