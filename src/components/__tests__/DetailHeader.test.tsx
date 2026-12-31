import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '../../test/utils'
import EntityDetail from '../albums/EntityDetail'
import PlaylistDetail from '../playlist/PlaylistDetail'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayerSettingsStore } from '../../stores/playQueueStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import type { PlaylistSummary, Song } from '../../types'

const { mockGetPlaylistSongs } = vi.hoisted(() => ({
  mockGetPlaylistSongs: vi.fn(),
}))

vi.mock('../../api', async () => {
  const { createMockCoverApi } = await import('../../test/coverMocks')
  return {
    default: {
      ...createMockCoverApi(),
      getPlaylistSongs: mockGetPlaylistSongs,
    },
  }
})

vi.mock('../../hooks/useSongCover', () => ({
  useSongCover: () => ({ cover: null, isLoading: false }),
  prefetchCovers: vi.fn(),
}))

vi.mock('../../hooks/useArtistAvatar', () => ({
  useArtistAvatar: () => ({ avatar: null, isLoading: false }),
}))

const SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 269,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const PLAYLIST: PlaylistSummary = {
  id: 'p1',
  name: '通勤',
  song_count: 0,
  cover_path: null,
}

function renderEntityDetail(onBack = vi.fn()) {
  return {
    onBack,
    ...render(
      <EntityDetail
        eyebrow="专辑"
        title="叶惠美"
        coverSong={SONG}
        fallbackIcon={<div />}
        songs={[]}
        stats={[]}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onBack={onBack}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
        onBatchLike={vi.fn()}
        onBatchHide={vi.fn()}
        source="album"
        sourceKey="叶惠美"
        emptyTitle="暂无歌曲"
      />
    ),
  }
}

function renderPlaylistDetail(onBack = vi.fn()) {
  return {
    onBack,
    ...render(
      <PlaylistDetail
        playlist={PLAYLIST}
        currentSongPath={null}
        likedPaths={new Set()}
        hiddenPaths={new Set()}
        onBack={onBack}
        onRename={vi.fn()}
        onDelete={vi.fn()}
        onToggleLike={vi.fn()}
        onToggleHidden={vi.fn()}
        onBatchLike={vi.fn()}
        onBatchHide={vi.fn()}
      />
    ),
  }
}

describe('详情顶栏与主视图对齐', () => {
  beforeEach(() => {
    mockGetPlaylistSongs.mockReset()
    mockGetPlaylistSongs.mockResolvedValue([])
    usePlayerStore.setState({ currentSong: null, isPlaying: false, duration: 0 })
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    usePlaylistStore.setState({ songsVersion: 0 })
    usePlaylistDialogStore.setState({ dialog: null })
  })

  it('专辑 / 歌手 / 歌单详情的搜索框尺寸与主视图一致，且不再使用紧凑小号规格', async () => {
    const expectHeader = (view: ReturnType<typeof renderEntityDetail>) => {
      const subheader = view.container.querySelector('.view-subheader') as HTMLElement
      expect(subheader).toHaveClass(
        'view-subheader',
        'window-controls-safe',
        'px-6',
        'pt-4',
        'pb-2',
        'flex',
        'items-center',
        'gap-1.5',
        'shrink-0'
      )
      const input = view.getByRole('textbox', { name: /搜索歌曲/ })
      expect(input).toHaveClass('pl-10', 'h-10', 'rounded-full', 'text-[13px]', 'w-64')
      expect(input.className).not.toContain('w-44 sm:w-56')
      expect(input.className).not.toContain('pl-9 h-9 rounded-full text-[12px]')
    }

    const entityView = renderEntityDetail()
    expectHeader(entityView)
    entityView.unmount()

    const playlistView = renderPlaylistDetail()
    expectHeader(playlistView)
    await waitFor(() => expect(mockGetPlaylistSongs).toHaveBeenCalled())
    playlistView.unmount()
  })

  it('返回按钮把箭头与列表名称合并为同一可点区域，并保留原有无障碍名称', async () => {
    const entityView = renderEntityDetail()
    const entityBack = screen.getByRole('button', { name: '返回专辑列表' })
    expect(entityBack).toHaveTextContent('专辑')
    expect(entityBack.querySelector('svg')).not.toBeNull()
    entityView.unmount()

    const playlistView = renderPlaylistDetail()
    const playlistBack = screen.getByRole('button', { name: '返回歌单列表' })
    expect(playlistBack).toHaveTextContent('歌单')
    expect(playlistBack.querySelector('svg')).not.toBeNull()
    await waitFor(() => expect(mockGetPlaylistSongs).toHaveBeenCalled())
    playlistView.unmount()
  })
})
