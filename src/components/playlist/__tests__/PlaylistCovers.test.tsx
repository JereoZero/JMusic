import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '../../../test/utils'
import { RailPlaylistCover } from '../PlaylistCovers'
import type { PlaylistSummary } from '../../../types'

const { covers, useSongCoverMock } = vi.hoisted(() => {
  const covers = new Map<string, string>()
  const useSongCoverMock = vi.fn((path: string | undefined, size = 'small', _enabled = true) => ({
    cover: path ? (covers.get(`${size}:${path}`) ?? null) : null,
    isLoading: false,
    isSettled: true,
    revision: '0',
  }))
  return { covers, useSongCoverMock }
})

vi.mock('../../../hooks/useSongCover', () => ({ useSongCover: useSongCoverMock }))

const PLAYLIST: PlaylistSummary = {
  id: 'p1',
  name: '通勤',
  song_count: 2,
  cover_path: '/music/1.mp3',
}

describe('RailPlaylistCover', () => {
  beforeEach(() => {
    covers.clear()
    useSongCoverMock.mockClear()
  })

  it('rail 256px 尚未就绪时，先用已缓存的 512px 歌单封面兜底', () => {
    covers.set(`xlarge:${PLAYLIST.cover_path}`, 'playlist-xlarge-cover')

    const { container } = render(<RailPlaylistCover playlist={PLAYLIST} active={false} />)

    expect(container.querySelector('img')?.getAttribute('src')).toContain('playlist-xlarge-cover')
    expect(useSongCoverMock).toHaveBeenCalledWith(PLAYLIST.cover_path, 'xlarge', false)
    expect(useSongCoverMock).toHaveBeenCalledWith(PLAYLIST.cover_path, 'small', false)
  })

  it('rail 256px 就绪后优先显示专用缩略图', () => {
    covers.set(`rail:${PLAYLIST.cover_path}`, 'playlist-rail-cover')
    covers.set(`xlarge:${PLAYLIST.cover_path}`, 'playlist-xlarge-cover')

    const { container } = render(<RailPlaylistCover playlist={PLAYLIST} active={false} />)

    expect(container.querySelector('img')?.getAttribute('src')).toContain('playlist-rail-cover')
  })

  it('没有可用封面时保持占位图标', () => {
    const { container } = render(<RailPlaylistCover playlist={PLAYLIST} active={false} />)

    expect(container.querySelector('img')).toBeNull()
  })
})
