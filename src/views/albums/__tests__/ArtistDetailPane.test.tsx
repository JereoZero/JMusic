import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render } from '../../../test/utils'
import { ArtistDetailPane } from '../ArtistDetailPane'
import { groupSongsByArtist, type Artist } from '../../../utils/artists'
import { albumKeyOfSong } from '../../../utils/albums'
import type { Song } from '../../../types'

const mocks = vi.hoisted(() => ({
  onVisibleItemsChange: null as ((items: Artist[]) => void) | null,
  prefetchAlbumCovers: vi.fn(),
  prefetchArtistAvatars: vi.fn(),
}))

vi.mock('../../../components/EntityRail', () => ({
  default: (props: { onVisibleItemsChange?: (items: Artist[]) => void }) => {
    mocks.onVisibleItemsChange = props.onVisibleItemsChange ?? null
    return null
  },
}))
vi.mock('../../../components/albums/EntityDetail', () => ({ default: () => null }))
vi.mock('../../../utils/albumCoverPrefetch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/albumCoverPrefetch')>()
  return { ...actual, prefetchAlbumCovers: mocks.prefetchAlbumCovers }
})
vi.mock('../../../hooks/useArtistAvatar', () => ({
  prefetchArtistAvatars: mocks.prefetchArtistAvatars,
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
    title: '稻香',
    artist: '周杰伦',
    album: '魔杰座',
    duration: 223,
    path: '/music/2.mp3',
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: '3',
    title: '江南',
    artist: '林俊杰',
    album: '第二天堂',
    duration: 268,
    path: '/music/3.mp3',
    created_at: '2026-01-01T00:00:00Z',
  },
]
const ARTISTS = groupSongsByArtist(SONGS)
const JAY = ARTISTS.find((artist) => artist.name === '周杰伦')!
const JJ = ARTISTS.find((artist) => artist.name === '林俊杰')!
const CUSTOM_COVER_PATH = '/music/2.mp3'

function renderPane() {
  return render(
    <ArtistDetailPane
      railArtists={ARTISTS}
      selectedArtist={JAY}
      currentArtistKeys={[]}
      onSelectRailArtist={vi.fn()}
      renderArtistRailCover={() => null}
      selectedArtistCoverSongPath={CUSTOM_COVER_PATH}
      customCoverSongOf={(artist) => (artist.key === JAY.key ? CUSTOM_COVER_PATH : undefined)}
      onOpenArtistContextMenu={vi.fn()}
      railSearchQuery=""
      likedPaths={new Set()}
      hiddenPaths={new Set()}
      currentSongPath={null}
      isRefreshing={false}
      toggleLike={vi.fn()}
      toggleHidden={vi.fn()}
      batchToggleLike={vi.fn()}
      batchToggleHidden={vi.fn()}
      onBack={vi.fn()}
      onRefresh={vi.fn()}
      onLocateCurrentClick={vi.fn()}
      locateRequest={null}
      onLocateHandled={vi.fn()}
      onSearchQueryChange={vi.fn()}
      onOpenArtistAlbums={vi.fn()}
      artistContextMenuNode={null}
    />
  )
}

describe('ArtistDetailPane', () => {
  beforeEach(() => {
    mocks.onVisibleItemsChange = null
    mocks.prefetchAlbumCovers.mockReset()
    mocks.prefetchArtistAvatars.mockReset()
  })

  it('左侧歌手 rail 可见窗口变化时批量预取兜底/自定义封面并把头像提队', () => {
    renderPane()

    expect(mocks.onVisibleItemsChange).toBeTypeOf('function')
    act(() => {
      mocks.onVisibleItemsChange?.([JAY, JJ])
    })

    expect(mocks.prefetchAlbumCovers).toHaveBeenCalledTimes(1)
    const targets = mocks.prefetchAlbumCovers.mock.calls[0][0]
    expect(targets).toContainEqual({
      albumKey: albumKeyOfSong(JAY.coverSong),
      path: JAY.coverSong.path,
    })
    expect(targets).toContainEqual({
      albumKey: albumKeyOfSong(JJ.coverSong),
      path: JJ.coverSong.path,
    })
    expect(targets).toContainEqual({
      albumKey: `custom-artist:${JAY.key}`,
      path: CUSTOM_COVER_PATH,
      rawPath: true,
    })
    expect(mocks.prefetchAlbumCovers.mock.calls[0][1]).toEqual({
      replacePending: true,
      size: 'rail',
      fallback: true,
    })
    expect(mocks.prefetchArtistAvatars).toHaveBeenCalledWith(['周杰伦', '林俊杰'], {
      prioritize: true,
    })
  })

  it('空可见窗口不发起预取', () => {
    renderPane()
    act(() => {
      mocks.onVisibleItemsChange?.([])
    })
    expect(mocks.prefetchAlbumCovers).not.toHaveBeenCalled()
    expect(mocks.prefetchArtistAvatars).not.toHaveBeenCalled()
  })
})
