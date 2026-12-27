import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '../../../test/utils'
import QueuePanel from '../QueuePanel'
import { usePlayQueueStore, usePlayerSettingsStore } from '../../../stores/playQueueStore'
import { usePlayerStore } from '../../../stores/playerStore'
import type { Song } from '../../../types'

const { mockApi, toastSuccess, toastMock, confirmMock } = vi.hoisted(() => {
  const toastSuccess = vi.fn()
  const toastMock = Object.assign(vi.fn(), {
    success: toastSuccess,
    error: vi.fn(),
    message: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  })
  return {
    toastSuccess,
    toastMock,
    confirmMock: vi.fn().mockResolvedValue(true),
    mockApi: {
      playSong: vi.fn().mockResolvedValue(undefined),
      playExternalFile: vi.fn().mockResolvedValue(undefined),
      pauseSong: vi.fn().mockResolvedValue(undefined),
      resumeSong: vi.fn().mockResolvedValue(undefined),
      stopSong: vi.fn().mockResolvedValue(undefined),
      seekSong: vi.fn().mockResolvedValue(undefined),
      setVolume: vi.fn().mockResolvedValue(undefined),
      addPlayHistory: vi.fn().mockResolvedValue(undefined),
      getSongs: vi.fn().mockResolvedValue([]),
      getLikedSongs: vi.fn().mockResolvedValue({ songs: [] }),
      getHiddenPaths: vi.fn().mockResolvedValue([]),
      getPlaybackSettings: vi.fn().mockResolvedValue({
        gapless: true,
        replay_gain_mode: 'off',
        output_device: null,
      }),
      updateMediaControls: vi.fn().mockResolvedValue(undefined),
      clearMediaControls: vi.fn().mockResolvedValue(undefined),
      setNowPlayingTitle: vi.fn().mockResolvedValue(undefined),
      prepareNextSong: vi.fn().mockResolvedValue(undefined),
      takePendingOpenFiles: vi.fn().mockResolvedValue([]),
    },
  }
})

vi.mock('sonner', () => ({ toast: toastMock }))
vi.mock('../../../stores/dialogStore', () => ({ confirmDialog: confirmMock }))
vi.mock('../../../api/modules', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/modules')>()
  return { ...actual, ...mockApi }
})

function makeQueue(count: number): Song[] {
  return Array.from({ length: count }, (_, i) => ({
    id: String(i + 1),
    title: `Song ${i + 1}`,
    artist: `Artist ${i + 1}`,
    album: 'Album',
    duration: 180,
    path: `/music/${i + 1}.mp3`,
    created_at: '2026-01-01T00:00:00Z',
  }))
}

describe('QueuePanel 清空队列撤销', () => {
  beforeEach(() => {
    usePlayerStore.getState().destroy()
    mockApi.playSong.mockReset().mockResolvedValue(undefined)
    mockApi.pauseSong.mockReset().mockResolvedValue(undefined)
    mockApi.stopSong.mockReset().mockResolvedValue(undefined)
    toastSuccess.mockReset()
    confirmMock.mockReset().mockResolvedValue(true)
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(384)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 384,
      height: 600,
      top: 0,
      left: 0,
      right: 384,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    const songs = makeQueue(3)
    usePlayQueueStore.setState({
      queue: songs,
      originalQueue: songs,
      currentIndex: 0,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: songs[0].path,
    })
    usePlayerStore.setState({
      currentSong: songs[0],
      isPlaying: false,
      currentTime: 42,
      duration: 180,
    })
  })

  it('暂停态撤销清空队列时在加载阶段登记暂停意图，不会等加载完成后再暂停', async () => {
    render(<QueuePanel open onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '清空队列' }))

    await waitFor(() => {
      expect(usePlayQueueStore.getState().queue).toHaveLength(0)
    })
    const clearCall = toastSuccess.mock.calls.find(([message]) => message === '已清空播放队列')
    expect(clearCall).toBeTruthy()
    const undo = clearCall![1].action.onClick as () => void

    let resolvePlay!: () => void
    mockApi.playSong.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolvePlay = resolve
        })
    )

    await act(async () => {
      undo()
      await Promise.resolve()
      await Promise.resolve()
    })

    // 播放尚未完成时就应已发送加载中暂停意图，而不是等 playSong 完成后再 pause
    expect(mockApi.pauseSong).toHaveBeenCalled()
    expect(toastSuccess).not.toHaveBeenCalledWith('已恢复播放队列')

    await act(async () => {
      resolvePlay()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('已恢复播放队列')
    })
    expect(usePlayerStore.getState().currentSong?.path).toBe('/music/1.mp3')
    expect(usePlayerStore.getState().isPlaying).toBe(false)
    expect(usePlayQueueStore.getState().queue).toHaveLength(3)
  })
})
