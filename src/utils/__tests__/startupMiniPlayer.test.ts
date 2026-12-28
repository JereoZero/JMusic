import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../../types'

const mocks = vi.hoisted(() => ({
  playerState: {
    updateMediaSession: vi.fn(),
  },
  setPlayerState: vi.fn(),
  getLastPlayedSong: vi.fn(),
}))

vi.mock('../../stores/playerStore', () => ({
  usePlayerStore: {
    getState: () => mocks.playerState,
    setState: (...args: unknown[]) => mocks.setPlayerState(...args),
  },
}))

vi.mock('../../api', () => ({
  default: {
    getLastPlayedSong: (...args: unknown[]) => mocks.getLastPlayedSong(...args),
  },
}))

const createSong = (id: string, path: string): Song => ({
  id,
  title: `Title ${id}`,
  artist: `Artist ${id}`,
  album: 'Album',
  duration: 180,
  path,
  created_at: '2024-01-01T00:00:00.000Z',
})

const SESSION_KEY = 'play-queue-session'
const STRUCTURE_KEY = 'play-queue-structure'

describe('startupMiniPlayer - 轻量会话快照首屏', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
    vi.clearAllMocks()
  })

  it('首帧只读会话快照，不读取/解析结构快照；水合后再补齐完整队列', async () => {
    const a = createSong('a', '/music/a.mp3')
    const b = createSong('b', '/music/b.mp3')
    const c = createSong('c', '/music/c.mp3')
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        version: 1,
        currentIndex: 1,
        lastSongPath: b.path,
        queueSource: 'local',
        queueSourceKey: null,
        lastSong: b,
      })
    )
    localStorage.setItem(
      STRUCTURE_KEY,
      JSON.stringify({
        version: 2,
        songs: [a, b, c].map((song) => [
          song.path,
          song.id,
          song.title,
          song.artist,
          song.album,
          song.duration,
        ]),
        queue: [
          ['qa', 0],
          ['qb', 1],
          ['qc', 2],
        ],
        original: [
          ['qa', 0],
          ['qb', 1],
          ['qc', 2],
        ],
      })
    )

    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem')
    const queueStoreModule = await import('../../stores/playQueueStore')
    const { restoreStartupMiniPlayer } = await import('../startupMiniPlayer')

    expect(queueStoreModule.usePlayQueueStore.getState().queue).toHaveLength(0)
    expect(queueStoreModule.getPlayQueueStartupLastSong()).toEqual(b)
    expect(getItemSpy.mock.calls.map(([key]) => key)).not.toContain(STRUCTURE_KEY)

    const restored = restoreStartupMiniPlayer()
    expect(restored).toEqual(b)
    expect(mocks.setPlayerState).toHaveBeenCalledWith(
      expect.objectContaining({ currentSong: b, isPlaying: false })
    )
    expect(mocks.playerState.updateMediaSession).toHaveBeenCalledWith(b)
    expect(getItemSpy.mock.calls.map(([key]) => key)).not.toContain(STRUCTURE_KEY)
    expect(queueStoreModule.usePlayQueueStore.getState().queue).toHaveLength(0)

    expect(queueStoreModule.ensurePlayQueueHydrated()).toBe(true)
    expect(queueStoreModule.usePlayQueueStore.getState().queue.map((song) => song.path)).toEqual([
      a.path,
      b.path,
      c.path,
    ])
    expect(getItemSpy.mock.calls.map(([key]) => key)).toContain(STRUCTURE_KEY)
  })

  it('队列已水合时继续按 lastSongPath 选择当前歌曲并同步索引', async () => {
    const a = createSong('a', '/music/a.mp3')
    const b = createSong('b', '/music/b.mp3')
    const c = createSong('c', '/music/c.mp3')
    const queueStoreModule = await import('../../stores/playQueueStore')
    const { restoreStartupMiniPlayer } = await import('../startupMiniPlayer')
    queueStoreModule.usePlayQueueStore.setState({
      queue: [a, b, c],
      originalQueue: [a, b, c],
      queueIds: ['qa', 'qb', 'qc'],
      originalQueueIds: ['qa', 'qb', 'qc'],
      currentIndex: 0,
      lastSongPath: c.path,
      queueSource: 'local',
      queueSourceKey: null,
    })

    const restored = restoreStartupMiniPlayer()
    expect(restored).toEqual(c)
    const state = queueStoreModule.usePlayQueueStore.getState()
    expect(state.currentIndex).toBe(2)
    expect(state.lastSongPath).toBe(c.path)
  })
})
