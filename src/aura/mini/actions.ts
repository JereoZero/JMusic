import { toast } from 'sonner'
import api from '../../api'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayerSettingsStore, type QueueSource } from '../../stores/playQueueStore'
import { notifyCollectionPlayAll, notifyPlaylistPlayAll } from '../../utils/playbackFeedback'
import { pickPlayAllStartSong } from '../../utils/playAll'
import type { Song } from '../../types'

/** Aura Mini 右键「切换歌单」的目标：我喜欢、本地或某个自建歌单。 */
export type MiniSwitchPlaylistTarget =
  | { kind: 'liked' }
  | { kind: 'local' }
  | { kind: 'playlist'; playlistId: string; playlistName: string }

/**
 * 从 Mini 右键切换歌单并按当前播放模式开始播放。
 * 复用标准版「播放全部」的起点选择与反馈文案，不新增队列来源。
 */
export async function switchMiniPlaylist(target: MiniSwitchPlaylistTarget): Promise<boolean> {
  try {
    const { songs, likedPaths, hiddenPaths } = useLibraryStore.getState()
    let list: Song[]
    let source: QueueSource
    let sourceKey: string | null = null

    if (target.kind === 'liked') {
      list = songs.filter((song) => likedPaths.has(song.path) && !hiddenPaths.has(song.path))
      source = 'liked'
    } else if (target.kind === 'local') {
      list = songs.filter((song) => !hiddenPaths.has(song.path))
      source = 'local'
    } else {
      list = await api.getPlaylistSongs(target.playlistId)
      source = 'playlist'
      sourceKey = target.playlistId
    }

    if (list.length === 0) {
      if (target.kind === 'liked') toast('「我喜欢」里还没有歌曲', { duration: 1800 })
      else if (target.kind === 'local') toast('本地音乐里还没有歌曲', { duration: 1800 })
      else toast(`歌单「${target.playlistName}」里还没有歌曲`, { duration: 1800 })
      return false
    }

    const playMode = usePlayerSettingsStore.getState().settings.playMode
    const currentSongPath = usePlayerStore.getState().currentSong?.path ?? null
    const startSong = pickPlayAllStartSong(list, playMode, currentSongPath)
    if (!startSong) return false

    await usePlayerStore.getState().playSong(startSong, list, source, sourceKey)

    if (target.kind === 'liked') notifyCollectionPlayAll('liked', list.length, playMode)
    else if (target.kind === 'local') notifyCollectionPlayAll('local', list.length, playMode)
    else notifyPlaylistPlayAll(target.playlistName, list.length, playMode)
    return true
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '切换歌单失败')
    return false
  }
}

/**
 * Aura Mini 右键「设置 ▸ 选择文件夹」。
 * 使用系统目录选择器选主音乐文件夹；确认后静默更新设置与扫描并刷新曲库，不展示扫描进度界面。
 */
export async function selectMiniMusicFolder(): Promise<boolean> {
  try {
    const selected = await api.selectFolder()
    if (!selected) return false

    const current = await api.getPrimaryMusicFolder().catch(() => '')
    if (current && selected === current) return false

    await api.setSetting('music_folder', selected)
    const result = await api.scanFolder(selected)
    await useLibraryStore.getState().fetchSongsAfterScan(result)
    toast.success('已更新音乐文件夹')
    // 首次选择文件夹后 Aura 没有主界面列表可点：若当前空闲且已有可播放本地歌曲，直接开始本地播放
    if (!usePlayerStore.getState().currentSong) {
      const { songs, hiddenPaths } = useLibraryStore.getState()
      const hasLocalSongs = songs.some((song) => !hiddenPaths.has(song.path))
      if (hasLocalSongs) await switchMiniPlaylist({ kind: 'local' })
    }
    return true
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '选择文件夹失败')
    return false
  }
}
