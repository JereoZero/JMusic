import { describe, it, expect, beforeEach } from 'vitest'
import {
  formatPlaybackSourceTooltip,
  getPlaybackSourceLabel,
  jumpToPlaybackSource,
} from '../playbackSource'
import { useEntityNavStore } from '../../stores/entityNavStore'
import { albumKeyOfSong } from '../albums'
import { artistKeyOfName } from '../artists'
import type { PlaylistSummary, Song } from '../../types'

const SONG: Song = {
  id: '1',
  title: '黑马',
  artist: '周杰伦',
  album: '黑马',
  duration: 240,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const PLAYLISTS: PlaylistSummary[] = [{ id: 'p1', name: '歌单2', song_count: 3, cover_path: null }]

describe('playbackSource', () => {
  beforeEach(() => {
    useEntityNavStore.setState({ request: null })
  })

  it('按播放来源生成「正在播放 …」文案', () => {
    expect(getPlaybackSourceLabel('liked', null, SONG, [SONG], PLAYLISTS)).toBe('我喜欢')
    expect(getPlaybackSourceLabel('local', null, SONG, [SONG], PLAYLISTS)).toBe('本地歌曲')
    expect(
      getPlaybackSourceLabel('artist', artistKeyOfName('周杰伦'), SONG, [SONG], PLAYLISTS)
    ).toBe('歌手 周杰伦的歌')
    expect(getPlaybackSourceLabel('album', albumKeyOfSong(SONG), SONG, [SONG], PLAYLISTS)).toBe(
      '专辑 黑马'
    )
    expect(getPlaybackSourceLabel('playlist', 'p1', SONG, [SONG], PLAYLISTS)).toBe('歌单 歌单2')
  })

  it('悬停文案包含当前播放模式', () => {
    expect(formatPlaybackSourceTooltip('playlist', 'p1', SONG, [SONG], PLAYLISTS, 'shuffle')).toBe(
      '正在播放 歌单 歌单2（随机播放）'
    )
    expect(
      formatPlaybackSourceTooltip(
        'artist',
        artistKeyOfName('周杰伦'),
        SONG,
        [SONG],
        PLAYLISTS,
        'list'
      )
    ).toBe('正在播放 歌手 周杰伦的歌（顺序播放）')
  })

  it('右键跳转请求携带来源实体与定位标记', () => {
    jumpToPlaybackSource('playlist', 'p1')
    expect(useEntityNavStore.getState().request).toEqual({
      type: 'playlist',
      id: 'p1',
      locateCurrent: true,
    })

    jumpToPlaybackSource('artist', artistKeyOfName('周杰伦'))
    expect(useEntityNavStore.getState().request).toEqual({
      type: 'artist',
      key: artistKeyOfName('周杰伦'),
      locateCurrent: true,
    })

    jumpToPlaybackSource('album', albumKeyOfSong(SONG))
    expect(useEntityNavStore.getState().request).toEqual({
      type: 'album',
      key: albumKeyOfSong(SONG),
      locateCurrent: true,
    })

    jumpToPlaybackSource('liked', null)
    expect(useEntityNavStore.getState().request).toEqual({
      type: 'view',
      view: 'liked',
      locateCurrent: true,
    })
  })
})
