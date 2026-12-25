import { invokeApi, invokeWriteApi } from './types'
import type { Song, PlaylistSummary } from '../../types'
import type { M3uImportResult } from './types'

// ==================== 歌单（持久化列表） ====================

export async function getPlaylists(): Promise<PlaylistSummary[]> {
  return (await invokeApi<PlaylistSummary[]>('get_playlists')) ?? []
}

export async function getPlaylistSongs(playlistId: string): Promise<Song[]> {
  return (await invokeApi<Song[]>('get_playlist_songs', { playlistId })) ?? []
}

/** 获取歌单歌曲路径（不传 playlistId 返回全部歌单去重后的歌曲路径；刷新歌单界面用） */
export async function getPlaylistSongPaths(playlistId?: string): Promise<string[]> {
  return (
    (await invokeApi<string[]>('get_playlist_song_paths', {
      playlistId: playlistId ?? null,
    })) ?? []
  )
}

/** 返回包含指定歌曲的歌单 ID 列表（按歌单最近更新排序） */
export async function getPlaylistsForSong(path: string): Promise<string[]> {
  return (await invokeApi<string[]>('get_playlists_for_song', { path })) ?? []
}

export async function createPlaylist(name: string): Promise<PlaylistSummary> {
  return await invokeWriteApi<PlaylistSummary>('create_playlist', { name })
}

export async function renamePlaylist(id: string, name: string): Promise<void> {
  await invokeWriteApi<void>('rename_playlist', { id, name })
}

export async function deletePlaylist(id: string): Promise<void> {
  await invokeWriteApi<void>('delete_playlist', { id })
}

/** 切换歌单封面：传歌单内歌曲路径；传 null 恢复默认首曲封面 */
export async function setPlaylistCover(id: string, path: string | null): Promise<void> {
  await invokeWriteApi<void>('set_playlist_cover', { id, path })
}

/** 批量加入歌单：返回实际新增数（已在歌单内/未入库的歌曲会被跳过） */
export async function addSongsToPlaylist(playlistId: string, paths: string[]): Promise<number> {
  if (paths.length === 0) return 0
  return (await invokeWriteApi<number>('add_songs_to_playlist', { playlistId, paths })) ?? 0
}

export async function removeSongFromPlaylist(playlistId: string, path: string): Promise<void> {
  await invokeWriteApi<void>('remove_song_from_playlist', { playlistId, path })
}

export async function removeSongsFromPlaylist(
  playlistId: string,
  paths: string[]
): Promise<number> {
  if (paths.length === 0) return 0
  return (await invokeWriteApi<number>('remove_songs_from_playlist', { playlistId, paths })) ?? 0
}

/** 调整歌单内歌曲顺序：orderedPaths 为期望顺序（缺失的歌曲由后端追加到末尾） */
export async function reorderPlaylistSongs(
  playlistId: string,
  orderedPaths: string[]
): Promise<void> {
  await invokeWriteApi<void>('reorder_playlist_songs', { playlistId, orderedPaths })
}

/** 调整歌单列表顺序（orderedIds 为完整歌单 ID 顺序） */
export async function reorderPlaylists(orderedIds: string[]): Promise<void> {
  await invokeWriteApi<void>('reorder_playlists', { orderedIds })
}

/** 复制歌单（含曲目顺序与自定义封面） */
export async function duplicatePlaylist(id: string): Promise<PlaylistSummary> {
  return await invokeWriteApi<PlaylistSummary>('duplicate_playlist', { id })
}

/** 导出歌单为 M3U8 文件；取消返回 null */
export async function exportPlaylistM3u(playlistId: string): Promise<string | null> {
  return await invokeWriteApi<string | null>('export_playlist_m3u', { playlistId }, 600_000)
}

/** 选择 M3U/M3U8 文件并导入为新歌单；取消返回 null */
export async function importPlaylistM3u(): Promise<M3uImportResult | null> {
  return await invokeWriteApi<M3uImportResult | null>('import_playlist_m3u', {}, 1_800_000)
}
