import {
  useCallback,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  type SetStateAction,
} from 'react'
import type { Song } from '../types'
import type { ReactVirtualizer } from '@tanstack/react-virtual'
import { useSongMenuStore } from '../stores/songMenuStore'
import { isImeComposing } from '../utils/keyboard'

interface UseSongListKeyboardOptions {
  songsRef: RefObject<Song[]>
  activeIndexRef: RefObject<number>
  setActiveIndex: (index: number) => void
  lastSelectedIndexRef: RefObject<number>
  selectedPathsRef: RefObject<Set<string>>
  scrollerRef: RefObject<HTMLDivElement | null>
  virtualizer: ReactVirtualizer<HTMLDivElement, Element>
  onPlay: (song: Song) => void
  onBatchRemoveFromPlaylist?: (paths: string[]) => void
  setSelectedPaths: Dispatch<SetStateAction<Set<string>>>
}

/**
 * 列表键盘导航：方向键 / Home / End / PageUp / PageDown 移动活动行，
 * Shift 扩展选择，Enter 播放，Cmd/Ctrl+A 全选，Shift+F10 / ContextMenu 打开右键菜单。
 */
export function useSongListKeyboard({
  songsRef,
  activeIndexRef,
  setActiveIndex,
  lastSelectedIndexRef,
  selectedPathsRef,
  scrollerRef,
  virtualizer,
  onPlay,
  onBatchRemoveFromPlaylist,
  setSelectedPaths,
}: UseSongListKeyboardOptions) {
  const openSongMenu = useSongMenuStore((s) => s.open)

  const handleListKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return
      if (isImeComposing(e)) return
      const currentSongs = songsRef.current
      if (currentSongs.length === 0) return

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        e.stopPropagation()
        setSelectedPaths(new Set(currentSongs.map((song) => song.path)))
        return
      }

      const current = activeIndexRef.current
      if (e.key === 'Enter') {
        if (current >= 0 && current < currentSongs.length) {
          e.preventDefault()
          e.stopPropagation()
          onPlay(currentSongs[current])
        }
        return
      }

      if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') {
        if (current < 0 || current >= currentSongs.length) return
        e.preventDefault()
        e.stopPropagation()
        const song = currentSongs[current]
        const selected = selectedPathsRef.current
        const targets = selected.has(song.path)
          ? currentSongs.filter((s) => selected.has(s.path))
          : [song]
        const row = scrollerRef.current?.querySelector(
          `[data-song-index="${current}"]`
        ) as HTMLElement | null
        const rect = row?.getBoundingClientRect()
        openSongMenu({
          songs: targets,
          x: rect ? rect.left + rect.width / 2 : window.innerWidth / 2,
          y: rect ? rect.bottom : window.innerHeight / 2,
          onRemoveFromPlaylist: onBatchRemoveFromPlaylist,
        })
        return
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return
      let next = -1
      if (e.key === 'ArrowDown')
        next = current < 0 ? 0 : Math.min(currentSongs.length - 1, current + 1)
      else if (e.key === 'ArrowUp')
        next = current < 0 ? currentSongs.length - 1 : Math.max(0, current - 1)
      else if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = currentSongs.length - 1
      else if (e.key === 'PageDown')
        next = Math.min(currentSongs.length - 1, (current < 0 ? 0 : current) + 10)
      else if (e.key === 'PageUp')
        next = Math.max(0, (current < 0 ? currentSongs.length - 1 : current) - 10)
      if (next < 0) return

      e.preventDefault()
      e.stopPropagation()
      setActiveIndex(next)
      activeIndexRef.current = next
      virtualizer.scrollToIndex(next, { align: 'auto' })

      if (e.shiftKey) {
        const anchor =
          lastSelectedIndexRef.current >= 0
            ? lastSelectedIndexRef.current
            : current >= 0
              ? current
              : next
        const start = Math.min(anchor, next)
        const end = Math.max(anchor, next)
        setSelectedPaths((prev) => {
          const nextSelected = new Set(prev)
          for (let i = start; i <= end; i++) {
            const s = currentSongs[i]
            if (s) nextSelected.add(s.path)
          }
          return nextSelected
        })
        lastSelectedIndexRef.current = anchor
      } else {
        lastSelectedIndexRef.current = next
      }
    },
    [
      songsRef,
      activeIndexRef,
      setActiveIndex,
      lastSelectedIndexRef,
      selectedPathsRef,
      scrollerRef,
      virtualizer,
      onPlay,
      onBatchRemoveFromPlaylist,
      openSongMenu,
      setSelectedPaths,
    ]
  )

  return { handleListKeyDown }
}
