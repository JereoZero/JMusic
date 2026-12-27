import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import api from '../api'
import { usePlaylistStore } from '../stores/playlistStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../stores/playQueueStore'
import { useLibraryStore } from '../stores/libraryStore'
import { confirmDialog } from '../stores/dialogStore'
import type { PlaylistContextMenuState } from '../components/PlaylistContextMenu'
import { handleError } from '../utils/errorHandler'
import type { PlaylistSummary } from '../types'
import { notifyPlaylistPlayAll } from '../utils/playbackFeedback'

interface UsePlaylistsContextMenuOptions {
  /** 完整歌单列表：计算右键目标在列表中的位置，决定前移 / 后移是否可用 */
  playlists: PlaylistSummary[]
  /** 右键前移 / 后移持久化新顺序（来自拖拽排序 hook） */
  movePlaylistBy: (playlist: PlaylistSummary, delta: number) => Promise<void>
}

/**
 * 歌单卡片右键上下文菜单的全部回调：
 * 播放整单 / 追加到队列 / 切换封面 / 重命名 / 删除 / 复制 / 前移 / 后移。
 * 删除与复制回调同时复用于歌单详情页的操作入口，本 hook 只维护菜单状态与回调逻辑。
 */
export function usePlaylistsContextMenu({
  playlists,
  movePlaylistBy,
}: UsePlaylistsContextMenuOptions) {
  const deletePlaylist = usePlaylistStore((s) => s.deletePlaylist)
  const duplicatePlaylist = usePlaylistStore((s) => s.duplicatePlaylist)
  const openCover = usePlaylistDialogStore((s) => s.openCover)
  const openRename = usePlaylistDialogStore((s) => s.openRename)
  const playSong = usePlayerStore((s) => s.playSong)

  const [contextMenu, setContextMenu] = useState<PlaylistContextMenuState | null>(null)

  const handleDeletePlaylist = useCallback(
    async (playlist: PlaylistSummary) => {
      const confirmed = await confirmDialog({
        title: `删除歌单「${playlist.name}」？`,
        description: `歌单内的 ${playlist.song_count} 首歌曲不会从曲库删除，仅移除歌单记录。`,
        variant: 'danger',
        confirmText: '删除',
      })
      if (!confirmed) return
      try {
        await deletePlaylist(playlist.id)
        toast.success('已删除歌单')
      } catch (error) {
        handleError(error, '删除歌单')
      }
    },
    [deletePlaylist]
  )

  const handleDuplicatePlaylist = useCallback(
    async (playlist: PlaylistSummary) => {
      try {
        const copy = await duplicatePlaylist(playlist.id)
        toast.success(`已复制为「${copy.name}」`)
      } catch (error) {
        handleError(error, '复制歌单')
      }
    },
    [duplicatePlaylist]
  )

  const handleCardContextMenu = useCallback((playlist: PlaylistSummary, x: number, y: number) => {
    setContextMenu({ playlist, x, y })
  }, [])

  const closeContextMenu = useCallback(() => setContextMenu(null), [])

  const handleContextCover = useCallback(
    (playlist: PlaylistSummary) => {
      openCover(playlist)
    },
    [openCover]
  )

  const handleContextRename = useCallback(
    (playlist: PlaylistSummary) => {
      openRename(playlist)
    },
    [openRename]
  )

  const handleContextDelete = useCallback(
    (playlist: PlaylistSummary) => {
      void handleDeletePlaylist(playlist)
    },
    [handleDeletePlaylist]
  )

  const handleContextMoveBefore = useCallback(
    (playlist: PlaylistSummary) => {
      void movePlaylistBy(playlist, -1)
    },
    [movePlaylistBy]
  )

  const handleContextMoveAfter = useCallback(
    (playlist: PlaylistSummary) => {
      void movePlaylistBy(playlist, 1)
    },
    [movePlaylistBy]
  )

  // 右键「播放整个歌单」：拉取歌单曲目并按全局隐藏口径过滤后整单播放
  const handleContextPlayAll = useCallback(
    async (playlist: PlaylistSummary) => {
      try {
        const list = await api.getPlaylistSongs(playlist.id)
        const hidden = useLibraryStore.getState().hiddenPaths
        const visibleSongs = list.filter((song) => !hidden.has(song.path))
        if (visibleSongs.length === 0) {
          toast('歌单里没有可播放的歌曲')
          return
        }
        await playSong(visibleSongs[0], visibleSongs, 'playlist', playlist.id)
        notifyPlaylistPlayAll(
          playlist.name,
          visibleSongs.length,
          usePlayerSettingsStore.getState().settings.playMode
        )
      } catch (error) {
        handleError(error, '播放歌单')
      }
    },
    [playSong]
  )

  // 右键「添加到播放列表」：把整个歌单的可见曲目追加进播放队列
  const handleContextAddToQueue = useCallback(async (playlist: PlaylistSummary) => {
    try {
      const list = await api.getPlaylistSongs(playlist.id)
      const hidden = useLibraryStore.getState().hiddenPaths
      const visibleSongs = list.filter((song) => !hidden.has(song.path))
      if (visibleSongs.length === 0) {
        toast('歌单里没有可添加的歌曲')
        return
      }
      usePlayQueueStore.getState().addBatchToQueue(visibleSongs)
      toast(`已将歌单《${playlist.name}》的 ${visibleSongs.length} 首歌添加到播放队列`)
    } catch (error) {
      handleError(error, '添加到播放队列')
    }
  }, [])

  const handleContextDuplicate = useCallback(
    (playlist: PlaylistSummary) => {
      void handleDuplicatePlaylist(playlist)
    },
    [handleDuplicatePlaylist]
  )

  const contextMenuPlaylistIndex = contextMenu
    ? playlists.findIndex((playlist) => playlist.id === contextMenu.playlist.id)
    : -1

  return {
    contextMenu,
    contextMenuPlaylistIndex,
    handleCardContextMenu,
    closeContextMenu,
    handleContextCover,
    handleContextRename,
    handleContextDelete,
    handleContextMoveBefore,
    handleContextMoveAfter,
    handleContextPlayAll,
    handleContextAddToQueue,
    handleContextDuplicate,
    handleDeletePlaylist,
    handleDuplicatePlaylist,
  }
}
