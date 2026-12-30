import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../../test/utils'
import PlaylistCoverPicker from '../PlaylistCoverPicker'
import { usePlaylistStore } from '../../../stores/playlistStore'
import {
  clearAlbumCoverPathRegistry,
  resolveAlbumCoverPath,
  syncAlbumCoverPaths,
} from '../../../utils/albumCoverCache'
import { albumKeyOfSong } from '../../../utils/albums'
import type { PlaylistSummary, Song } from '../../../types'

const { toastMock, mockApi, useSongCoverMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), { success: vi.fn() }),
  mockApi: { getPlaylistSongs: vi.fn() },
  useSongCoverMock: vi.fn((_path: string) => ({ cover: 'cover-b64', isLoading: false })),
}))

vi.mock('sonner', () => ({ toast: toastMock }))
vi.mock('../../../api', () => ({ default: mockApi }))
vi.mock('../../../hooks/useSongCover', () => ({ useSongCover: useSongCoverMock }))
vi.mock('../../../hooks/useInView', () => ({
  useInView: () => ({ ref: () => {}, inView: true }),
}))

const SONG_A: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 269,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}
const SONG_B: Song = {
  id: '2',
  title: '以父之名',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 342,
  path: '/music/3.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const PLAYLIST: PlaylistSummary = {
  id: 'p1',
  name: '通勤',
  song_count: 2,
  cover_path: SONG_A.path,
}

describe('PlaylistCoverPicker', () => {
  const setPlaylistCover = vi.fn()

  beforeEach(() => {
    setPlaylistCover.mockReset()
    setPlaylistCover.mockResolvedValue(undefined)
    toastMock.mockReset()
    toastMock.success.mockReset()
    useSongCoverMock.mockClear()
    clearAlbumCoverPathRegistry()
    mockApi.getPlaylistSongs.mockReset()
    mockApi.getPlaylistSongs.mockResolvedValue([SONG_A, SONG_B])
    usePlaylistStore.setState({ setPlaylistCover })
  })

  it('缩略图按专辑代表路径请求封面，而不是每首歌各自请求', async () => {
    const representative = { ...SONG_A, path: '/music/album-rep.mp3' }
    syncAlbumCoverPaths([representative, SONG_A, SONG_B])
    const expectedPath = resolveAlbumCoverPath(albumKeyOfSong(SONG_A), SONG_A.path)
    expect(expectedPath).toBe('/music/album-rep.mp3')

    render(<PlaylistCoverPicker playlist={PLAYLIST} onClose={vi.fn()} />)
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: '用「晴天」的封面作为歌单封面' })
      ).toBeInTheDocument()
    })

    const requestedPaths = useSongCoverMock.mock.calls.map((call) => call[0])
    expect(requestedPaths).toContain(expectedPath)
    expect(requestedPaths).not.toContain(SONG_A.path)
    expect(requestedPaths).not.toContain(SONG_B.path)
  })

  it('点选歌曲后仍按原歌曲路径保存歌单封面并关闭弹窗', async () => {
    const onClose = vi.fn()
    render(<PlaylistCoverPicker playlist={PLAYLIST} onClose={onClose} />)
    const button = await screen.findByRole('button', { name: '用「晴天」的封面作为歌单封面' })
    fireEvent.click(button)

    await waitFor(() => {
      expect(setPlaylistCover).toHaveBeenCalledWith('p1', SONG_A.path)
    })
    expect(toastMock.success).toHaveBeenCalledWith('已切换歌单封面为「晴天」')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
