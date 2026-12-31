import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '../../../test/utils'
import { RailAlbumCover, RailArtistCover } from '../AlbumCovers'
import { groupSongsByAlbum } from '../../../utils/albums'
import { groupSongsByArtist } from '../../../utils/artists'
import { clearAlbumCoverPathRegistry } from '../../../utils/albumCoverCache'
import type { Song } from '../../../types'

const { covers, useSongCoverMock, useArtistAvatarMock } = vi.hoisted(() => {
  const covers = new Map<string, string>()
  const useSongCoverMock = vi.fn((path: string | undefined, size = 'small', _enabled = true) => ({
    cover: path ? (covers.get(`${size}:${path}`) ?? null) : null,
    isLoading: false,
    isSettled: true,
    revision: '0',
  }))
  const useArtistAvatarMock = vi.fn(() => ({ avatar: null, isLoading: false }))
  return { covers, useSongCoverMock, useArtistAvatarMock }
})

vi.mock('../../../hooks/useSongCover', () => ({ useSongCover: useSongCoverMock }))
vi.mock('../../../hooks/useArtistAvatar', () => ({ useArtistAvatar: useArtistAvatarMock }))

const SONG: Song = {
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
  title: '稻香',
  artist: '周杰伦',
  album: '魔杰座',
  duration: 223,
  path: '/music/2.mp3',
  created_at: '2026-01-01T00:00:00Z',
}
const ALBUM = groupSongsByAlbum([SONG])[0]
const ARTIST = groupSongsByArtist([SONG])[0]
const COVER_PATH = ALBUM.coverSong.path

describe('左侧封面栏兜底封面', () => {
  beforeEach(() => {
    covers.clear()
    useSongCoverMock.mockClear()
    useArtistAvatarMock.mockClear()
    clearAlbumCoverPathRegistry()
  })

  it('rail 256px 尚未就绪时，先用已缓存的 512px 专辑封面兜底', () => {
    covers.set(`xlarge:${COVER_PATH}`, 'xlarge-cover')

    const { container } = render(<RailAlbumCover album={ALBUM} active={false} />)

    expect(container.querySelector('img')?.getAttribute('src')).toContain('xlarge-cover')
    expect(useSongCoverMock).toHaveBeenCalledWith(COVER_PATH, 'xlarge', false)
    expect(useSongCoverMock).toHaveBeenCalledWith(COVER_PATH, 'small', false)
  })

  it('512px 未缓存时退回已缓存的 112px 小封面', () => {
    covers.set(`small:${COVER_PATH}`, 'small-cover')

    const { container } = render(<RailAlbumCover album={ALBUM} active={false} />)

    expect(container.querySelector('img')?.getAttribute('src')).toContain('small-cover')
  })

  it('rail 256px 就绪后优先显示专用缩略图', () => {
    covers.set(`rail:${COVER_PATH}`, 'rail-cover')
    covers.set(`xlarge:${COVER_PATH}`, 'xlarge-cover')

    const { container } = render(<RailAlbumCover album={ALBUM} active={false} />)

    expect(container.querySelector('img')?.getAttribute('src')).toContain('rail-cover')
  })

  it('三档缓存都没有时仍显示占位图标而不是破图', () => {
    const { container } = render(<RailAlbumCover album={ALBUM} active={false} />)

    expect(container.querySelector('img')).toBeNull()
  })

  it('歌手自定义封面尚未生成 rail 缩略图时，用已缓存的 512px 自定义封面兜底', () => {
    covers.set(`xlarge:${SONG_B.path}`, 'custom-xlarge-cover')

    const { container } = render(
      <RailArtistCover artist={ARTIST} customCoverSongPath={SONG_B.path} active />
    )

    expect(container.querySelector('img')?.getAttribute('src')).toContain('custom-xlarge-cover')
    expect(useSongCoverMock).toHaveBeenCalledWith(SONG_B.path, 'xlarge', false)
    expect(useArtistAvatarMock).toHaveBeenCalledWith(ARTIST.name, false)
  })

  it('歌手默认头像缺失且 rail 兜底封面未就绪时，用已缓存的 512px 专辑封面兜底', () => {
    covers.set(`xlarge:${COVER_PATH}`, 'artist-fallback-cover')

    const { container } = render(<RailArtistCover artist={ARTIST} active={false} />)

    expect(container.querySelector('img')?.getAttribute('src')).toContain('artist-fallback-cover')
  })
})
