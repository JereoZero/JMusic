import type { PlayMode, PlaylistSummary, Song, ViewType } from '../types'
import type { QueueSource } from '../stores/playQueueStore'
import { useEntityNavStore } from '../stores/entityNavStore'
import { parseArtists, artistKeyOfName } from './artists'
import { albumKeyOfSong, displayAlbumName } from './albums'

export const PLAY_MODE_LABELS: Record<PlayMode, string> = {
  list: '顺序播放',
  loop: '单曲循环',
  shuffle: '随机播放',
  hot: '随机热播',
}

function findArtistName(songs: Song[], artistKey: string): string {
  for (const song of songs) {
    for (const name of parseArtists(song.artist)) {
      if (artistKeyOfName(name) === artistKey) return name
    }
  }
  return artistKey
}

function findAlbumName(songs: Song[], albumKey: string): string {
  const albumName = albumKey.split('\u0000')[0]
  if (!albumName) return '未知专辑'
  const matched = songs.find(
    (song) => displayAlbumName(song.album).toLocaleLowerCase() === albumName
  )
  return matched ? displayAlbumName(matched.album) : albumName
}

/** 把播放队列来源转成可读文案（不含「正在播放」与播放模式） */
export function getPlaybackSourceLabel(
  source: QueueSource,
  sourceKey: string | null,
  currentSong: Song | null,
  songs: Song[],
  playlists: PlaylistSummary[]
): string {
  switch (source) {
    case 'liked':
      return '我喜欢'
    case 'local':
      return '本地歌曲'
    case 'history':
      return '播放历史'
    case 'hidden':
      return '已隐藏歌曲'
    case 'artist': {
      const key =
        sourceKey ?? (currentSong ? artistKeyOfName(parseArtists(currentSong.artist)[0] ?? '') : '')
      return key ? `歌手 ${findArtistName(songs, key)}的歌` : '歌手'
    }
    case 'album': {
      const key = sourceKey ?? (currentSong ? albumKeyOfSong(currentSong) : '')
      return key ? `专辑 ${findAlbumName(songs, key)}` : '专辑'
    }
    case 'playlist': {
      const playlist = sourceKey ? playlists.find((item) => item.id === sourceKey) : undefined
      return playlist ? `歌单 ${playlist.name}` : '歌单'
    }
  }
}

/** 「正在播放」按钮悬停文案：正在播放 <来源>（<播放模式>） */
export function formatPlaybackSourceTooltip(
  source: QueueSource,
  sourceKey: string | null,
  currentSong: Song | null,
  songs: Song[],
  playlists: PlaylistSummary[],
  playMode: PlayMode
): string {
  return `正在播放 ${getPlaybackSourceLabel(source, sourceKey, currentSong, songs, playlists)}（${PLAY_MODE_LABELS[playMode]}）`
}

/** 右键「正在播放」：跳回发起播放的来源界面，并让目标详情页定位到当前歌曲 */
export function jumpToPlaybackSource(source: QueueSource, sourceKey: string | null): void {
  const navigate = useEntityNavStore.getState().navigate
  if (source === 'album' && sourceKey) {
    navigate({ type: 'album', key: sourceKey, locateCurrent: true })
    return
  }
  if (source === 'artist' && sourceKey) {
    navigate({ type: 'artist', key: sourceKey, locateCurrent: true })
    return
  }
  if (source === 'playlist' && sourceKey) {
    navigate({ type: 'playlist', id: sourceKey, locateCurrent: true })
    return
  }
  const view: ViewType =
    source === 'liked' || source === 'local' || source === 'history' || source === 'hidden'
      ? source
      : 'local'
  navigate({ type: 'view', view, locateCurrent: true })
}
