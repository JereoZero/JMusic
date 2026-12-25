import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useArtistCoverDialogStore } from '../../stores/artistCoverDialogStore'
import type { Artist } from '../../utils/artists'
import type { Song } from '../../types'
import { useAlbumsMenus } from '../useAlbumsMenus'

const COVER_SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 180,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const ARTIST: Artist = {
  key: '周杰伦',
  name: '周杰伦',
  coverSong: COVER_SONG,
  songs: [COVER_SONG],
  albumCount: 1,
  totalDuration: 180,
}

describe('useAlbumsMenus 开合', () => {
  beforeEach(() => {
    useArtistCoverDialogStore.getState().close()
  })

  it('打开歌手菜单后选中实体落位，closeBoth 清空两个菜单', () => {
    const { result } = renderHook(() => useAlbumsMenus())
    const event = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as React.MouseEvent

    act(() => result.current.openArtistMenu(ARTIST, event))
    expect(result.current.artistMenu?.artist.key).toBe(ARTIST.key)
    expect(result.current.albumMenu).toBeNull()

    act(() => result.current.closeBoth())
    expect(result.current.artistMenu).toBeNull()
    expect(result.current.albumMenu).toBeNull()
  })

  it('选择更换头像封面时打开歌手封面弹窗', () => {
    const { result } = renderHook(() => useAlbumsMenus())
    act(() => result.current.handleChooseArtistCover(ARTIST))
    expect(useArtistCoverDialogStore.getState().artist?.key).toBe(ARTIST.key)
  })
})
