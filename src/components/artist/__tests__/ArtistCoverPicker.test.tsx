import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '../../../test/utils'
import ArtistCoverPicker from '../ArtistCoverPicker'
import { buildArtistAlbumCoverRows } from '../../../utils/artistCovers'
import { useLibraryStore } from '../../../stores/libraryStore'
import { groupSongsByArtist } from '../../../utils/artists'
import {
  clearAlbumCoverPathRegistry,
  resolveAlbumCoverPath,
  syncAlbumCoverPaths,
} from '../../../utils/albumCoverCache'
import { albumKeyOfSong } from '../../../utils/albums'
import type { Song } from '../../../types'

const { toastMock, useSongCoverMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), { success: vi.fn() }),
  useSongCoverMock: vi.fn((_path: string) => ({ cover: 'cover-b64', isLoading: false })),
}))

vi.mock('sonner', () => ({ toast: toastMock }))

vi.mock('../../../hooks/useSongCover', () => ({
  useSongCover: useSongCoverMock,
}))

vi.mock('../../../hooks/useInView', () => ({
  useInView: () => ({ ref: () => {}, inView: true }),
}))

const SONGS: Song[] = [
  {
    id: '1',
    title: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    duration: 269,
    path: '/music/1.mp3',
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: '2',
    title: '以父之名',
    artist: '周杰伦',
    album: '叶惠美',
    duration: 342,
    path: '/music/3.mp3',
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: '3',
    title: '稻香',
    artist: '周杰伦',
    album: '魔杰座',
    duration: 223,
    path: '/music/2.mp3',
    created_at: '2026-01-01T00:00:00Z',
  },
]

describe('ArtistCoverPicker', () => {
  const setArtistCover = vi.fn()

  beforeEach(() => {
    setArtistCover.mockReset()
    setArtistCover.mockResolvedValue(undefined)
    toastMock.mockReset()
    toastMock.success.mockReset()
    useSongCoverMock.mockClear()
    clearAlbumCoverPathRegistry()
    useLibraryStore.setState({ artistCovers: {}, setArtistCover })
  })

  it('缩略图按专辑代表路径请求封面，而不是每首歌各自请求', () => {
    const representative = { ...SONGS[2], path: '/music/album-rep.mp3' }
    syncAlbumCoverPaths([representative, ...SONGS])
    const artist = groupSongsByArtist(SONGS).find((item) => item.name === '周杰伦')!
    const mjSong = SONGS[2]
    const expectedPath = resolveAlbumCoverPath(albumKeyOfSong(mjSong), mjSong.path)
    expect(expectedPath).toBe('/music/album-rep.mp3')

    render(<ArtistCoverPicker artist={artist} onClose={vi.fn()} />)

    const requestedPaths = useSongCoverMock.mock.calls.map((call) => call[0])
    expect(requestedPaths).toContain(expectedPath)
    expect(requestedPaths).not.toContain(mjSong.path)
  })

  it('同一专辑多首歌只生成一个封面候选项', () => {
    const artist = groupSongsByArtist(SONGS).find((item) => item.name === '周杰伦')!
    const rows = buildArtistAlbumCoverRows(artist)
    expect(rows.map((row) => row.name)).toEqual(['叶惠美', '魔杰座'])
    expect(rows[0].songCount).toBe(2)
    expect(rows[0].coverSong.path).toBe('/music/1.mp3')
  })

  it('点选专辑封面后保存该代表曲目并关闭弹窗', async () => {
    const artist = groupSongsByArtist(SONGS).find((item) => item.name === '周杰伦')!
    const onClose = vi.fn()
    render(<ArtistCoverPicker artist={artist} onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: '用《魔杰座》的专辑封面作为歌手头像' }))
    await waitFor(() => {
      expect(setArtistCover).toHaveBeenCalledWith('周杰伦', '/music/2.mp3')
    })
    expect(toastMock.success).toHaveBeenCalledWith('已将「周杰伦」的头像更换为《魔杰座》封面')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('当前自定义封面高亮对应专辑，可一键恢复默认头像', async () => {
    const artist = groupSongsByArtist(SONGS).find((item) => item.name === '周杰伦')!
    useLibraryStore.setState({ artistCovers: { 周杰伦: '/music/2.mp3' } })
    const onClose = vi.fn()
    render(<ArtistCoverPicker artist={artist} onClose={onClose} />)

    expect(
      screen.getByRole('button', { name: '用《魔杰座》的专辑封面作为歌手头像' })
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.getByRole('button', { name: '用《叶惠美》的专辑封面作为歌手头像' })
    ).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(screen.getByRole('button', { name: /恢复默认头像/ }))
    await waitFor(() => {
      expect(setArtistCover).toHaveBeenCalledWith('周杰伦', null)
    })
    expect(toastMock.success).toHaveBeenCalledWith('已恢复默认歌手头像')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
