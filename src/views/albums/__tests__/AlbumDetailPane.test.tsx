import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render } from '../../../test/utils'
import { AlbumDetailPane } from '../AlbumDetailPane'
import { groupSongsByAlbum, type Album } from '../../../utils/albums'
import type { Song } from '../../../types'

const mocks = vi.hoisted(() => ({
  onVisibleItemsChange: null as ((items: Album[]) => void) | null,
  prefetchAlbumCovers: vi.fn(),
}))

vi.mock('../../../components/EntityRail', () => ({
  default: (props: { onVisibleItemsChange?: (items: Album[]) => void }) => {
    mocks.onVisibleItemsChange = props.onVisibleItemsChange ?? null
    return null
  },
}))
vi.mock('../../../components/albums/EntityDetail', () => ({ default: () => null }))
vi.mock('../../../utils/albumCoverPrefetch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/albumCoverPrefetch')>()
  return { ...actual, prefetchAlbumCovers: mocks.prefetchAlbumCovers }
})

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
]
const ALBUMS = groupSongsByAlbum(SONGS)

describe('AlbumDetailPane', () => {
  beforeEach(() => {
    mocks.onVisibleItemsChange = null
    mocks.prefetchAlbumCovers.mockReset()
  })

  it('左侧专辑 rail 可见窗口变化时批量预取 rail 封面', () => {
    render(
      <AlbumDetailPane
        railAlbums={ALBUMS}
        selectedAlbum={ALBUMS[0]}
        currentAlbumKeys={[]}
        onSelectRailAlbum={vi.fn()}
        renderAlbumRailCover={() => null}
        railSearchQuery=""
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        currentSongPath={null}
        isRefreshing={false}
        toggleLike={vi.fn()}
        toggleHidden={vi.fn()}
        batchToggleLike={vi.fn()}
        batchToggleHidden={vi.fn()}
        onOpenAlbumContextMenu={vi.fn()}
        onBack={vi.fn()}
        onArtistClick={vi.fn()}
        onRefresh={vi.fn()}
        onLocateCurrentClick={vi.fn()}
        locateRequest={null}
        onLocateHandled={vi.fn()}
        onSearchQueryChange={vi.fn()}
        albumContextMenuNode={null}
      />
    )

    expect(mocks.onVisibleItemsChange).toBeTypeOf('function')
    act(() => {
      mocks.onVisibleItemsChange?.(ALBUMS)
    })
    expect(mocks.prefetchAlbumCovers).toHaveBeenCalledTimes(1)
    expect(mocks.prefetchAlbumCovers).toHaveBeenCalledWith(
      ALBUMS.map((album) => ({ albumKey: album.key, path: album.coverSong.path })),
      { replacePending: true, size: 'rail', fallback: true }
    )
  })

  it('空可见窗口不发起预取', () => {
    render(
      <AlbumDetailPane
        railAlbums={ALBUMS}
        selectedAlbum={ALBUMS[0]}
        currentAlbumKeys={[]}
        onSelectRailAlbum={vi.fn()}
        renderAlbumRailCover={() => null}
        railSearchQuery=""
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        currentSongPath={null}
        isRefreshing={false}
        toggleLike={vi.fn()}
        toggleHidden={vi.fn()}
        batchToggleLike={vi.fn()}
        batchToggleHidden={vi.fn()}
        onOpenAlbumContextMenu={vi.fn()}
        onBack={vi.fn()}
        onArtistClick={vi.fn()}
        onRefresh={vi.fn()}
        onLocateCurrentClick={vi.fn()}
        locateRequest={null}
        onLocateHandled={vi.fn()}
        onSearchQueryChange={vi.fn()}
        albumContextMenuNode={null}
      />
    )

    act(() => {
      mocks.onVisibleItemsChange?.([])
    })
    expect(mocks.prefetchAlbumCovers).not.toHaveBeenCalled()
  })
})
