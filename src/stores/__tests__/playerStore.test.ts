import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { usePlayerStore, trackInitialLibraryLoad, prepareGaplessNext } from '../playerStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../playQueueStore'
import { useLibraryStore } from '../libraryStore'
import {
  getCachedPlayHistory,
  getPlayHistoryCacheRevision,
  writePlayHistoryCache,
} from '../../utils/playHistoryCache'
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
    setNowPlayingTitle: vi.fn(),
    // 新增：系统媒体控制 / Gapless / 外部文件
    updateMediaControls: vi.fn().mockResolvedValue(undefined),
    clearMediaControls: vi.fn().mockResolvedValue(undefined),
    prepareNextSong: vi.fn().mockResolvedValue(undefined),
    pickProducerNextTrack: vi.fn(),
    setProducerMode: vi.fn().mockResolvedValue(undefined),
    getPlaybackSettings: vi.fn().mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
    }),
    playExternalFile: vi.fn().mockResolvedValue(undefined),
    takePendingOpenFiles: vi.fn().mockResolvedValue([]),
  },
}))

vi.mock('../../api/modules', async () => {
  const { createMockCoverApi } = await import('../../test/coverMocks')
  return { ...createMockCoverApi(), ...mockApi }
})

const { toastMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), {
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  }),
}))
vi.mock('sonner', () => ({ toast: toastMock }))

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(vi.fn()),
}))

interface MockMediaSession {
  metadata: { title: string; artist: string; album: string } | null
  setActionHandler: ReturnType<typeof vi.fn>
  setPositionState: ReturnType<typeof vi.fn>
}

function getMockMediaSession(): MockMediaSession {
  return (window.navigator as unknown as { mediaSession: MockMediaSession }).mediaSession
}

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

describe('playerStore - 播放次数（后端结算事件驱动）', () => {
  it('playSong 不本地加计数；收到 play_counted 事件才更新次数与最近播放', async () => {
    const listeners = new Map<string, (event: { payload: unknown }) => void>()
    const { listen } = await import('@tauri-apps/api/event')
    vi.mocked(listen).mockImplementation((event, cb) => {
      listeners.set(event, cb as unknown as (e: { payload: unknown }) => void)
      return Promise.resolve(() => {})
    })
    mockApi.takePendingOpenFiles.mockResolvedValue([])
    useLibraryStore.setState({ playCounts: new Map(), lastPlayedAt: new Map() })
    usePlayerStore.getState().destroy()
    usePlayerStore.getState().initEventListeners()
    const song = createMockSong({ path: '/music/count-test.mp3' })

    await usePlayerStore.getState().playSong(song)
    expect(useLibraryStore.getState().playCounts.get(song.path)).toBeUndefined()
    expect(mockApi.addPlayHistory).not.toHaveBeenCalled()

    listeners.get('play_counted')?.({ payload: { sessionId: 1, path: song.path } })
    expect(useLibraryStore.getState().playCounts.get(song.path)).toBe(1)
    expect(useLibraryStore.getState().lastPlayedAt.has(song.path)).toBe(true)

    listeners.get('play_counted')?.({ payload: { sessionId: 2, path: song.path } })
    expect(useLibraryStore.getState().playCounts.get(song.path)).toBe(2)

    // 事件对缺失/非法 path 容错
    listeners.get('play_counted')?.({ payload: { sessionId: 3, path: '' } })
    expect(useLibraryStore.getState().playCounts.get('')).toBeUndefined()
    usePlayerStore.getState().destroy()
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

    expect(mockApi.playSong).toHaveBeenCalledWith(song.path, expect.any(Number))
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

  it('切换歌曲不从前端写播放历史（由后端统一结算）', async () => {
    const prevSong = createMockSong({ id: 'prev', path: '/prev.mp3' })
    await usePlayerStore.getState().playSong(prevSong)
    vi.clearAllMocks()

    const newSong = createMockSong({ id: 'new', path: '/new.mp3' })
    await usePlayerStore.getState().playSong(newSong)

    expect(mockApi.playSong).toHaveBeenCalledWith(newSong.path, expect.any(Number))
    expect(mockApi.addPlayHistory).not.toHaveBeenCalled()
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

describe('playerStore - 进度事件驱动（无 rAF 循环）', () => {
  beforeEach(() => {
    usePlayerStore.getState().destroy()
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
    })
    vi.clearAllMocks()
  })

  it('playSong 不再启动 requestAnimationFrame 进度循环', async () => {
    const raf = vi.fn(() => 1)
    vi.stubGlobal('requestAnimationFrame', raf)
    await usePlayerStore.getState().playSong(createMockSong({ duration: 180 }))
    expect(raf).not.toHaveBeenCalled()
  })

  it('playback_progress 事件直接更新 currentTime 与 duration', async () => {
    const listeners = new Map<string, (event: { payload: unknown }) => void>()
    const { listen } = await import('@tauri-apps/api/event')
    vi.mocked(listen).mockImplementation((event, cb) => {
      listeners.set(event, cb as unknown as (e: { payload: unknown }) => void)
      return Promise.resolve(() => {})
    })

    mockApi.takePendingOpenFiles.mockResolvedValue([])
    usePlayerStore.getState().destroy()
    usePlayerStore.getState().initEventListeners()
    await usePlayerStore.getState().playSong(createMockSong({ duration: 180 }))

    listeners.get('playback_progress')?.({ payload: { position: 12.5, duration: 180 } })
    expect(usePlayerStore.getState().currentTime).toBe(12.5)

    // 暂停期间事件不覆盖当前位置
    usePlayerStore.setState({ isPlaying: false })
    listeners.get('playback_progress')?.({ payload: { position: 13, duration: 180 } })
    expect(usePlayerStore.getState().currentTime).toBe(12.5)

    usePlayerStore.getState().destroy()
  })

  it('seek 成功后短窗口内丢弃旧位置 playback_progress，窗口外恢复事件驱动（#249）', async () => {
    const listeners = new Map<string, (event: { payload: unknown }) => void>()
    const { listen } = await import('@tauri-apps/api/event')
    vi.mocked(listen).mockImplementation((event, cb) => {
      listeners.set(event, cb as unknown as (e: { payload: unknown }) => void)
      return Promise.resolve(() => {})
    })

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    mockApi.takePendingOpenFiles.mockResolvedValue([])
    usePlayerStore.getState().destroy()
    usePlayerStore.getState().initEventListeners()
    await usePlayerStore.getState().playSong(createMockSong({ duration: 180 }))

    await usePlayerStore.getState().seek(30)
    expect(usePlayerStore.getState().currentTime).toBe(30)

    // 模拟 seek 返回后才到达的旧位置事件：应被丢弃，不能把进度拽回
    listeners.get('playback_progress')?.({ payload: { position: 10.2, duration: 180 } })
    expect(usePlayerStore.getState().currentTime).toBe(30)

    // 守卫窗口过后，新位置事件恢复正常更新
    nowSpy.mockReturnValue(1_000_500)
    listeners.get('playback_progress')?.({ payload: { position: 30.6, duration: 180 } })
    expect(usePlayerStore.getState().currentTime).toBe(30.6)

    nowSpy.mockRestore()
    usePlayerStore.getState().destroy()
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

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('playerStore - 加载中暂停/连点竞态（S5-21）', () => {
  beforeEach(() => {
    usePlayerStore.getState().destroy()
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'local',
      lastSongPath: null,
    })
    vi.clearAllMocks()
    mockApi.playSong.mockReset().mockResolvedValue(undefined)
    mockApi.pauseSong.mockReset().mockResolvedValue(undefined)
    mockApi.resumeSong.mockReset().mockResolvedValue(undefined)
    mockApi.stopSong.mockReset().mockResolvedValue(undefined)
    mockApi.updateMediaControls.mockResolvedValue(undefined)
    mockApi.takePendingOpenFiles.mockResolvedValue([])
  })

  afterEach(() => {
    usePlayerStore.getState().destroy()
    mockApi.playSong.mockReset().mockResolvedValue(undefined)
    mockApi.pauseSong.mockReset().mockResolvedValue(undefined)
    mockApi.resumeSong.mockReset().mockResolvedValue(undefined)
  })

  it('加载中再次点击播放/暂停不重复加载，加载完成后保持暂停且再次点击走 resumeSong', async () => {
    const song = createMockSong({ path: '/slow.mp3' })
    usePlayerStore.setState({ currentSong: song, isPlaying: false, duration: song.duration })
    const playGate = createDeferred<void>()
    mockApi.playSong.mockReturnValueOnce(playGate.promise)

    const loadPromise = usePlayerStore.getState().togglePlay()
    await Promise.resolve()
    expect(mockApi.playSong).toHaveBeenCalledTimes(1)

    await usePlayerStore.getState().togglePlay()
    expect(mockApi.playSong).toHaveBeenCalledTimes(1)
    expect(mockApi.pauseSong).toHaveBeenCalledTimes(1)
    expect(usePlayerStore.getState().isPlaying).toBe(false)

    playGate.resolve()
    await loadPromise
    expect(mockApi.playSong).toHaveBeenCalledTimes(1)
    expect(mockApi.pauseSong).toHaveBeenCalledTimes(2)
    expect(usePlayerStore.getState().currentSong?.path).toBe('/slow.mp3')
    expect(usePlayerStore.getState().isPlaying).toBe(false)

    await usePlayerStore.getState().togglePlay()
    expect(mockApi.playSong).toHaveBeenCalledTimes(1)
    expect(mockApi.resumeSong).toHaveBeenCalledTimes(1)
    expect(usePlayerStore.getState().isPlaying).toBe(true)
  })

  it('加载中快速连点只发起一次加载，撤销暂停后加载完成进入播放', async () => {
    const song = createMockSong({ path: '/rapid.mp3' })
    usePlayerStore.setState({ currentSong: song, isPlaying: false, duration: song.duration })
    const playGate = createDeferred<void>()
    mockApi.playSong.mockReturnValueOnce(playGate.promise)

    const loadPromise = usePlayerStore.getState().togglePlay()
    await Promise.resolve()
    await usePlayerStore.getState().togglePlay()
    await usePlayerStore.getState().togglePlay()

    expect(mockApi.playSong).toHaveBeenCalledTimes(1)
    expect(mockApi.pauseSong).toHaveBeenCalledTimes(1)
    expect(mockApi.resumeSong).toHaveBeenCalledTimes(1)

    playGate.resolve()
    await loadPromise
    expect(usePlayerStore.getState().isPlaying).toBe(true)
    expect(usePlayerStore.getState().currentSong?.path).toBe('/rapid.mp3')
  })

  it('加载中收到媒体暂停事件会登记暂停意图，加载完成后保持暂停', async () => {
    const listeners = new Map<string, (event: { payload: unknown }) => void>()
    const { listen } = await import('@tauri-apps/api/event')
    vi.mocked(listen).mockImplementation((event, cb) => {
      listeners.set(event, cb as unknown as (e: { payload: unknown }) => void)
      return Promise.resolve(() => {})
    })
    usePlayerStore.getState().initEventListeners()

    const song = createMockSong({ path: '/media-pause.mp3' })
    usePlayerStore.setState({ currentSong: song, isPlaying: false, duration: song.duration })
    const playGate = createDeferred<void>()
    mockApi.playSong.mockReturnValueOnce(playGate.promise)

    const loadPromise = usePlayerStore.getState().togglePlay()
    await Promise.resolve()
    listeners.get('media_control')?.({ payload: { action: 'pause' } })
    expect(mockApi.pauseSong).toHaveBeenCalledTimes(1)

    playGate.resolve()
    await loadPromise
    expect(usePlayerStore.getState().currentSong?.path).toBe('/media-pause.mp3')
    expect(usePlayerStore.getState().isPlaying).toBe(false)
  })

  it('加载中切歌：旧请求晚到不覆盖新请求与新的播放状态', async () => {
    const songA = createMockSong({ id: 'a', path: '/a.mp3' })
    const songB = createMockSong({ id: 'b', path: '/b.mp3' })
    const gateA = createDeferred<void>()
    const gateB = createDeferred<void>()
    mockApi.playSong.mockImplementation((path: string) =>
      path === songA.path ? gateA.promise : gateB.promise
    )
    usePlayerStore.setState({ currentSong: songA, isPlaying: false, duration: songA.duration })

    const loadA = usePlayerStore.getState().togglePlay()
    await Promise.resolve()
    await usePlayerStore.getState().togglePlay()
    const loadB = usePlayerStore.getState().playSong(songB)
    expect(mockApi.playSong).toHaveBeenCalledTimes(2)

    gateA.resolve()
    await loadA
    expect(usePlayerStore.getState().currentSong?.path).not.toBe(songB.path)

    gateB.resolve()
    await loadB
    expect(usePlayerStore.getState().currentSong?.path).toBe('/b.mp3')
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
    // 先完成一次播放让 backendLoaded=true，再模拟暂停态，避免依赖前序用例的模块级状态。
    await usePlayerStore.getState().playSong(createMockSong())
    usePlayerStore.setState({ currentSong: createMockSong(), isPlaying: false })
    vi.clearAllMocks()
    await usePlayerStore.getState().resume()

    expect(mockApi.resumeSong).toHaveBeenCalled()
    expect(usePlayerStore.getState().isPlaying).toBe(true)
  })

  it('stop should call API and reset (history settled by backend)', async () => {
    usePlayerStore.setState({
      currentSong: createMockSong({ path: '/playing.mp3' }),
      isPlaying: true,
      currentTime: 42,
    })
    vi.clearAllMocks()

    await usePlayerStore.getState().stop()

    expect(mockApi.stopSong).toHaveBeenCalled()
    expect(mockApi.addPlayHistory).not.toHaveBeenCalled()
    expect(usePlayerStore.getState().isPlaying).toBe(false)
    expect(usePlayerStore.getState().currentTime).toBe(0)
  })
})

describe('playerStore - seek', () => {
  it('should call seek API and update state', async () => {
    const song = createMockSong()
    await usePlayerStore.getState().playSong(song)
    usePlayerStore.setState({ isPlaying: true, currentTime: 10 })
    mockApi.seekSong.mockClear()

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

    expect(mockApi.playSong).toHaveBeenCalledWith('/2.mp3', expect.any(Number))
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

    expect(mockApi.playSong).toHaveBeenCalledWith('/2.mp3', expect.any(Number))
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

    expect(mockApi.playSong).toHaveBeenCalledWith('/music/3.mp3', expect.any(Number))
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
  beforeEach(() => {
    // 重置模块级 backendLoaded/playOperationId 等运行时状态，避免前序播放用例影响恢复语义
    usePlayerStore.getState().destroy()
    vi.clearAllMocks()
  })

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

    const ms = getMockMediaSession()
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

    const ms = getMockMediaSession()
    expect(ms.metadata?.title).toBe('Test Song')
    expect(ms.setPositionState).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

function makeQueue(count: number): Song[] {
  return Array.from({ length: count }, (_, i) =>
    createMockSong({ id: String(i + 1), title: `Song ${i + 1}`, path: `/music/${i + 1}.mp3` })
  )
}

describe('playerStore - 后端结算事件消费', () => {
  let listeners: Map<string, (event: { payload: unknown }) => void>

  beforeEach(async () => {
    vi.clearAllMocks()
    listeners = new Map()
    const { listen } = await import('@tauri-apps/api/event')
    vi.mocked(listen).mockImplementation((event, cb) => {
      listeners.set(event, cb as unknown as (e: { payload: unknown }) => void)
      return Promise.resolve(() => {})
    })
    mockApi.takePendingOpenFiles.mockResolvedValue([])
    usePlayerStore.getState().destroy()
    usePlayerStore.getState().initEventListeners()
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

  it('停止/切歌不再由前端写历史（统一等待后端结算）', async () => {
    const song = createMockSong({ path: '/some/song.mp3' })
    await usePlayerStore.getState().playSong(song)
    vi.clearAllMocks()

    await usePlayerStore.getState().stop()
    expect(mockApi.addPlayHistory).not.toHaveBeenCalled()
  })

  it('play_history_settled 事件失效播放历史缓存', () => {
    writePlayHistoryCache([])
    expect(getCachedPlayHistory()).not.toBeNull()
    const revisionBefore = getPlayHistoryCacheRevision()

    listeners.get('play_history_settled')?.({
      payload: {
        sessionId: 1,
        path: '/some/song.mp3',
        duration: 45,
        completed: false,
      },
    })

    expect(getCachedPlayHistory()).toBeNull()
    expect(getPlayHistoryCacheRevision()).toBe(revisionBefore + 1)
  })

  it('play_counted 忽略外部文件路径', async () => {
    useLibraryStore.setState({ playCounts: new Map(), lastPlayedAt: new Map() })
    await usePlayerStore.getState().playExternalPaths(['/outside/test.mp3'])
    listeners.get('play_counted')?.({
      payload: { sessionId: 1, path: '/outside/test.mp3' },
    })
    expect(useLibraryStore.getState().playCounts.has('/outside/test.mp3')).toBe(false)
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
    // 通过已注册桥同步联动：不等待微任务，currentSong 立即清空
    expect(usePlayerStore.getState().currentSong).toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(mockApi.stopSong).toHaveBeenCalled()
    expect(usePlayQueueStore.getState().queue).toHaveLength(0)
    expect(usePlayerStore.getState().currentSong).toBeNull()
    expect(usePlayerStore.getState().isPlaying).toBe(false)
  })
})

describe('playerStore - playback_error 保留当前歌曲与队列（S5-22）', () => {
  let listeners: Map<string, (event: { payload: unknown }) => void>

  beforeEach(async () => {
    vi.clearAllMocks()
    listeners = new Map()
    const { listen } = await import('@tauri-apps/api/event')
    vi.mocked(listen).mockImplementation((event, cb) => {
      listeners.set(event, cb as unknown as (e: { payload: unknown }) => void)
      return Promise.resolve(() => {})
    })
    mockApi.playSong.mockResolvedValue(undefined)
    mockApi.takePendingOpenFiles.mockResolvedValue([])
    usePlayerStore.getState().destroy()
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: null,
    })
    usePlayerStore.getState().initEventListeners()
  })

  afterEach(() => {
    usePlayerStore.getState().destroy()
  })

  it('流/设备故障仅停止播放并保留当前歌曲与队列位置，重试会重新加载当前曲', async () => {
    const songs = makeQueue(3)
    await usePlayerStore.getState().playSong(songs[0], songs, 'local')
    const currentOpId = mockApi.playSong.mock.calls[
      mockApi.playSong.mock.calls.length - 1
    ]?.[1] as number
    usePlayerStore.setState({ currentTime: 42, duration: 200 })
    vi.clearAllMocks()
    mockApi.playSong.mockResolvedValue(undefined)

    listeners.get('playback_error')?.({
      payload: { error: 'Audio output stream lost, cannot resume', operationId: currentOpId },
    })

    const pState = usePlayerStore.getState()
    const qState = usePlayQueueStore.getState()
    expect(pState.currentSong?.id).toBe('1')
    expect(pState.isPlaying).toBe(false)
    expect(pState.currentTime).toBe(0)
    expect(pState.duration).toBe(200)
    expect(qState.queue).toHaveLength(3)
    expect(qState.currentIndex).toBe(0)
    expect(qState.queueSource).toBe('local')
    expect(qState.lastSongPath).toBe('/music/1.mp3')
    // 失败提示由发起命令的 catch 统一弹出，事件监听器不重复 toast
    expect(toastMock.error).not.toHaveBeenCalled()

    // 故障后 backendLoaded=false：点击播放按当前歌曲重新加载，而不是静默 resume 失败
    await usePlayerStore.getState().togglePlay()
    expect(mockApi.playSong).toHaveBeenCalledWith('/music/1.mp3', expect.any(Number))
    expect(usePlayerStore.getState().currentSong?.id).toBe('1')
    expect(usePlayerStore.getState().isPlaying).toBe(true)
    expect(usePlayQueueStore.getState().currentIndex).toBe(0)
  })

  it('播放命令失败并伴随 playback_error 事件时只弹一次错误提示', async () => {
    const songs = makeQueue(1)
    mockApi.playSong.mockRejectedValueOnce(new Error('播放设备不可用'))

    const pending = usePlayerStore.getState().playSong(songs[0], songs, 'local')
    const currentOpId = mockApi.playSong.mock.calls[
      mockApi.playSong.mock.calls.length - 1
    ]?.[1] as number
    listeners.get('playback_error')?.({
      payload: { error: '播放设备不可用', operationId: currentOpId },
    })
    await pending

    expect(toastMock.error).toHaveBeenCalledTimes(1)
    expect(toastMock.error).toHaveBeenCalledWith('播放设备不可用')
  })

  it('旧播放操作迟到的 playback_error 事件不会重置新歌状态', async () => {
    const songs = makeQueue(2)
    await usePlayerStore.getState().playSong(songs[0], songs, 'local')
    const oldOpId = mockApi.playSong.mock.calls[
      mockApi.playSong.mock.calls.length - 1
    ]?.[1] as number

    await usePlayerStore.getState().playSong(songs[1], songs, 'local')
    const currentOpId = mockApi.playSong.mock.calls[
      mockApi.playSong.mock.calls.length - 1
    ]?.[1] as number
    expect(currentOpId).not.toBe(oldOpId)
    usePlayerStore.setState({ currentTime: 23, duration: 200 })

    listeners.get('playback_error')?.({
      payload: { error: '旧操作播放设备不可用', operationId: oldOpId },
    })

    const afterStale = usePlayerStore.getState()
    expect(afterStale.currentSong?.id).toBe('2')
    expect(afterStale.isPlaying).toBe(true)
    expect(afterStale.currentTime).toBe(23)
    expect(afterStale.duration).toBe(200)

    listeners.get('playback_error')?.({
      payload: { error: '当前操作输出流丢失', operationId: currentOpId },
    })
    const afterCurrent = usePlayerStore.getState()
    expect(afterCurrent.currentSong?.id).toBe('2')
    expect(afterCurrent.isPlaying).toBe(false)
    expect(afterCurrent.currentTime).toBe(0)
  })
})

describe('playerStore - 队列优先、快照恢复与重排', () => {
  beforeEach(() => {
    // 重置模块级 backendLoaded/playOperationId 等运行时状态（前序播放用例会置 backendLoaded=true）
    usePlayerStore.getState().destroy()
    vi.clearAllMocks()
    mockApi.playSong.mockResolvedValue(undefined)
    mockApi.getSongs.mockResolvedValue([])
    mockApi.getLikedSongs.mockResolvedValue({ songs: [] })
    mockApi.getHiddenPaths.mockResolvedValue([])
    mockApi.getPlaylistSongs.mockResolvedValue([])
    mockApi.getPlayHistory.mockResolvedValue([])
    mockApi.getLastPlayedSong.mockResolvedValue(null)
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    useLibraryStore.setState({ songs: [], hiddenPaths: new Set(), hiddenPathsLoaded: false })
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

    expect(mockApi.playSong).toHaveBeenCalledWith('/music/1.mp3', expect.any(Number))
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

  it('restoreLastSong 重建持久化队列时保留重复项/洗牌后的条目 id，缺失歌曲与其 id 同步丢弃', async () => {
    const a = createMockSong({ id: 'a', title: 'A', path: '/music/a.mp3' })
    const dup = createMockSong({ id: 'dup', title: 'Dup', path: '/music/dup.mp3' })
    const b = createMockSong({ id: 'b', title: 'B', path: '/music/b.mp3' })
    const missing = createMockSong({ id: 'missing', title: 'Missing', path: '/music/missing.mp3' })
    // 曲库返回的是全新 Song 引用（按 path 重建），且不含已移除的 missing
    mockApi.getSongs.mockResolvedValue([{ ...a }, { ...b }, { ...dup }])
    usePlayQueueStore.setState({
      queue: [dup, missing, b, a, dup],
      originalQueue: [a, dup, missing, dup, b],
      queueIds: ['q-dup1', 'q-missing', 'q-b', 'q-a', 'q-dup2'],
      originalQueueIds: ['q-a', 'q-dup1', 'q-missing', 'q-dup2', 'q-b'],
      currentIndex: 2,
      queueSource: 'album',
      queueSourceKey: '周杰伦|叶惠美',
      lastSongPath: b.path,
    })

    await usePlayerStore.getState().restoreLastSong()

    const q = usePlayQueueStore.getState()
    expect(q.queue.map((s) => s.path)).toEqual([
      '/music/dup.mp3',
      '/music/b.mp3',
      '/music/a.mp3',
      '/music/dup.mp3',
    ])
    expect(q.queueIds).toEqual(['q-dup1', 'q-b', 'q-a', 'q-dup2'])
    expect(q.originalQueue.map((s) => s.path)).toEqual([
      '/music/a.mp3',
      '/music/dup.mp3',
      '/music/dup.mp3',
      '/music/b.mp3',
    ])
    expect(q.originalQueueIds).toEqual(['q-a', 'q-dup1', 'q-dup2', 'q-b'])
    expect(q.currentIndex).toBe(1)
    expect(q.queueSource).toBe('album')
    expect(q.queueSourceKey).toBe('周杰伦|叶惠美')
    expect(usePlayerStore.getState().currentSong?.path).toBe('/music/b.mp3')
    expect(mockApi.playSong).not.toHaveBeenCalled()

    // 删除队列第一个重复项：originalQueue 按 id 只删除对应的 q-dup1，保留另一个重复项
    usePlayQueueStore.getState().removeFromQueue(0)
    const after = usePlayQueueStore.getState()
    expect(after.queueIds).toEqual(['q-b', 'q-a', 'q-dup2'])
    expect(after.originalQueueIds).toEqual(['q-a', 'q-dup2', 'q-b'])
    expect(after.originalQueue.map((s) => s.path)).toEqual([
      '/music/a.mp3',
      '/music/dup.mp3',
      '/music/b.mp3',
    ])
  })

  it('空隐藏列表冷启动复用初始 hidden 加载，恢复队列只请求一次 get_hidden_paths（S5-16）', async () => {
    const songs = makeQueue(3)
    mockApi.getSongs.mockResolvedValue(songs)
    mockApi.getHiddenPaths.mockResolvedValue([])
    mockApi.getPlaylistSongs.mockResolvedValue(songs)
    useLibraryStore.setState({ songs: [], hiddenPaths: new Set(), hiddenPathsLoaded: false })
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'playlist',
      queueSourceKey: 'p1',
      lastSongPath: '/music/3.mp3',
    })

    // 模拟 App 启动：初始 loadData 已发起 songs + hidden 并登记为共享 Promise
    const initialLoad = Promise.all([
      useLibraryStore.getState().fetchSongs(),
      useLibraryStore.getState().fetchHiddenPaths(),
    ])
    trackInitialLibraryLoad(initialLoad)

    await usePlayerStore.getState().restoreLastSong()

    expect(mockApi.getHiddenPaths).toHaveBeenCalledTimes(1)
    expect(useLibraryStore.getState().hiddenPathsLoaded).toBe(true)
    expect(usePlayQueueStore.getState().queue.map((s) => s.id)).toEqual(['1', '2', '3'])
    expect(usePlayerStore.getState().currentSong?.id).toBe('3')
    usePlayerStore.getState().destroy()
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

describe('playerStore - 队列变更撤销旧 gapless 准备（#211）', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      gaplessEnabled: true,
    })
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: null,
    })
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    vi.clearAllMocks()
  })

  const song = (id: string, path: string): Song => createMockSong({ id, title: `Song ${id}`, path })

  async function playQueue(songs: Song[], index: number) {
    await usePlayerStore.getState().playSong(songs[index], songs, 'local')
  }

  it('正常播放一首不触发后端取消（prepareNextSong 不出现 null 路径）', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3')]
    await playQueue(songs, 0)
    const calls = mockApi.prepareNextSong.mock.calls
    expect(calls.some(([p]) => p === null)).toBe(false)
    expect(calls.some(([p]) => p === '/b.mp3')).toBe(true)
  })

  it('播放中删除即将播放的下一首：后端收到 prepare(null, 递增 seq)，旧在途请求不会覆盖', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3'), song('3', '/c.mp3')]
    await playQueue(songs, 0)
    const before = mockApi.prepareNextSong.mock.calls.length

    usePlayQueueStore.getState().removeFromQueue(1)

    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong.mock.calls.length).toBeGreaterThan(before)
    })
    const newCalls = mockApi.prepareNextSong.mock.calls.slice(before)
    expect(newCalls.some(([p]) => p === null)).toBe(true)
    const seqs = newCalls.map(([, seq]) => seq as number)
    for (let i = 1; i < seqs.length; i++) expect(seqs[i]).toBeGreaterThan(seqs[i - 1])
  })

  it('clearUpcoming / clearQueue 撤销后端旧准备；无下一首时只发 null 取消', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3'), song('3', '/c.mp3')]
    await playQueue(songs, 1)

    let before = mockApi.prepareNextSong.mock.calls.length
    usePlayQueueStore.getState().clearUpcoming()
    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong.mock.calls.length).toBeGreaterThan(before)
    })
    let newCalls = mockApi.prepareNextSong.mock.calls.slice(before)
    expect(newCalls.some(([p]) => p === null)).toBe(true)

    before = mockApi.prepareNextSong.mock.calls.length
    usePlayQueueStore.getState().clearQueue()
    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong.mock.calls.length).toBeGreaterThan(before)
    })
    newCalls = mockApi.prepareNextSong.mock.calls.slice(before)
    // 队列已空、无下一首：只发 null 取消，不再为新 next 发 prepare
    expect(newCalls.some(([p]) => p === null)).toBe(true)
    expect(newCalls.every(([p]) => p === null)).toBe(true)
  })

  it('moveInQueue 改变下一首：取消旧准备并按新下一首重新 prepare', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3'), song('3', '/c.mp3')]
    await playQueue(songs, 0)
    const before = mockApi.prepareNextSong.mock.calls.length

    // 末尾 c 移到 index 1：新顺序 a, c, b，下一首变为 c
    usePlayQueueStore.getState().moveInQueue(2, 1)

    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong.mock.calls.length).toBeGreaterThan(before)
    })
    const newCalls = mockApi.prepareNextSong.mock.calls.slice(before)
    expect(newCalls.some(([p]) => p === null)).toBe(true)
    expect(newCalls.some(([p]) => p === '/c.mp3')).toBe(true)
  })

  it('applyPlayMode 切 shuffle/list：撤销旧准备并按新队列重新准备', async () => {
    const songs = [
      song('1', '/a.mp3'),
      song('2', '/b.mp3'),
      song('3', '/c.mp3'),
      song('4', '/d.mp3'),
    ]
    await playQueue(songs, 0)
    const beforeShuffle = mockApi.prepareNextSong.mock.calls.length

    usePlayQueueStore.getState().applyPlayMode('shuffle')
    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong.mock.calls.length).toBeGreaterThan(beforeShuffle)
    })
    expect(mockApi.prepareNextSong.mock.calls.slice(beforeShuffle).some(([p]) => p === null)).toBe(
      true
    )

    const beforeList = mockApi.prepareNextSong.mock.calls.length
    usePlayQueueStore.getState().applyPlayMode('list')
    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong.mock.calls.length).toBeGreaterThan(beforeList)
    })
    expect(mockApi.prepareNextSong.mock.calls.slice(beforeList).some(([p]) => p === null)).toBe(
      true
    )
  })

  it('keepCurrentOnly 后无下一首：后端旧准备被撤销', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3'), song('3', '/c.mp3')]
    await playQueue(songs, 1)
    const before = mockApi.prepareNextSong.mock.calls.length

    usePlayQueueStore.getState().keepCurrentOnly()
    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong.mock.calls.length).toBeGreaterThan(before)
    })
    const newCalls = mockApi.prepareNextSong.mock.calls.slice(before)
    expect(newCalls.some(([p]) => p === null)).toBe(true)
  })

  it('addToQueueNext 插入新下一首：取消旧准备并按插入歌曲重新 prepare', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3')]
    await playQueue(songs, 0)
    const before = mockApi.prepareNextSong.mock.calls.length

    usePlayQueueStore.getState().addToQueueNext(song('3', '/c.mp3'))

    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong.mock.calls.length).toBeGreaterThan(before)
    })
    const newCalls = mockApi.prepareNextSong.mock.calls.slice(before)
    expect(newCalls.some(([p]) => p === null)).toBe(true)
    expect(newCalls.some(([p]) => p === '/c.mp3')).toBe(true)
    const seqs = newCalls.map(([, seq]) => seq as number)
    for (let i = 1; i < seqs.length; i++) expect(seqs[i]).toBeGreaterThan(seqs[i - 1])
  })

  it('moveInQueue 移动当前曲：按移动后的索引重新准备下一首', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3'), song('3', '/c.mp3')]
    await playQueue(songs, 0)
    const before = mockApi.prepareNextSong.mock.calls.length

    // 当前曲 a 从 0 移到末尾：队列 b, c, a，当前索引 2，下一首回绕到 b
    usePlayQueueStore.getState().moveInQueue(0, 2)
    expect(usePlayQueueStore.getState().currentIndex).toBe(2)

    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong.mock.calls.length).toBeGreaterThan(before)
    })
    const newCalls = mockApi.prepareNextSong.mock.calls.slice(before)
    expect(newCalls.some(([p]) => p === null)).toBe(true)
    expect(newCalls.some(([p]) => p === '/b.mp3')).toBe(true)
  })

  it('cyclePlayMode 切 list→loop：取消旧准备并准备当前曲循环', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3')]
    await playQueue(songs, 0)
    const before = mockApi.prepareNextSong.mock.calls.length

    usePlayQueueStore.getState().cyclePlayMode()

    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong.mock.calls.length).toBeGreaterThan(before)
    })
    const newCalls = mockApi.prepareNextSong.mock.calls.slice(before)
    expect(newCalls.some(([p]) => p === null)).toBe(true)
    expect(newCalls.some(([p]) => p === '/a.mp3')).toBe(true)
  })
})

describe('playerStore - 删除当前曲 stop/backendLoaded 竞态（#206）', () => {
  const s = (id: string, path: string): Song => createMockSong({ id, title: `Song ${id}`, path })

  beforeEach(() => {
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
    })
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: null,
    })
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'list' } })
    vi.clearAllMocks()
  })

  afterEach(() => {
    // 还原 stopSong 为已 resolve，避免挂起 Promise 残留影响后续用例
    mockApi.stopSong.mockReset()
    mockApi.stopSong.mockResolvedValue(undefined)
  })

  const flush = () => new Promise((r) => setTimeout(r, 0))

  async function loadAndPause(songs: Song[], index: number) {
    await usePlayerStore.getState().playSong(songs[index], songs, 'local')
    await usePlayerStore.getState().pause()
    expect(usePlayerStore.getState().isPlaying).toBe(false)
  }

  it('暂停态删除当前曲：窗口内播放走 playSong 加载新歌，旧 stop 完成不覆盖状态', async () => {
    const songs = [s('1', '/a.mp3'), s('2', '/b.mp3')]
    await loadAndPause(songs, 0)

    let resolveStop!: () => void
    const stopPromise = new Promise<void>((r) => {
      resolveStop = r
    })
    mockApi.stopSong.mockReturnValueOnce(stopPromise)

    usePlayQueueStore.getState().removeFromQueue(0)
    // 删除当前曲同步联动 playerStore（不再经过动态 import 微任务窗口）
    expect(usePlayerStore.getState().currentSong?.path).toBe('/b.mp3')
    await flush() // 等异步 stopSong 发出

    mockApi.playSong.mockClear()
    mockApi.resumeSong.mockClear()
    await usePlayerStore.getState().togglePlay()

    // 必须走 playSong 加载新位置的歌，不得 resumeSong 恢复已删除旧曲
    expect(mockApi.playSong).toHaveBeenCalledWith('/b.mp3', expect.any(Number))
    expect(mockApi.resumeSong).not.toHaveBeenCalled()

    // 旧 stopSong 随后 resolve，不得把新播放状态/backendLoaded 回写清零
    resolveStop()
    await stopPromise
    await flush()
    const st = usePlayerStore.getState()
    expect(st.currentSong?.path).toBe('/b.mp3')
    expect(st.isPlaying).toBe(true)
  })

  it('clearQueue 暂停态：currentSong=null，不恢复旧曲，旧 stop 不回写', async () => {
    const songs = [s('1', '/a.mp3')]
    await loadAndPause(songs, 0)

    let resolveStop!: () => void
    const stopPromise = new Promise<void>((r) => {
      resolveStop = r
    })
    mockApi.stopSong.mockReturnValueOnce(stopPromise)

    mockApi.resumeSong.mockClear()
    usePlayQueueStore.getState().clearQueue()
    expect(usePlayerStore.getState().currentSong).toBeNull()
    await flush()

    expect(usePlayerStore.getState().currentSong).toBeNull()
    // 清空后不允许走 resumeSong 恢复已删除旧曲
    expect(mockApi.resumeSong).not.toHaveBeenCalled()

    resolveStop()
    await stopPromise
    await flush()
    expect(usePlayerStore.getState().currentSong).toBeNull()
  })

  it('releaseCurrent 的旧 stop 晚到不覆盖随后开始的新播放（与 stop 共用 opId 收尾守卫）', async () => {
    const songs = [s('1', '/a.mp3'), s('2', '/b.mp3')]
    await usePlayerStore.getState().playSong(songs[0], songs, 'local')

    let resolveStop!: () => void
    const stopPromise = new Promise<void>((r) => {
      resolveStop = r
    })
    mockApi.stopSong.mockReturnValueOnce(stopPromise)

    usePlayerStore.getState().releaseCurrent(null)
    await vi.waitFor(() => expect(mockApi.stopSong).toHaveBeenCalledTimes(1))
    expect(usePlayerStore.getState().currentSong).toBeNull()

    mockApi.playSong.mockClear()
    await usePlayerStore.getState().playSong(songs[1], songs, 'local')
    expect(usePlayerStore.getState().currentSong?.path).toBe('/b.mp3')
    expect(usePlayerStore.getState().isPlaying).toBe(true)

    resolveStop()
    await stopPromise
    await flush()
    const st = usePlayerStore.getState()
    expect(st.currentSong?.path).toBe('/b.mp3')
    expect(st.isPlaying).toBe(true)
  })

  it('播放中删除当前曲：切到新位置的歌并继续播放', async () => {
    const songs = [s('1', '/a.mp3'), s('2', '/b.mp3')]
    await usePlayerStore.getState().playSong(songs[0], songs, 'local')
    expect(usePlayerStore.getState().isPlaying).toBe(true)

    mockApi.playSong.mockClear()
    usePlayQueueStore.getState().removeFromQueue(0)
    await vi.waitFor(() => {
      expect(mockApi.playSong).toHaveBeenCalledWith('/b.mp3', expect.any(Number))
      expect(usePlayerStore.getState().currentSong?.path).toBe('/b.mp3')
    })

    const st = usePlayerStore.getState()
    expect(st.currentSong?.path).toBe('/b.mp3')
    expect(st.isPlaying).toBe(true)
  })

  it('stop 被新 play 取代后，旧 stop 完成不产生状态回写', async () => {
    const songs = [s('1', '/a.mp3'), s('2', '/b.mp3')]
    await usePlayerStore.getState().playSong(songs[0], songs, 'local')

    let resolveStop!: () => void
    const stopPromise = new Promise<void>((r) => {
      resolveStop = r
    })
    mockApi.stopSong.mockReturnValueOnce(stopPromise)

    const stopP = usePlayerStore.getState().stop()
    await vi.waitFor(() => expect(mockApi.stopSong).toHaveBeenCalledTimes(1))

    mockApi.playSong.mockClear()
    await usePlayerStore.getState().playSong(songs[1], songs, 'local')

    resolveStop()
    await stopP
    await flush()

    const st = usePlayerStore.getState()
    expect(st.currentSong?.path).toBe('/b.mp3')
    expect(st.isPlaying).toBe(true)
  })

  it('暂停态删除当前曲后窗口内调用 resume：走 playSong 加载新歌，不走 resumeSong', async () => {
    const songs = [s('1', '/a.mp3'), s('2', '/b.mp3')]
    await loadAndPause(songs, 0)

    let resolveStop!: () => void
    const stopPromise = new Promise<void>((r) => {
      resolveStop = r
    })
    mockApi.stopSong.mockReturnValueOnce(stopPromise)

    usePlayQueueStore.getState().removeFromQueue(0)
    expect(usePlayerStore.getState().currentSong?.path).toBe('/b.mp3')
    await flush()

    mockApi.playSong.mockClear()
    mockApi.resumeSong.mockClear()
    await usePlayerStore.getState().resume()

    expect(mockApi.playSong).toHaveBeenCalledWith('/b.mp3', expect.any(Number))
    expect(mockApi.resumeSong).not.toHaveBeenCalled()

    resolveStop()
    await stopPromise
    await flush()
    const st = usePlayerStore.getState()
    expect(st.currentSong?.path).toBe('/b.mp3')
    expect(st.isPlaying).toBe(true)
  })

  it('暂停态删除末尾当前曲后立即点播放（不等待旧 stop 发出）：仍加载上一首且旧 stop 不回写', async () => {
    const songs = [s('1', '/a.mp3'), s('2', '/b.mp3')]
    await loadAndPause(songs, 1)

    let resolveStop!: () => void
    const stopPromise = new Promise<void>((r) => {
      resolveStop = r
    })
    mockApi.stopSong.mockReturnValueOnce(stopPromise)

    usePlayQueueStore.getState().removeFromQueue(1)
    expect(usePlayQueueStore.getState().currentIndex).toBe(0)
    expect(usePlayerStore.getState().currentSong?.path).toBe('/a.mp3')

    mockApi.playSong.mockClear()
    mockApi.resumeSong.mockClear()
    // 不先 flush：模拟用户在旧 stop 请求尚未发出/完成时就点播放
    await usePlayerStore.getState().togglePlay()

    expect(mockApi.playSong).toHaveBeenCalledWith('/a.mp3', expect.any(Number))
    expect(mockApi.resumeSong).not.toHaveBeenCalled()

    await vi.waitFor(() => expect(mockApi.stopSong).toHaveBeenCalledTimes(1))
    resolveStop()
    await stopPromise
    await flush()
    const st = usePlayerStore.getState()
    expect(st.currentSong?.path).toBe('/a.mp3')
    expect(st.isPlaying).toBe(true)
  })
})

describe('playerStore - 制作人模式随机热播选曲', () => {
  const song = (id: string, path: string): Song => createMockSong({ id, title: `Song ${id}`, path })
  const pick = (path: string | null) => ({
    path,
    reason: path ? 'tempo_match' : 'no_candidates',
    tier: path ? 'tight' : 'none',
    bpmA: 128,
    bpmB: 128,
    mismatch: 0,
    keyCompatibility: null,
    candidateCount: 2,
    analyzedCount: 2,
  })

  beforeEach(() => {
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      gaplessEnabled: true,
      automixMode: 'off',
      producerMode: false,
    })
    usePlayQueueStore.setState({
      queue: [],
      originalQueue: [],
      currentIndex: -1,
      queueSource: 'local',
      queueSourceKey: null,
      lastSongPath: null,
    })
    usePlayerSettingsStore.setState({ settings: { volume: 0.8, playMode: 'hot' } })
    usePlayerStore.setState({ producerMode: true })
    mockApi.prepareNextSong.mockClear()
    mockApi.pickProducerNextTrack.mockReset()
  })

  it('随机热播 + 制作人模式：按后端选曲预解码，同一当前曲不重复选曲', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3'), song('3', '/c.mp3')]
    mockApi.pickProducerNextTrack.mockResolvedValue(pick('/c.mp3'))

    await usePlayerStore.getState().playSong(songs[0], songs, 'local')

    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong).toHaveBeenCalledWith('/c.mp3', expect.any(Number))
    })
    const pickCalls = mockApi.pickProducerNextTrack.mock.calls
    const call = pickCalls[pickCalls.length - 1]
    expect(call?.[0]).toBe('/a.mp3')
    expect(call?.[1]).toHaveLength(2)
    expect((call?.[1] as { path: string }[]).map((c) => c.path).sort()).toEqual([
      '/b.mp3',
      '/c.mp3',
    ])
    expect((call?.[1] as { playCount: number }[]).every((c) => c.playCount === 0)).toBe(true)

    const selectCalls = pickCalls.length
    await prepareGaplessNext()
    expect(mockApi.pickProducerNextTrack.mock.calls.length).toBe(selectCalls)
  })

  it('选曲回退（path=null）时按队列下一首预解码，不中断 Gapless', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3'), song('3', '/c.mp3')]
    mockApi.pickProducerNextTrack.mockResolvedValue(pick(null))

    await usePlayerStore.getState().playSong(songs[0], songs, 'local')

    const q = usePlayQueueStore.getState()
    const expectedNext = q.queue[(q.currentIndex + 1) % q.queue.length].path
    await vi.waitFor(() => {
      expect(mockApi.prepareNextSong).toHaveBeenCalledWith(expectedNext, expect.any(Number))
    })
  })

  it('播放中开启制作人模式会作废旧预解码并立即按制作人规则重新准备下一首', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3'), song('3', '/c.mp3')]
    usePlayerStore.setState({ producerMode: false })
    mockApi.pickProducerNextTrack.mockResolvedValue(pick('/c.mp3'))

    await usePlayerStore.getState().playSong(songs[0], songs, 'local')
    await vi.waitFor(() => expect(mockApi.prepareNextSong).toHaveBeenCalled())
    mockApi.prepareNextSong.mockClear()

    await usePlayerStore.getState().setProducerMode(true)

    expect(mockApi.setProducerMode).toHaveBeenCalledWith(true)
    expect(usePlayerStore.getState().producerMode).toBe(true)
    // 先向清掉后端已准备的普通下一首，再请求制作人选曲并预解码
    expect(mockApi.prepareNextSong).toHaveBeenNthCalledWith(1, null, expect.any(Number))
    await vi.waitFor(() => {
      expect(mockApi.pickProducerNextTrack).toHaveBeenCalled()
      expect(mockApi.prepareNextSong).toHaveBeenCalledWith('/c.mp3', expect.any(Number))
    })
  })

  it('关闭制作人模式失败时保持开启状态且不触发重新预解码', async () => {
    const songs = [song('1', '/a.mp3'), song('2', '/b.mp3'), song('3', '/c.mp3')]
    usePlayerStore.setState({ producerMode: true })
    mockApi.pickProducerNextTrack.mockResolvedValue(pick('/c.mp3'))
    mockApi.setProducerMode.mockRejectedValueOnce(new Error('写入失败'))

    await usePlayerStore.getState().playSong(songs[0], songs, 'local')
    await vi.waitFor(() =>
      expect(mockApi.prepareNextSong).toHaveBeenCalledWith('/c.mp3', expect.any(Number))
    )
    mockApi.prepareNextSong.mockClear()

    await expect(usePlayerStore.getState().setProducerMode(false)).rejects.toThrow('写入失败')
    expect(usePlayerStore.getState().producerMode).toBe(true)
    expect(mockApi.prepareNextSong).not.toHaveBeenCalled()
  })
})
