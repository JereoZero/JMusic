import { parseArtists } from '../utils/artists'
import type { Song } from '../types'

export interface LyricsTrackMeta {
  /** 展示标题（缺省「未知歌曲」） */
  title: string
  /** 展示专辑名（空串回退「未知专辑」） */
  album: string
  /** 去除首尾空白后的原始专辑名（空串表示无专辑） */
  albumRaw: string
  /** 拼接后的展示歌手名 */
  artist: string
  /** 拆分后的歌手名单 */
  artistNames: string[]
}

/**
 * 从当前歌曲派生歌词页 / 沉浸布局共用的曲目展示信息。
 * 纯派生状态，不订阅播放状态；四套布局与普通歌词页共用同一套归一化口径。
 */
export function useLyricsTrackMeta(currentSong: Song | null | undefined): LyricsTrackMeta {
  const title = currentSong?.title || '未知歌曲'
  const albumRaw = currentSong?.album?.trim() ?? ''
  const album = albumRaw || '未知专辑'
  const artistNames = parseArtists(currentSong?.artist)
  const artist = artistNames.length ? artistNames.join(' / ') : '未知歌手'
  return { title, album, albumRaw, artist, artistNames }
}
