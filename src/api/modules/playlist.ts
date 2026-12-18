import { invokeApi } from './types'
import type { Song, PlaylistSummary } from '../../types'

// ==================== 歌单（持久化列表） ====================

export async function getPlaylists(): Promise<PlaylistSummary[]> {
  return (await invokeApi<PlaylistSummary[]>('get_playlists')) ?? []
}

export async function getPlaylistSongs(playlistId: string): Promise<Song[]> {
  return (await invokeApi<Song[]>('get_playlist_songs', { playlistId })) ?? []
}

export async function createPlaylist(name: string): Promise<PlaylistSummary> {
  return await invokeApi<PlaylistSummary>('create_playlist', { name })
}

export async function renamePlaylist(id: string, name: string): Promise<void> {
  await invokeApi<void>('rename_playlist', { id, name })
}

export async function deletePlaylist(id: string): Promise<void> {
  await invokeApi<void>('delete_playlist', { id })
}

/** 批量加入歌单：返回实际新增数（已在歌单内/未入库的歌曲会被跳过） */
export async function addSongsToPlaylist(playlistId: string, paths: string[]): Promise<number> {
  if (paths.length === 0) return 0
  return (await invokeApi<number>('add_songs_to_playlist', { playlistId, paths })) ?? 0
}

export async function removeSongFromPlaylist(playlistId: string, path: string): Promise<void> {
  await invokeApi<void>('remove_song_from_playlist', { playlistId, path })
}

export async function removeSongsFromPlaylist(
  playlistId: string,
  paths: string[]
): Promise<number> {
  if (paths.length === 0) return 0
  return (await invokeApi<number>('remove_songs_from_playlist', { playlistId, paths })) ?? 0
}
