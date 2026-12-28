import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react'
import type { Song } from '../types'
import { useEscapeLayer } from './useEscapeLayer'
import { RESET_SONG_LIST_SCROLL_EVENT } from './index'

interface UseSongListSelectionOptions {
  songs: Song[]
  songsRef: RefObject<Song[]>
  scrollerRef: RefObject<HTMLDivElement | null>
  /** 普通点击（非多选 / Cmd / Shift）且无选区时的播放回调，已在组件层绑定 source */
  onPlay: (song: Song) => void
}

/**
 * 列表选区状态：多选模式、Cmd/Ctrl 单点切换、Shift 范围选、批量全选/反选/清空、
 * 内容失效清理与 Esc 清空。同时维护键盘活动行（activeIndex）与上次选中行索引。
 *
 * 选区用 ref 持有最新值，让传给 SongItem 的回调引用保持稳定，避免整列 memo 重渲染。
 */
export function useSongListSelection({
  songs,
  songsRef,
  scrollerRef,
  onPlay,
}: UseSongListSelectionOptions) {
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  // 显式多选模式：开启后整行点击 = 勾选，不依赖 Cmd / Shift 也能批量选择
  const [selectionMode, setSelectionMode] = useState(false)
  // 键盘导航 / 行点击的活动行
  const [activeIndex, setActiveIndex] = useState(-1)
  const activeIndexRef = useRef(-1)
  activeIndexRef.current = activeIndex
  const lastSelectedIndexRef = useRef<number>(-1)

  const selectedPathsRef = useRef(selectedPaths)
  selectedPathsRef.current = selectedPaths
  const selectionModeRef = useRef(selectionMode)
  selectionModeRef.current = selectionMode

  const clearSelection = useCallback(() => {
    setSelectedPaths(new Set())
    lastSelectedIndexRef.current = -1
    setSelectionMode(false)
  }, [])

  // 侧栏重复点击「本地 / 我喜欢」：只回到顶部并退出多选，不调用「正在播放」定位
  useEffect(() => {
    const onResetScroll = () => {
      const el = scrollerRef.current
      if (el) el.scrollTop = 0
      clearSelection()
      setActiveIndex(-1)
      activeIndexRef.current = -1
    }
    window.addEventListener(RESET_SONG_LIST_SCROLL_EVENT, onResetScroll)
    return () => window.removeEventListener(RESET_SONG_LIST_SCROLL_EVENT, onResetScroll)
  }, [clearSelection, scrollerRef])

  // ESC 清空选择 / 退出多选模式（Esc 分层栈顶层：优先于详情返回 / 清空搜索）
  useEscapeLayer(selectionMode || selectedPaths.size > 0, clearSelection)

  // 列表**内容**变化（搜索/排序/扫描）时清空选择，避免选中不存在的歌。
  // 依赖用「路径序列」而不是 `songs` 引用：上游任何导致数组重建但内容相同的
  // 操作（例如点赞触发的重排）都不该清掉用户的多选。
  // Activity 隐藏后恢复会重新执行 effect；路径序列未变（只是切页回来）时保留选区与活动行。
  const songPathsKey = useMemo(() => songs.map((s) => s.path).join('\n'), [songs])
  const lastSongPathsKeyRef = useRef(songPathsKey)
  useEffect(() => {
    if (lastSongPathsKeyRef.current === songPathsKey) return
    lastSongPathsKeyRef.current = songPathsKey
    clearSelection()
    setActiveIndex(-1)
    activeIndexRef.current = -1
  }, [songPathsKey, clearSelection])

  /** 行首复选框 / 多选模式整行点击：切换单首；Shift+点击从上次位置范围勾选 */
  const handleToggleSelect = useCallback(
    (song: Song, index: number, e: ReactMouseEvent) => {
      e.stopPropagation()
      setActiveIndex(index)
      activeIndexRef.current = index
      scrollerRef.current?.focus({ preventScroll: true })
      if (e.shiftKey && lastSelectedIndexRef.current >= 0) {
        const start = Math.min(lastSelectedIndexRef.current, index)
        const end = Math.max(lastSelectedIndexRef.current, index)
        setSelectedPaths((prev) => {
          const next = new Set(prev)
          for (let i = start; i <= end; i++) {
            const s = songsRef.current[i]
            if (s) next.add(s.path)
          }
          return next
        })
        return
      }
      setSelectedPaths((prev) => {
        const next = new Set(prev)
        if (next.has(song.path)) next.delete(song.path)
        else next.add(song.path)
        return next
      })
      lastSelectedIndexRef.current = index
    },
    [scrollerRef, songsRef]
  )

  const toggleSelectionMode = useCallback(() => {
    if (selectionModeRef.current) {
      clearSelection()
    } else {
      setSelectionMode(true)
    }
  }, [clearSelection])

  /**
   * 处理 SongItem 点击：
   * - 多选模式：整行点击 = 勾选/取消勾选（Shift 连选）
   * - Cmd/Ctrl+Click：切换单首选中
   * - Shift+Click：从上次点击位置到当前范围选中
   * - 普通 Click：若已有选中则清空选中；否则触发原播放
   */
  const handleItemClick = useCallback(
    (song: Song, index: number, e: ReactMouseEvent) => {
      setActiveIndex(index)
      activeIndexRef.current = index
      scrollerRef.current?.focus({ preventScroll: true })
      if (selectionModeRef.current) {
        handleToggleSelect(song, index, e)
        return
      }

      const cmd = e.metaKey || e.ctrlKey
      const shift = e.shiftKey

      if (cmd) {
        e.stopPropagation()
        setSelectedPaths((prev) => {
          const next = new Set(prev)
          if (next.has(song.path)) next.delete(song.path)
          else next.add(song.path)
          return next
        })
        lastSelectedIndexRef.current = index
        return
      }

      if (shift && lastSelectedIndexRef.current >= 0) {
        e.stopPropagation()
        const start = Math.min(lastSelectedIndexRef.current, index)
        const end = Math.max(lastSelectedIndexRef.current, index)
        // L1 修复：用 functional update 避免快速连击丢失更新
        setSelectedPaths((prev) => {
          const next = new Set(prev)
          for (let i = start; i <= end; i++) {
            const s = songsRef.current[i]
            if (s) next.add(s.path)
          }
          return next
        })
        return
      }

      // 普通 click：有选中则清空，否则直接播放
      if (selectedPathsRef.current.size > 0) {
        e.stopPropagation()
        clearSelection()
        return
      }
      onPlay(song)
    },
    [clearSelection, handleToggleSelect, onPlay, scrollerRef, songsRef]
  )

  const selectAll = useCallback(() => {
    setSelectedPaths(new Set(songsRef.current.map((song) => song.path)))
  }, [songsRef])

  const invertSelection = useCallback(() => {
    setSelectedPaths((prev) => {
      const next = new Set<string>()
      for (const song of songsRef.current) {
        if (!prev.has(song.path)) next.add(song.path)
      }
      return next
    })
  }, [songsRef])

  const selectedList = useMemo(() => Array.from(selectedPaths), [selectedPaths])
  const selectedSongs = useMemo(
    () => songs.filter((s) => selectedPaths.has(s.path)),
    [songs, selectedPaths]
  )

  return {
    selectedPaths,
    selectionMode,
    activeIndex,
    selectedPathsRef,
    selectionModeRef,
    activeIndexRef,
    lastSelectedIndexRef,
    selectedList,
    selectedSongs,
    clearSelection,
    toggleSelectionMode,
    setActiveIndex,
    handleToggleSelect,
    handleItemClick,
    selectAll,
    invertSelection,
    setSelectedPaths,
  }
}
