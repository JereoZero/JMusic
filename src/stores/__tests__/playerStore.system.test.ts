import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setSystemMediaArtwork, usePlayerStore } from '../playerStore'
import { usePlayQueueStore } from '../playQueueStore'
import { useLibraryStore } from '../libraryStore'
import type { Song } from '../../types'
import { IS_PRO_EDITION } from '../../config/edition'

const createSong = (overrides?: Partial<Song>): Song => ({
  id: 'id-a',
  title: 'Song A',
  artist: 'Artist',
  album: 'Album',
  duration: 120,
  path: '/music/a.mp3',
  created_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
})

type EventHandler = (event: { payload: unknown }) => unknown

const { mockApi, handlers, listenMock } = vi.hoisted(() => {
  const handlers = new Map<string, EventHandler>()
  const listenMock = vi.fn(async (name: string, cb: EventHandler) => {
    handlers.set(name, cb)
    return () => {
      handlers.delete(name)
    }
  })
  const mockApi = {
    playSong: vi.fn(),
    playExternalFile: vi.fn(),
    pauseSong: vi.fn(),
    resumeSong: vi.fn(),
    stopSong: vi.fn(),
    seekSong: vi.fn(),
    setVolume: vi.fn(),
    addPlayHistory: vi.fn(),
    getSongs: vi.fn(),
    getLikedSongs: vi.fn(),
    updateMediaControls: vi.fn(),
    clearMediaControls: vi.fn(),
    setNowPlayingTitle: vi.fn(),
    prepareNextSong: vi.fn(),
    getPlaybackSettings: vi.fn(),
    takePendingOpenFiles: vi.fn(),
  }
  return { mockApi, handlers, listenMock }
})

vi.mock('../../api/modules', () => ({ ...mockApi }))

vi.mock('@tauri-apps/api/event', () => ({ listen: listenMock }))

function resetApi() {
  for (const fn of Object.values(mockApi)) {
    fn.mockReset()
  }
  mockApi.playSong.mockResolvedValue(undefined)
  mockApi.playExternalFile.mockResolvedValue(undefined)
  mockApi.pauseSong.mockResolvedValue(undefined)
  mockApi.resumeSong.mockResolvedValue(undefined)
  mockApi.stopSong.mockResolvedValue(undefined)
  mockApi.seekSong.mockResolvedValue(undefined)
  mockApi.setVolume.mockResolvedValue(undefined)
  mockApi.addPlayHistory.mockResolvedValue(undefined)
  mockApi.getSongs.mockResolvedValue([])
  mockApi.getLikedSongs.mockResolvedValue({ songs: [] })
  mockApi.updateMediaControls.mockResolvedValue(undefined)
  mockApi.clearMediaControls.mockResolvedValue(undefined)
  mockApi.setNowPlayingTitle.mockResolvedValue(undefined)
  mockApi.prepareNextSong.mockResolvedValue(undefined)
  mockApi.getPlaybackSettings.mockResolvedValue({
    gapless: true,
    replay_gain_mode: 'off',
    output_device: null,
  })
  mockApi.takePendingOpenFiles.mockResolvedValue([])
}

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('playerStore - 系统集成 / Gapless / 外部文件', () => {
  beforeEach(() => {
    resetApi()
    handlers.clear()
    usePlayerStore.getState().cleanupEventListeners()
    usePlayerStore.setState({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      gaplessEnabled: true,
      automixMode: 'off',
    })
    usePlayQueueStore.setState({
      queue: [],
      currentIndex: -1,
      originalQueue: [],
      queueSource: 'local',
      lastSongPath: null,
    })
    useLibraryStore.setState({ songs: [], playCounts: new Map(), likedPaths: new Set() })
  })

  afterEach(() => {
    usePlayerStore.getState().cleanupEventListeners()
  })

  it('播放成功后向系统「正在播放」同步元信息', async () => {
    const song = createSong()
    await usePlayerStore.getState().playSong(song)
    expect(mockApi.updateMediaControls).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Song A',
        artist: 'Artist',
        album: 'Album',
        is_playing: true,
      })
    )
  })

  it('refreshPlaybackSettings 同步 Gapless 开关', async () => {
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: false,
      replay_gain_mode: 'track',
      output_device: null,
    })
    await usePlayerStore.getState().refreshPlaybackSettings()
    expect(usePlayerStore.getState().gaplessEnabled).toBe(false)
  })

  it('refreshPlaybackSettings 同步 AutoMix 档位（标准版缺省字段回退 off）', async () => {
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
      automix_mode: 'beat',
    })
    await usePlayerStore.getState().refreshPlaybackSettings()
    expect(usePlayerStore.getState().automixMode).toBe(IS_PRO_EDITION ? 'beat' : 'off')

    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
    })
    await usePlayerStore.getState().refreshPlaybackSettings()
    expect(usePlayerStore.getState().automixMode).toBe('off')
  })

  it('支持播放曲库外的外部文件，且不累计曲库播放次数', async () => {
    useLibraryStore.setState({ playCounts: new Map() })
    await usePlayerStore.getState().playExternalPaths(['/outside/hello world.mp3'])
    expect(mockApi.playExternalFile).toHaveBeenCalledWith(
      '/outside/hello world.mp3',
      expect.any(Number)
    )
    expect(mockApi.playSong).not.toHaveBeenCalled()
    const state = usePlayerStore.getState()
    expect(state.currentSong?.title).toBe('hello world')
    expect(state.isPlaying).toBe(true)
    expect(useLibraryStore.getState().playCounts.size).toBe(0)
  })

  it('媒体键 pause 触发暂停', async () => {
    usePlayerStore.setState({
      currentSong: createSong(),
      isPlaying: true,
      currentTime: 5,
      duration: 120,
    })
    usePlayerStore.getState().initEventListeners()
    await flush()
    handlers.get('media_control')?.({ payload: { action: 'pause' } })
    await flush()
    expect(mockApi.pauseSong).toHaveBeenCalled()
    expect(usePlayerStore.getState().isPlaying).toBe(false)
  })

  it('托盘下一首事件触发 playNext', async () => {
    const a = createSong()
    const b = createSong({ id: 'id-b', title: 'Song B', path: '/music/b.mp3' })
    usePlayQueueStore.setState({
      queue: [a, b],
      originalQueue: [a, b],
      currentIndex: 0,
      queueSource: 'local',
      lastSongPath: a.path,
    })
    usePlayerStore.setState({ currentSong: a, isPlaying: true, duration: 120 })
    usePlayerStore.getState().initEventListeners()
    await flush()
    handlers.get('tray_action')?.({ payload: { action: 'next' } })
    await flush()
    expect(mockApi.playSong).toHaveBeenCalledWith(b.path, expect.any(Number))
    expect(usePlayerStore.getState().currentSong?.path).toBe(b.path)
  })

  it('gapless_schedule_failed 重置预解码 key，临近结尾可由进度事件重新 prepare', async () => {
    const a = createSong()
    const b = createSong({ id: 'id-b', title: 'Song B', path: '/music/b.mp3' })
    usePlayQueueStore.setState({
      queue: [a, b],
      originalQueue: [a, b],
      currentIndex: 0,
      queueSource: 'local',
      lastSongPath: a.path,
    })
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
    })
    await usePlayerStore.getState().playSong(a)
    usePlayerStore.getState().initEventListeners()
    await flush()
    expect(mockApi.prepareNextSong).toHaveBeenCalledWith(b.path, expect.any(Number))

    // 同一 key 下重复进度事件不会重新请求
    mockApi.prepareNextSong.mockClear()
    handlers.get('playback_progress')?.({ payload: { position: 119.5, duration: 120 } })
    await flush()
    expect(mockApi.prepareNextSong).not.toHaveBeenCalled()

    // 后端调度失败后 key 被重置，下一次临近结尾的进度事件会重新请求预解码
    handlers.get('gapless_schedule_failed')?.({ payload: { path: b.path } })
    await flush()
    handlers.get('playback_progress')?.({ payload: { position: 119.6, duration: 120 } })
    await flush()
    expect(mockApi.prepareNextSong).toHaveBeenCalledWith(b.path, expect.any(Number))
  })

  it('gapless_advanced 无缝切换当前曲目，播放次数由后端 play_counted 事件更新', async () => {
    const a = createSong()
    const b = createSong({ id: 'id-b', title: 'Song B', path: '/music/b.mp3', duration: 200 })
    usePlayQueueStore.setState({
      queue: [a, b],
      originalQueue: [a, b],
      currentIndex: 0,
      queueSource: 'local',
      lastSongPath: a.path,
    })
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
    })
    await usePlayerStore.getState().playSong(a)
    usePlayerStore.getState().initEventListeners()
    await flush()

    handlers.get('gapless_advanced')?.({ payload: { path: b.path, duration: 199.5 } })
    await flush()

    const state = usePlayerStore.getState()
    expect(state.currentSong?.path).toBe(b.path)
    expect(state.isPlaying).toBe(true)
    expect(state.currentTime).toBe(0)
    expect(state.duration).toBe(199.5)
    expect(usePlayQueueStore.getState().currentIndex).toBe(1)
    // 前端不直接写历史/本地加计数，等待后端结算事件
    expect(mockApi.addPlayHistory).not.toHaveBeenCalled()
    expect(useLibraryStore.getState().playCounts.get(b.path)).toBeUndefined()

    handlers.get('play_counted')?.({ payload: { sessionId: 2, path: b.path } })
    expect(useLibraryStore.getState().playCounts.get(b.path)).toBe(1)
  })

  it('Pro 版 AutoMix 开启且 Gapless 关闭时仍预解码下一首，失败事件后可重新预解码', async () => {
    const a = createSong()
    const b = createSong({ id: 'id-b', title: 'Song B', path: '/music/b.mp3', duration: 200 })
    usePlayQueueStore.setState({
      queue: [a, b],
      originalQueue: [a, b],
      currentIndex: 0,
      queueSource: 'local',
      lastSongPath: a.path,
    })
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: false,
      replay_gain_mode: 'off',
      output_device: null,
      automix_mode: 'beat',
    })
    await usePlayerStore.getState().refreshPlaybackSettings()
    await usePlayerStore.getState().playSong(a)
    usePlayerStore.getState().initEventListeners()
    await flush()

    if (!IS_PRO_EDITION) {
      expect(usePlayerStore.getState().gaplessEnabled).toBe(false)
      expect(usePlayerStore.getState().automixMode).toBe('off')
      expect(mockApi.prepareNextSong).not.toHaveBeenCalled()
      return
    }

    expect(usePlayerStore.getState().automixMode).toBe('beat')
    expect(mockApi.prepareNextSong).toHaveBeenCalledWith(b.path, expect.any(Number))

    // 预解码失败通知后，下一次进度事件应再次触发预解码（AutoMix 接管过渡）
    mockApi.prepareNextSong.mockClear()
    handlers.get('gapless_schedule_failed')?.({ payload: { path: b.path } })
    await flush()
    handlers.get('playback_progress')?.({ payload: { position: 181.0, duration: 200 } })
    await flush()
    expect(mockApi.prepareNextSong).toHaveBeenCalledWith(b.path, expect.any(Number))
  })

  it('automix_advanced 在重叠过渡时切换当前曲目并立即预解码再下一首', async () => {
    const a = createSong()
    const b = createSong({ id: 'id-b', title: 'Song B', path: '/music/b.mp3', duration: 200 })
    usePlayQueueStore.setState({
      queue: [a, b],
      originalQueue: [a, b],
      currentIndex: 0,
      queueSource: 'local',
      lastSongPath: a.path,
    })
    mockApi.getPlaybackSettings.mockResolvedValue({
      gapless: true,
      replay_gain_mode: 'off',
      output_device: null,
      automix_mode: 'smooth',
    })
    await usePlayerStore.getState().playSong(a)
    usePlayerStore.getState().initEventListeners()
    await flush()
    if (!IS_PRO_EDITION) {
      // 标准版不注册 AutoMix 事件监听
      expect(handlers.has('automix_advanced')).toBe(false)
      return
    }
    mockApi.prepareNextSong.mockClear()

    handlers.get('automix_advanced')?.({
      payload: { path: b.path, duration: 199.5, position: 0.42, mode: 'beat' },
    })
    await flush()

    const state = usePlayerStore.getState()
    expect(state.currentSong?.path).toBe(b.path)
    expect(state.isPlaying).toBe(true)
    expect(state.currentTime).toBe(0.42)
    expect(state.duration).toBe(199.5)
    expect(usePlayQueueStore.getState().currentIndex).toBe(1)
  })

  it('系统正在播放同步当前专辑封面，切歌不会沿用上一首封面', async () => {
    const a = createSong()
    const b = createSong({ id: 'id-b', title: 'Song B', path: '/music/b.mp3' })
    await usePlayerStore.getState().playSong(a)
    mockApi.updateMediaControls.mockClear()

    setSystemMediaArtwork(a.path, 'QUJD')
    expect(mockApi.updateMediaControls).toHaveBeenLastCalledWith(
      expect.objectContaining({ artwork_base64: 'QUJD' })
    )

    // 切到尚无封面的新歌：显式发送空串清除旧封面，不能沿用上一首
    await usePlayerStore.getState().playSong(b)
    expect(mockApi.updateMediaControls.mock.lastCall?.[0].artwork_base64).toBe('')

    setSystemMediaArtwork(b.path, 'REVG')
    expect(mockApi.updateMediaControls).toHaveBeenLastCalledWith(
      expect.objectContaining({ artwork_base64: 'REVG' })
    )

    // 迟到的旧歌封面不得覆盖当前歌
    setSystemMediaArtwork(a.path, 'QUJD')
    expect(mockApi.updateMediaControls.mock.lastCall?.[0].artwork_base64).toBe('REVG')
  })

  it('同一首歌同一封面只在首次发送 artwork，后续状态更新省略封面字段', async () => {
    const a = createSong()
    await usePlayerStore.getState().playSong(a)
    setSystemMediaArtwork(a.path, 'QUJD')
    expect(mockApi.updateMediaControls).toHaveBeenLastCalledWith(
      expect.objectContaining({ artwork_base64: 'QUJD' })
    )

    mockApi.updateMediaControls.mockClear()
    await usePlayerStore.getState().pause()
    expect(mockApi.updateMediaControls).toHaveBeenLastCalledWith(
      expect.objectContaining({ is_playing: false })
    )
    expect(mockApi.updateMediaControls.mock.lastCall?.[0].artwork_base64).toBeUndefined()

    await usePlayerStore.getState().resume()
    expect(mockApi.updateMediaControls).toHaveBeenLastCalledWith(
      expect.objectContaining({ is_playing: true })
    )
    expect(mockApi.updateMediaControls.mock.lastCall?.[0].artwork_base64).toBeUndefined()
  })

  it('携带封面的系统媒体同步失败后，下一次同步会重新发送封面', async () => {
    const c = createSong({ id: 'id-c', path: '/music/c.mp3' })
    await usePlayerStore.getState().playSong(c)
    mockApi.updateMediaControls.mockRejectedValueOnce(new Error('update failed'))

    setSystemMediaArtwork(c.path, 'QUJD')
    await flush()
    mockApi.updateMediaControls.mockResolvedValue(undefined)

    await usePlayerStore.getState().pause()
    expect(mockApi.updateMediaControls.mock.lastCall?.[0].artwork_base64).toBe('QUJD')
  })

  it('track_finished 携带当前曲目 path 时正常自动推进下一首', async () => {
    const a = createSong()
    const b = createSong({ id: 'id-b', title: 'Song B', path: '/music/b.mp3' })
    usePlayQueueStore.setState({
      queue: [a, b],
      originalQueue: [a, b],
      currentIndex: 0,
      queueSource: 'local',
      lastSongPath: a.path,
    })
    await usePlayerStore.getState().playSong(a, [a, b], 'local')
    usePlayerStore.getState().initEventListeners()
    await flush()
    mockApi.playSong.mockClear()

    handlers.get('track_finished')?.({ payload: { duration: 120, path: a.path } })
    await flush()

    expect(mockApi.playSong).toHaveBeenCalledWith(b.path, expect.any(Number))
    expect(usePlayerStore.getState().currentSong?.path).toBe(b.path)
    expect(usePlayQueueStore.getState().currentIndex).toBe(1)
  })

  it('旧曲延迟到达的 track_finished（path 不匹配当前曲目）不会清状态或推进队列', async () => {
    const a = createSong()
    const b = createSong({ id: 'id-b', title: 'Song B', path: '/music/b.mp3' })
    usePlayQueueStore.setState({
      queue: [a, b],
      originalQueue: [a, b],
      currentIndex: 0,
      queueSource: 'local',
      lastSongPath: a.path,
    })
    await usePlayerStore.getState().playSong(a, [a, b], 'local')
    usePlayerStore.getState().initEventListeners()
    await flush()
    mockApi.playSong.mockClear()

    handlers.get('track_finished')?.({ payload: { duration: 120, path: '/music/old.mp3' } })
    await flush()

    expect(mockApi.playSong).not.toHaveBeenCalled()
    expect(usePlayerStore.getState().currentSong?.path).toBe(a.path)
    expect(usePlayerStore.getState().isPlaying).toBe(true)
    expect(usePlayQueueStore.getState().currentIndex).toBe(0)
  })

  it('用户切歌加载中收到旧曲 track_finished 时跳过自动下一首，避免多跳一首', async () => {
    const a = createSong()
    const b = createSong({ id: 'id-b', title: 'Song B', path: '/music/b.mp3' })
    usePlayQueueStore.setState({
      queue: [a, b],
      originalQueue: [a, b],
      currentIndex: 0,
      queueSource: 'local',
      lastSongPath: a.path,
    })
    await usePlayerStore.getState().playSong(a, [a, b], 'local')
    usePlayerStore.getState().initEventListeners()
    await flush()
    mockApi.playSong.mockClear()

    let resolveB!: () => void
    mockApi.playSong.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveB = resolve
        })
    )
    const pendingB = usePlayerStore.getState().playSong(b, [a, b], 'local')
    // 此时 b 仍在加载（currentSong 仍是 a），旧曲 a 的完成事件到达
    handlers.get('track_finished')?.({ payload: { duration: 120, path: a.path } })
    await flush()

    // 不应额外触发一次 playNext（否则 playSong 会先为 b 再为下一首各调用一次）
    expect(mockApi.playSong).toHaveBeenCalledTimes(1)
    expect(usePlayerStore.getState().isPlaying).toBe(false)

    resolveB()
    await pendingB
    expect(usePlayerStore.getState().currentSong?.path).toBe(b.path)
    expect(usePlayerStore.getState().isPlaying).toBe(true)
    expect(mockApi.playSong).toHaveBeenCalledTimes(1)
  })

  it('当前歌曲未加载到后端时 seek 不改写进度也不调用后端', async () => {
    usePlayerStore.getState().destroy()
    const a = createSong()
    usePlayerStore.setState({ currentSong: a, isPlaying: false, currentTime: 118, duration: 120 })

    await usePlayerStore.getState().seek(30)

    expect(mockApi.seekSong).not.toHaveBeenCalled()
    expect(usePlayerStore.getState().currentTime).toBe(118)
  })

  it('open_audio_file 事件播放外部文件', async () => {
    usePlayerStore.getState().initEventListeners()
    await flush()
    handlers.get('open_audio_file')?.({ payload: { paths: ['/outside/test.flac'] } })
    await flush()
    expect(mockApi.playExternalFile).toHaveBeenCalledWith('/outside/test.flac', expect.any(Number))
  })
})
