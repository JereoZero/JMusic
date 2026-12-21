import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { usePlayerStore } from '../playerStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../playQueueStore'
import { useLibraryStore } from '../libraryStore'
import type { Song } from '../../types'

const createMockSong = (overrides?: Partial<Song>): Song => ({
  id: 'test-id',
  title: 'Test Song',
  artist: 'Test Artist',
  album: 'Test Album',
  duration: 180,
  path: '/test/song.mp3',
  created_at: '2024-01-01T00:00:00.000Z',
  ...overrides,
})

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    playSong: vi.fn().mockResolvedValue(undefined),
    pauseSong: vi.fn().mockResolvedValue(undefined),
    resumeSong: vi.fn().mockResolvedValue(undefined),
    stopSong: vi.fn().mockResolvedValue(undefined),
    seekSong: vi.fn().mockResolvedValue(undefined),
    setVolume: vi.fn().mockResolvedValue(undefined),
    addPlayHistory: vi.fn().mockResolvedValue(undefined),
    getSongs: vi.fn().mockResolvedValue([]),
    getLikedSongs: vi.fn().mockResolvedValue({ songs: [] }),
    getHiddenPaths: vi.fn().mockResolvedValue([]),
    getPlaylistSongs: vi.fn().mockResolvedValue([]),
    getPlayHistory: vi.fn().mockResolvedValue([]),
    getLastPlayedSong: vi.fn().mockResolvedValue(null),
    updateMediaSession: vi.fn(),
    // 新增：系统媒体控制 / Gapless / 外部文件
    updateMediaControls: vi.fn().mockResolvedValue(undefined),
    clearMediaControls: vi.fn().mockResolvedValue(undefined),
    prepareNextSong: vi.fn().mockResolvedValue(undefined),
    getPlaybackSettings: vi.fn().mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
    }),
    playExternalFile: vi.fn().mockResolvedValue(undefined),
    takePendingOpenFiles: vi.fn().mockResolvedValue([]),
  },
}))

vi.mock('../../api/modules', () => ({ ...mockApi }))

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(vi.fn()),
}))

function mockMediaSession() {
  Object.defineProperty(window, 'navigator', {
    value: {
      mediaSession: {
        metadata: null,
        setActionHandler: vi.fn(),
        setPositionState: vi.fn(),
      },
    },
    writable: true,
    configurable: true,
  })
}

describe('playerStore - initial state', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
    })
    usePlayQueueStore.setState({
      queue: [],
      currentIndex: -1,
      originalQueue: [],
      lastSongPath: null,
    })
    vi.clearAllMocks()
  })

  it('should have null currentSong', () => {
    expect(usePlayerStore.getState().currentSong).toBeNull()
  })

  it('should have isPlaying = false', () => {
    expect(usePlayerStore.getState().isPlaying).toBe(false)
  })

  it('should have currentTime = 0', () => {
    expect(usePlayerStore.getState().currentTime).toBe(0)
  })
})

describe('playerStore - 播放次数', () => {
  it('播放成功后本地计数 +1，播放失败不增加', async () => {
    useLibraryStore.setState({ playCounts: new Map() })
    const song = createMockSong({ path: '/music/count-test.mp3' })

    await usePlayerStore.getState().playSong(song)
    expect(useLibraryStore.getState().playCounts.get(song.path)).toBe(1)

    await usePlayerStore.getState().playSong(song)
    expect(useLibraryStore.getState().playCounts.get(song.path)).toBe(2)

    mockApi.playSong.mockRejectedValueOnce(new Error('device error'))
    await usePlayerStore.getState().playSong(song)
    expect(useLibraryStore.getState().playCounts.get(song.path)).toBe(2)
  })
})

describe('playerStore - playSong', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
    })
    vi.clearAllMocks()
  })

  it('should call playSong API and set state', async () => {
    const song = createMockSong()
    await usePlayerStore.getState().playSong(song)

    expect(mockApi.playSong).toHaveBeenCalledWith(song.path)
    const state = usePlayerStore.getState()
    expect(state.currentSong).toEqual(song)
    expect(state.isPlaying).toBe(true)
    expect(state.currentTime).toBe(0)
    expect(state.duration).toBe(song.duration)
  })

  it('should set play queue when provided', async () => {
    const songs = [
      createMockSong({ id: '1', path: '/a.mp3' }),
      createMockSong({ id: '2', path: '/b.mp3' }),
    ]
    await usePlayerStore.getState().playSong(songs[1], songs, 'liked')

    const qState = usePlayQueueStore.getState()
    expect(qState.queue).toHaveLength(2)
    expect(qState.currentIndex).toBe(1)
    expect(qState.queueSource).toBe('liked')
  })

  it('复用同一批歌曲时更新队列来源但不重建队列', async () => {
    // 回归：复用分支原先只更新 currentIndex，会让「从我喜欢进入」仍沿用旧的
    // queueSource，随机播放按错误范围选歌
    const songs = [
      createMockSong({ id: '1', path: '/a.mp3' }),
      createMockSong({ id: '2', path: '/b.mp3' }),
    ]
    await usePlayerStore.getState().playSong(songs[0], songs, 'local')
    const queueBefore = usePlayQueueStore.getState().queue

    await usePlayerStore.getState().playSong(songs[1], songs, 'liked')

    const qState = usePlayQueueStore.getState()
    expect(qState.queueSource).toBe('liked')
    expect(qState.currentIndex).toBe(1)
    // 队列数组未被重建（复用而非重置）
    expect(qState.queue).toBe(queueBefore)
  })

  it('should finalize previous play history before new song', async () => {
    const prevSong = createMockSong({ id: 'prev', path: '/prev.mp3' })
    await usePlayerStore.getState().playSong(prevSong)
    vi.clearAllMocks()

    const newSong = createMockSong({ id: 'new', path: '/new.mp3' })
    await usePlayerStore.getState().playSong(newSong)

    expect(mockApi.addPlayHistory).toHaveBeenCalledWith(prevSong.path, expect.any(Number), false)
  })

  it('addPlayHistory 慢时连续 playSong 不并发调用 addPlayHistory', async () => {
    const songA = createMockSong({ id: 'a', path: '/a.mp3' })
    const songB = createMockSong({ id: 'b', path: '/b.mp3' })

    // 先播放 A，设置 currentPlayPath=A
    await usePlayerStore.getState().playSong(songA)
    vi.clearAllMocks()

    let activeCount = 0
    let maxActive = 0
    mockApi.addPlayHistory.mockImplementation(async () => {
      activeCount++
      maxActive = Math.max(maxActive, activeCount)
      await Promise.resolve()
      await Promise.resolve()
      activeCount--
    })

    // playSong(B) 触发 finalize(A, false)，currentPlayPath 清空
    // 后续 finalize 会 early return（currentPlayPath=null），不会并发
    await usePlayerStore.getState().playSong(songB)

    // 只应有 1 次 addPlayHistory（A 的 finalize），不并发
    expect(maxActive).toBe(1)
    expect(mockApi.addPlayHistory).toHaveBeenCalledTimes(1)
    expect(mockApi.addPlayHistory).toHaveBeenCalledWith(songA.path, expect.any(Number), false)
  })

  it('should handle API errors gracefully', async () => {
    mockApi.playSong.mockRejectedValueOnce(new Error('device error'))
    const song = createMockSong()
    await usePlayerStore.getState().playSong(song)

    const state = usePlayerStore.getState()
    expect(state.currentSong).toBeNull()
    expect(state.isPlaying).toBe(false)
  })
})

describe('playerStore - 进度循环（0 时长曲目）', () => {
  let frames: FrameRequestCallback[]

  beforeEach(() => {
    // 手动驱动 rAF，便于断言「是否还在继续调度」
    frames = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb)
      return frames.length
    })
    vi.stubGlobal('cancelAnimationFrame', () => {})

    // animationFrameId 是模块级变量，会被前序测试遗留的非 null 值污染，
    // 导致 startProgressTimer() 提前返回。destroy() 内部调用 resetModuleState()
    // → stopProgressTimer() 将其置空，是唯一可用的公开重置入口。
    usePlayerStore.getState().destroy()
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
    })
    vi.clearAllMocks()
    frames = []
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** 消费当前已排队的帧，返回实际执行的帧数 */
  function flushFrames(max = 5) {
    let ran = 0
    while (frames.length && ran < max) {
      const cb = frames.shift()!
      cb(performance.now())
      ran++
    }
    return ran
  }

  it('duration 为 0 时停止调度，不再 rAF 空转', async () => {
    await usePlayerStore.getState().playSong(createMockSong({ duration: 0 }))
    expect(frames.length).toBe(1) // playSong 启动了进度循环

    flushFrames()
    // 修复前：每帧都重新 requestAnimationFrame，会不断有新帧排队
    expect(frames.length).toBe(0)
  })

  it('duration 正常时持续调度以推进进度', async () => {
    await usePlayerStore.getState().playSong(createMockSong({ duration: 180 }))
    expect(frames.length).toBe(1)

    flushFrames()
    expect(frames.length).toBe(1) // 仍在继续调度下一帧
  })

  it('setState 节流期间进度仍按真实时间推进，而非每 100ms 只走一帧', async () => {
    // 回归：旧实现每帧用「被 100ms 节流的 store.currentTime + 单帧 delta」计算，
    // 进度每 100ms 只前进约 16ms（约 1/6 速度），只能靠后端 250ms 校准事件拉回
    let fakeNow = 1000
    vi.stubGlobal('performance', { now: () => fakeNow })

    await usePlayerStore.getState().playSong(createMockSong({ duration: 180 }))
    expect(frames.length).toBe(1)

    // 模拟 12 帧 × 20ms = 240ms 的真实时间流逝
    for (let i = 0; i < 12; i++) {
      fakeNow += 20
      const cb = frames.shift()
      expect(cb).toBeDefined()
      cb!(fakeNow)
    }

    const time = usePlayerStore.getState().currentTime
    expect(time).toBeGreaterThanOrEqual(0.2)
    expect(time).toBeLessThanOrEqual(0.24)
  })
})

describe('playerStore - togglePlay', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // 重置 playQueueStore 防止 persist 持久化的 queueSource 在测试间泄露
    usePlayQueueStore.setState({
      queue: [],
      currentIndex: -1,
      originalQueue: [],
      queueSource: 'local',
      lastSongPath: null,
    })
  })

  it('should play random when no currentSong', async () => {
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    mockApi.getSongs.mockResolvedValueOnce([createMockSong({ id: '1', path: '/1.mp3' })])
    await usePlayerStore.getState().togglePlay()

    expect(mockApi.playSong).toHaveBeenCalled()
    expect(usePlayerStore.getState().isPlaying).toBe(true)
  })

  it('should pause when currently playing', async () => {
    usePlayerStore.setState({
      currentSong: createMockSong(),
      isPlaying: true,
    })
    await usePlayerStore.getState().togglePlay()

    expect(mockApi.pauseSong).toHaveBeenCalled()
    expect(usePlayerStore.getState().isPlaying).toBe(false)
  })

  it('should resume when paused', async () => {
    usePlayerStore.setState({
      currentSong: createMockSong(),
      isPlaying: false,
    })
    await usePlayerStore.getState().togglePlay()

    expect(mockApi.resumeSong).toHaveBeenCalled()
    expect(usePlayerStore.getState().isPlaying).toBe(true)
  })
})

describe('playerStore - pause / resume / stop', () => {
  it('pause should call API and set isPlaying false', async () => {
    usePlayerStore.setState({ currentSong: createMockSong(), isPlaying: true })
    await usePlayerStore.getState().pause()

    expect(mockApi.pauseSong).toHaveBeenCalled()
    expect(usePlayerStore.getState().isPlaying).toBe(false)
  })

  it('resume should call API and set isPlaying true', async () => {
    usePlayerStore.setState({ currentSong: createMockSong(), isPlaying: false })
    await usePlayerStore.getState().resume()

    expect(mockApi.resumeSong).toHaveBeenCalled()
    expect(usePlayerStore.getState().isPlaying).toBe(true)
  })

  it('stop should call API, finalize history, and reset', async () => {
    usePlayerStore.setState({
      currentSong: createMockSong({ path: '/playing.mp3' }),
      isPlaying: true,
      currentTime: 42,
    })
    vi.clearAllMocks()

    await usePlayerStore.getState().stop()

    expect(mockApi.stopSong).toHaveBeenCalled()
    expect(usePlayerStore.getState().isPlaying).toBe(false)
    expect(usePlayerStore.getState().currentTime).toBe(0)
  })
})

describe('playerStore - seek', () => {
  it('should call seek API and update state', async () => {
    usePlayerStore.setState({
      currentSong: createMockSong(),
      isPlaying: true,
      currentTime: 10,
    })
    await usePlayerStore.getState().seek(30)

    expect(mockApi.seekSong).toHaveBeenCalledWith(30)
    expect(usePlayerStore.getState().currentTime).toBe(30)
  })
})

describe('playerStore - setVolume', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('should call API and update state', () => {
    void usePlayerStore.getState().setVolume(0.5)

    // 状态立即更新
    expect(usePlayerStore.getState().volume).toBe(0.5)
    // API 通过 debounce(100ms) 调用，需推进定时器
    vi.advanceTimersByTime(100)
    expect(mockApi.setVolume).toHaveBeenCalledWith(0.5)
  })

  it('should clamp volume between 0 and 1 via store usage', () => {
    void usePlayerStore.getState().setVolume(1.5)
    vi.advanceTimersByTime(100)

    // 越界值应被钳制到 1
    expect(mockApi.setVolume).toHaveBeenCalledWith(1)
    expect(usePlayerStore.getState().volume).toBe(1)
  })
})

describe('playerStore - playNext / playPrev', () => {
  it('playNext should advance queue and play next song', async () => {
    const songs = [
      createMockSong({ id: '1', path: '/1.mp3' }),
      createMockSong({ id: '2', path: '/2.mp3' }),
      createMockSong({ id: '3', path: '/3.mp3' }),
    ]
    usePlayQueueStore.setState({
      queue: [...songs],
      originalQueue: [...songs],
      currentIndex: 0,
      queueSource: 'local',
    })
    usePlayerStore.setState({
      currentSong: songs[0],
      isPlaying: true,
    })

    await usePlayerStore.getState().playNext()

    expect(mockApi.playSong).toHaveBeenCalledWith('/2.mp3')
    expect(usePlayerStore.getState().currentSong?.id).toBe('2')
  })

  it('playPrev should go to previous song', async () => {
    const songs = [
      createMockSong({ id: '1', path: '/1.mp3' }),
      createMockSong({ id: '2', path: '/2.mp3' }),
      createMockSong({ id: '3', path: '/3.mp3' }),
    ]
    usePlayQueueStore.setState({
      queue: [...songs],
      originalQueue: [...songs],
      currentIndex: 2,
      queueSource: 'local',
    })
    usePlayerStore.setState({
      currentSong: songs[2],
      isPlaying: true,
    })

    await usePlayerStore.getState().playPrev()

    expect(mockApi.playSong).toHaveBeenCalledWith('/2.mp3')
    expect(usePlayerStore.getState().currentSong?.id).toBe('2')
  })
})

describe('playerStore - playSongAtIndex', () => {
  it('should play song at specified index from queue', async () => {
    const songs = makeQueue(5)
    usePlayQueueStore.setState({
      queue: [...songs],
      originalQueue: [...songs],
      currentIndex: 0,
    })

    await usePlayerStore.getState().playSongAtIndex(2)

    expect(mockApi.playSong).toHaveBeenCalledWith('/music/3.mp3')
    expect(usePlayQueueStore.getState().currentIndex).toBe(2)
  })

  it('should do nothing when index out of bounds', async () => {
    usePlayQueueStore.setState({ queue: [], currentIndex: -1 })
    await usePlayerStore.getState().playSongAtIndex(0)

    expect(mockApi.playSong).not.toHaveBeenCalled()
  })
})

describe('playerStore - playRandomSong', () => {
  beforeEach(() => {
    // afterEach 的 restoreAllMocks 会清掉模块级 vi.fn 的默认实现，这里恢复基础返回值
    mockApi.getSongs.mockResolvedValue([])
    mockApi.getLikedSongs.mockResolvedValue({ songs: [] })
    mockApi.getHiddenPaths.mockResolvedValue([])
    usePlayQueueStore.setState({ queueSourceKey: null })
  })

  it('should play a random song from liked songs if available', async () => {
    const likedSongs = makeQueue(10)
    mockApi.getLikedSongs.mockResolvedValueOnce({ songs: likedSongs })
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'liked',
    })

    await usePlayerStore.getState().playRandomSong()

    expect(mockApi.playSong).toHaveBeenCalled()
    expect(usePlayerStore.getState().currentSong).toBeDefined()
  })

  it('should fall back to all songs if liked list empty', async () => {
    mockApi.getLikedSongs.mockResolvedValueOnce({ songs: [] })
    mockApi.getSongs.mockResolvedValueOnce(makeQueue(5))
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'liked',
    })

    await usePlayerStore.getState().playRandomSong()

    expect(mockApi.getSongs).toHaveBeenCalled()
    expect(mockApi.playSong).toHaveBeenCalled()
  })
})

describe('playerStore - restoreLastSong', () => {
  it('should restore last song in paused state', async () => {
    const songs = makeQueue(5)
    mockApi.getSongs.mockResolvedValueOnce(songs)
    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    usePlayQueueStore.setState({
      lastSongPath: '/music/3.mp3',
      queueSource: 'local',
      queueSourceKey: null,
      queue: [],
      originalQueue: [],
      currentIndex: -1,
    })

    await usePlayerStore.getState().restoreLastSong()

    expect(usePlayerStore.getState().currentSong?.id).toBe('3')
    expect(usePlayerStore.getState().isPlaying).toBe(false)
  })

  it('should not play when no last song (only restore local state)', async () => {
    // restoreLastSong 语义：无上次记录时仅恢复本地状态，不主动播放
    // 主动播放是 togglePlay 的职责（currentSong 为 null 时调用 playRandomSong）
    usePlayQueueStore.setState({ lastSongPath: null })

    await usePlayerStore.getState().restoreLastSong()

    expect(mockApi.playSong).not.toHaveBeenCalled()
  })
})

describe('playerStore - MediaSession', () => {
  it('should set media session metadata on update', () => {
    mockMediaSession()
    const song = createMockSong({ title: 'My Song', artist: 'My Artist', album: 'My Album' })
    usePlayerStore.getState().updateMediaSession(song)

    const ms = (window.navigator as any).mediaSession
    if (ms.metadata) {
      expect(ms.metadata.title).toBe('My Song')
      expect(ms.metadata.artist).toBe('My Artist')
      expect(ms.metadata.album).toBe('My Album')
    }
  })

  it('should not crash when mediaSession is unavailable', () => {
    const song = createMockSong()
    expect(() => usePlayerStore.getState().updateMediaSession(song)).not.toThrow()
  })

  it('duration 为 0 时不应调用 setPositionState（避免非法参数抛错）', () => {
    mockMediaSession()
    vi.stubGlobal(
      'MediaMetadata',
      class {
        title = ''
        artist = ''
        album = ''
        constructor(init: Partial<MediaMetadata>) {
          Object.assign(this, init)
        }
      }
    )
    const song = createMockSong({ duration: 0 })
    usePlayerStore.getState().updateMediaSession(song)

    const ms = (window.navigator as any).mediaSession
    expect(ms.metadata.title).toBe('Test Song')
    expect(ms.setPositionState).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

function makeQueue(count: number): Song[] {
  return Array.from({ length: count }, (_, i) =>
    createMockSong({ id: String(i + 1), title: `Song ${i + 1}`, path: `/music/${i + 1}.mp3` })
  )
}

describe('playerStore - finalizePlayHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
    })
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
    })
  })

  it('should record play history when stopping playback', async () => {
    const song = createMockSong({ path: '/some/song.mp3' })
    await usePlayerStore.getState().playSong(song)

    vi.clearAllMocks()

    usePlayerStore.setState({ currentTime: 45 })
    await usePlayerStore.getState().stop()

    expect(mockApi.addPlayHistory).toHaveBeenCalledWith('/some/song.mp3', expect.any(Number), false)
  })

  it('should record play history when playing new song', async () => {
    const song1 = createMockSong({ id: '1', path: '/1.mp3' })
    const song2 = createMockSong({ id: '2', path: '/2.mp3' })

    await usePlayerStore.getState().playSong(song1)
    vi.clearAllMocks()

    await usePlayerStore.getState().playSong(song2)

    expect(mockApi.addPlayHistory).toHaveBeenCalledWith('/1.mp3', expect.any(Number), false)
  })
})

describe('playerStore - 播放失败回滚与清空队列', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockApi.playSong.mockResolvedValue(undefined)
    mockApi.addPlayHistory.mockResolvedValue(undefined)
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'local',
      lastSongPath: null,
    })
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
    })
  })

  it('切歌失败时不结算上一首历史，并回滚队列索引与来源', async () => {
    const songs = makeQueue(3)
    await usePlayerStore.getState().playSong(songs[0], songs, 'local')
    vi.clearAllMocks()

    mockApi.playSong.mockRejectedValueOnce(new Error('decode failed'))
    await usePlayerStore.getState().playSong(songs[2], songs, 'liked')

    const qState = usePlayQueueStore.getState()
    const pState = usePlayerStore.getState()
    expect(pState.currentSong?.id).toBe('1')
    expect(pState.isPlaying).toBe(true)
    expect(qState.currentIndex).toBe(0)
    expect(qState.queueSource).toBe('local')
    expect(mockApi.addPlayHistory).not.toHaveBeenCalled()
  })

  it('下一首播放失败时回滚 currentIndex 与 lastSongPath', async () => {
    const songs = makeQueue(3)
    await usePlayerStore.getState().playSong(songs[0], songs, 'local')
    vi.clearAllMocks()

    mockApi.playSong.mockRejectedValueOnce(new Error('decode failed'))
    await usePlayerStore.getState().playNext()

    const qState = usePlayQueueStore.getState()
    expect(usePlayerStore.getState().currentSong?.id).toBe('1')
    expect(qState.currentIndex).toBe(0)
    expect(qState.lastSongPath).toBe('/music/1.mp3')
  })

  it('clearQueue 后停止播放并清空当前歌曲', async () => {
    const songs = makeQueue(2)
    await usePlayerStore.getState().playSong(songs[0], songs, 'local')
    vi.clearAllMocks()

    usePlayQueueStore.getState().clearQueue()
    // clearQueue 内部动态 import playerStore 后异步停止播放
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(mockApi.stopSong).toHaveBeenCalled()
    expect(usePlayQueueStore.getState().queue).toHaveLength(0)
    expect(usePlayerStore.getState().currentSong).toBeNull()
    expect(usePlayerStore.getState().isPlaying).toBe(false)
  })
})

describe('playerStore - 队列优先、快照恢复与重排', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockApi.playSong.mockResolvedValue(undefined)
    mockApi.getSongs.mockResolvedValue([])
    mockApi.getLikedSongs.mockResolvedValue({ songs: [] })
    mockApi.getHiddenPaths.mockResolvedValue([])
    mockApi.getPlaylistSongs.mockResolvedValue([])
    mockApi.getPlayHistory.mockResolvedValue([])
    mockApi.getLastPlayedSong.mockResolvedValue(null)
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    useLibraryStore.setState({ songs: [], hiddenPaths: new Set() })
    usePlayerStore.setState({ currentSong: null, isPlaying: false, currentTime: 0, duration: 0 })
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: null,
      currentIndex: -1,
    })
  })

  it('无当前曲但有预填队列时，togglePlay 从队列第一首开始而不是重新随机', async () => {
    const songs = makeQueue(3)
    usePlayQueueStore.setState({
      queue: [...songs],
      originalQueue: [...songs],
      currentIndex: -1,
      queueSource: 'playlist',
      queueSourceKey: 'p1',
    })

    await usePlayerStore.getState().togglePlay()

    expect(mockApi.playSong).toHaveBeenCalledWith('/music/1.mp3')
    expect(usePlayerStore.getState().currentSong?.id).toBe('1')
    expect(usePlayQueueStore.getState().currentIndex).toBe(0)
    expect(usePlayQueueStore.getState().queueSourceKey).toBe('p1')
  })

  it('restoreLastSong 优先恢复持久化队列快照（保留专辑顺序、来源与上下文键）', async () => {
    const songs = makeQueue(3)
    mockApi.getSongs.mockResolvedValue(songs)
    const customOrder = [songs[2], songs[0], songs[1]]
    usePlayQueueStore.setState({
      queue: [...customOrder],
      originalQueue: [...customOrder],
      currentIndex: 0,
      queueSource: 'album',
      queueSourceKey: '周杰伦|叶惠美',
      lastSongPath: songs[2].path,
    })

    await usePlayerStore.getState().restoreLastSong()

    const q = usePlayQueueStore.getState()
    expect(q.queue.map((s) => s.id)).toEqual(['3', '1', '2'])
    expect(q.originalQueue.map((s) => s.id)).toEqual(['3', '1', '2'])
    expect(q.currentIndex).toBe(0)
    expect(q.queueSource).toBe('album')
    expect(q.queueSourceKey).toBe('周杰伦|叶惠美')
    expect(usePlayerStore.getState().currentSong?.id).toBe('3')
    expect(usePlayerStore.getState().isPlaying).toBe(false)
    expect(mockApi.playSong).not.toHaveBeenCalled()
  })

  it('旧版无快照时按歌单来源重建，并过滤隐藏歌曲', async () => {
    const songs = makeQueue(3)
    mockApi.getSongs.mockResolvedValue(songs)
    mockApi.getHiddenPaths.mockResolvedValue(['/music/2.mp3'])
    mockApi.getPlaylistSongs.mockResolvedValue([songs[0], songs[1], songs[2]])
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'playlist',
      queueSourceKey: 'p1',
      lastSongPath: '/music/3.mp3',
    })

    await usePlayerStore.getState().restoreLastSong()

    const q = usePlayQueueStore.getState()
    expect(mockApi.getPlaylistSongs).toHaveBeenCalledWith('p1')
    expect(q.queue.map((s) => s.id)).toEqual(['1', '3'])
    expect(q.currentIndex).toBe(1)
    expect(q.queueSource).toBe('playlist')
    expect(q.queueSourceKey).toBe('p1')
    expect(usePlayerStore.getState().currentSong?.id).toBe('3')
    expect(usePlayerStore.getState().isPlaying).toBe(false)
  })

  it('顺序模式下列表重新排序后，点击同一批歌曲会同步最新队列顺序', async () => {
    const songs = makeQueue(3)
    await usePlayerStore.getState().playSong(songs[0], songs, 'local')
    const reordered = [songs[2], songs[1], songs[0]]

    await usePlayerStore.getState().playSong(songs[0], reordered, 'local')

    const q = usePlayQueueStore.getState()
    expect(q.queue.map((s) => s.id)).toEqual(['3', '2', '1'])
    expect(q.originalQueue.map((s) => s.id)).toEqual(['3', '2', '1'])
    expect(q.currentIndex).toBe(2)
    expect(usePlayerStore.getState().currentSong?.id).toBe('1')
  })

  it('随机模式下列表顺序变化只同步 originalQueue，不重新洗牌当前队列', async () => {
    const songs = makeQueue(3)
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'shuffle' } })
    await usePlayerStore.getState().playSong(songs[1], songs, 'album', 'al')
    const shuffledQueue = usePlayQueueStore.getState().queue.map((s) => s.path)
    const reordered = [songs[2], songs[1], songs[0]]

    await usePlayerStore.getState().playSong(songs[0], reordered, 'album', 'al')

    const q = usePlayQueueStore.getState()
    expect(q.queue.map((s) => s.path)).toEqual(shuffledQueue)
    expect(q.originalQueue.map((s) => s.id)).toEqual(['3', '2', '1'])
    expect(usePlayerStore.getState().currentSong?.id).toBe('1')
  })
})
