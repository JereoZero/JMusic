import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as agentApi from '../../api/modules/agent'
import {
  acquireAgentControlListener,
  executeAgentCommand,
  notifyAgentControlUiReady,
  type AgentControlResponse,
} from '../agentController'
import { registerAgentUiHandlers } from '../agentUiBridge'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { usePlayerStore } from '../../stores/playerStore'
import { useUiStore } from '../../stores/uiStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../../stores/playQueueStore'
import { writeImmersiveLyricsStyle, type ImmersiveLyricsStyleNumber } from '../../utils/lyricsStyle'
import { IS_PRO_EDITION } from '../../config/edition'
import type { Song, PlaylistSummary } from '../../types'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getPlaylists: vi.fn().mockResolvedValue([]),
    getPlaylistSongs: vi.fn(),
    addSongsToPlaylist: vi.fn().mockResolvedValue(1),
    toggleLike: vi.fn().mockResolvedValue(undefined),
    hideSong: vi.fn().mockResolvedValue(undefined),
    unhideSong: vi.fn().mockResolvedValue(undefined),
    hideSongsBatch: vi.fn().mockResolvedValue(0),
    unhideSongsBatch: vi.fn().mockResolvedValue(0),
    setVolume: vi.fn().mockResolvedValue(undefined),
    playSong: vi.fn().mockResolvedValue(undefined),
    pauseSong: vi.fn().mockResolvedValue(undefined),
    resumeSong: vi.fn().mockResolvedValue(undefined),
    seekSong: vi.fn().mockResolvedValue(undefined),
    agentControlReady: vi.fn().mockResolvedValue(undefined),
    agentControlRespond: vi.fn().mockResolvedValue(undefined),
  },
}))

vi.mock('../../api/modules', () => ({ ...mockApi, default: mockApi }))
vi.mock('../../api/modules/agent', () => ({
  agentControlReady: mockApi.agentControlReady,
  agentControlRespond: mockApi.agentControlRespond,
}))
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(vi.fn()),
}))

const baselinePlayer = usePlayerStore.getState()

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'song-1',
    title: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    duration: 269,
    path: '/music/secret/晴天.mp3',
    created_at: '2024-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makePlaylist(overrides: Partial<PlaylistSummary> = {}): PlaylistSummary {
  return {
    id: 'pl-1',
    name: '测试歌单',
    song_count: 2,
    cover_path: null,
    ...overrides,
  }
}

function okData(response: AgentControlResponse): Record<string, unknown> {
  expect(response.ok).toBe(true)
  if (!response.ok) throw new Error('expected ok response')
  return response.data as Record<string, unknown>
}

function errorCode(response: AgentControlResponse): string {
  expect(response.ok).toBe(false)
  if (response.ok) throw new Error('expected error response')
  return response.error.code
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  usePlayerStore.setState({
    currentSong: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 0.5,
  })
  usePlayerSettingsStore.setState({ settings: { volume: 0.5, playMode: 'list' } })
  usePlayQueueStore.setState({
    queue: [],
    originalQueue: [],
    currentIndex: -1,
    queueSource: 'local',
    queueSourceKey: null,
  })
  useLibraryStore.setState({ songs: [], likedPaths: new Set(), hiddenPaths: new Set() })
  usePlaylistStore.setState({ playlists: [], isLoading: false, songsVersion: 0 })
  useUiStore.setState({
    sidebarCollapsed: false,
    queuePanelOpen: false,
    volumeMuted: false,
    preMuteVolume: 0.5,
  })
})

afterEach(() => {
  // 还原被测试用例临时替换的播放器动作，避免污染其它测试
  usePlayerStore.setState({
    playSong: baselinePlayer.playSong,
    pause: baselinePlayer.pause,
    resume: baselinePlayer.resume,
    seek: baselinePlayer.seek,
    togglePlay: baselinePlayer.togglePlay,
    playNext: baselinePlayer.playNext,
    playPrev: baselinePlayer.playPrev,
  })
})

describe('agentController - 冷启动就绪信号', () => {
  it('监听注册并收到界面 / 曲库就绪通知后调用 agentControlReady', async () => {
    mockApi.agentControlReady.mockClear()
    const release = acquireAgentControlListener()
    await notifyAgentControlUiReady()
    await vi.waitFor(() => expect(mockApi.agentControlReady).toHaveBeenCalledTimes(1))
    release()
  })
})

describe('agentController - 白名单与状态查询', () => {
  it('status 返回播放状态且不泄露歌曲本地路径', async () => {
    const song = makeSong()
    usePlayerStore.setState({
      currentSong: song,
      isPlaying: true,
      currentTime: 12.345,
      duration: 269,
      volume: 0.65,
    })
    usePlayerSettingsStore.setState({ settings: { volume: 0.65, playMode: 'shuffle' } })
    usePlayQueueStore.setState({ queue: [song], currentIndex: 0, originalQueue: [song] })
    writeImmersiveLyricsStyle('windows')
    const unregister = registerAgentUiHandlers({
      openLyrics: vi.fn(),
      closeLyrics: vi.fn(),
      setLyricsStyle: vi.fn(),
      openMiniLyrics: vi.fn(),
      closeMiniLyrics: vi.fn(),
      openMiniQueue: vi.fn(),
      closeMiniQueue: vi.fn(),
      enterMini: vi.fn(),
      exitMini: vi.fn(),
      openView: vi.fn(),
      openArtist: vi.fn(),
      openAlbum: vi.fn(),
      openPlaylist: vi.fn(),
      setSidebarCollapsed: vi.fn(),
      setQueuePanelOpen: vi.fn(),
      locateCurrent: vi.fn(),
      getUiState: () => ({
        lyricsOpen: true,
        mini: false,
        miniLyricsOpen: false,
        miniQueueOpen: false,
        currentView: 'liked',
        sidebarCollapsed: false,
        queuePanelOpen: false,
      }),
    })

    const data = okData(await executeAgentCommand({ command: 'status' }))
    const playback = data.playback as Record<string, unknown>
    const current = playback.current_song as Record<string, unknown>
    expect(playback.state).toBe('playing')
    expect(playback.progress_seconds).toBe(12.35)
    expect(playback.volume_percent).toBe(65)
    expect(playback.is_muted).toBe(false)
    expect(playback.play_mode).toBe('shuffle')
    expect(playback.play_mode_label).toBe('随机播放')
    expect(current.song_id).toBe('song-1')
    expect(current.title).toBe('晴天')
    expect(current.path).toBeUndefined()
    expect(JSON.stringify(data)).not.toContain('/music/secret')
    expect(data.ui).toEqual({
      lyrics_open: true,
      mini_lyrics_open: false,
      mini_queue_open: false,
      lyrics_style: IS_PRO_EDITION ? 3 : 1,
      mini: false,
      current_view: 'liked',
      sidebar_collapsed: false,
      queue_open: false,
    })
    unregister()
  })

  it('未知命令、文件路径命令和畸形参数在代码层拒绝', async () => {
    for (const command of [
      'delete_playlist',
      'delete_song',
      'set_setting',
      'invoke',
      'exec',
      'read_file',
      'play_path',
      'shutdown',
    ]) {
      expect(errorCode(await executeAgentCommand({ command }))).toBe('UNSUPPORTED')
    }
    expect(errorCode(await executeAgentCommand(null))).toBe('UNSUPPORTED')
    expect(errorCode(await executeAgentCommand({ command: 'play_song', song_id: 123 }))).toBe(
      'INVALID_ARGUMENT'
    )
    expect(errorCode(await executeAgentCommand({ command: 'volume_set', percent: 101 }))).toBe(
      'INVALID_ARGUMENT'
    )
    expect(errorCode(await executeAgentCommand({ command: 'lyrics_style', style: 5 }))).toBe(
      'INVALID_ARGUMENT'
    )
    expect(errorCode(await executeAgentCommand({ command: 'mode_set', mode: 'random' }))).toBe(
      'INVALID_ARGUMENT'
    )
    expect(errorCode(await executeAgentCommand({ command: 'seek_rel', delta_seconds: 0 }))).toBe(
      'INVALID_ARGUMENT'
    )
  })
})

describe('agentController - 搜索结果', () => {
  it('搜索只返回可见歌曲的展示字段，不包含 path 且遵守 limit', async () => {
    const visible = makeSong({ id: 's1', title: '晴天', path: '/music/晴天.mp3' })
    const visible2 = makeSong({ id: 's2', title: '晴天娃娃', path: '/music/晴天娃娃.mp3' })
    const hidden = makeSong({ id: 's3', title: '晴天隐藏', path: '/music/hidden.mp3' })
    useLibraryStore.setState({
      songs: [visible, visible2, hidden],
      hiddenPaths: new Set([hidden.path]),
    })

    const data = okData(await executeAgentCommand({ command: 'search', query: '晴天', limit: 1 }))
    expect(data.total).toBe(2)
    const items = data.items as Array<Record<string, unknown>>
    expect(items).toHaveLength(1)
    expect(items[0].song_id).toBe('s1')
    expect(items[0].path).toBeUndefined()
    expect(JSON.stringify(data)).not.toContain('/music/')
  })
})

describe('agentController - 音量与进度控制', () => {
  it('支持设置与按步长增减音量，并钳制到 0-100', async () => {
    const set1 = okData(await executeAgentCommand({ command: 'volume_set', percent: 65 }))
    expect(set1.volume_percent).toBe(65)
    expect(usePlayerStore.getState().volume).toBeCloseTo(0.65)

    const set2 = okData(await executeAgentCommand({ command: 'volume_adjust', delta: -10 }))
    expect(set2.volume_percent).toBe(55)

    const set3 = okData(await executeAgentCommand({ command: 'volume_adjust', delta: 100 }))
    expect(set3.volume_percent).toBe(100)

    const set4 = okData(await executeAgentCommand({ command: 'volume_adjust', delta: -100 }))
    expect(set4.volume_percent).toBe(0)
    expect(usePlayerStore.getState().volume).toBe(0)
  })

  it('支持绝对跳转、相对快进后退与边界钳制', async () => {
    const song = makeSong({ duration: 200 })
    const requested: number[] = []
    usePlayerStore.setState({
      currentSong: song,
      isPlaying: true,
      currentTime: 100,
      duration: 200,
      seek: async (time: number) => {
        requested.push(time)
        usePlayerStore.setState({ currentTime: time })
      },
    })

    const forward = okData(await executeAgentCommand({ command: 'seek_rel', delta_seconds: 20 }))
    expect(requested[requested.length - 1]).toBe(120)
    expect(forward.progress_seconds).toBe(120)

    okData(await executeAgentCommand({ command: 'seek_rel', delta_seconds: 500 }))
    expect(requested[requested.length - 1]).toBe(200)

    okData(await executeAgentCommand({ command: 'seek_rel', delta_seconds: -500 }))
    expect(requested[requested.length - 1]).toBe(0)

    const absolute = okData(await executeAgentCommand({ command: 'seek_abs', seconds: 90 }))
    expect(requested[requested.length - 1]).toBe(90)
    expect(absolute.progress_seconds).toBe(90)

    okData(await executeAgentCommand({ command: 'seek_abs', seconds: 9999 }))
    expect(requested[requested.length - 1]).toBe(200)
  })

  it('没有当前歌曲时拒绝进度和暂停操作', async () => {
    expect(errorCode(await executeAgentCommand({ command: 'seek_rel', delta_seconds: 20 }))).toBe(
      'NO_CURRENT_SONG'
    )
    expect(errorCode(await executeAgentCommand({ command: 'pause' }))).toBe('NO_CURRENT_SONG')
    expect(errorCode(await executeAgentCommand({ command: 'resume' }))).toBe('NO_CURRENT_SONG')
  })
})

describe('agentController - 播放模式切换', () => {
  it('mode_set 与 mode_next 走现有队列重排逻辑', async () => {
    const songs = [
      makeSong({ id: '1', path: '/music/1.mp3' }),
      makeSong({ id: '2', path: '/music/2.mp3' }),
      makeSong({ id: '3', path: '/music/3.mp3' }),
      makeSong({ id: '4', path: '/music/4.mp3' }),
    ]
    usePlayQueueStore.getState().setQueue(songs, 0, 'local')
    usePlayerSettingsStore.setState({ settings: { volume: 0.5, playMode: 'list' } })

    const shuffled = okData(await executeAgentCommand({ command: 'mode_set', mode: 'shuffle' }))
    expect(shuffled.play_mode).toBe('shuffle')
    expect(shuffled.play_mode_label).toBe('随机播放')
    expect(usePlayerSettingsStore.getState().settings.playMode).toBe('shuffle')
    expect(usePlayQueueStore.getState().queue[0].id).toBe('1')

    const restored = okData(await executeAgentCommand({ command: 'mode_set', mode: 'list' }))
    expect(restored.play_mode).toBe('list')
    expect(usePlayQueueStore.getState().queue.map((s) => s.id)).toEqual(['1', '2', '3', '4'])

    const next = okData(await executeAgentCommand({ command: 'mode_next' }))
    expect(next.play_mode).toBe('loop')
    expect(next.play_mode_label).toBe('单曲循环')

    const hot = okData(await executeAgentCommand({ command: 'mode_set', mode: 'hot' }))
    expect(hot.play_mode).toBe('hot')
    expect(usePlayerSettingsStore.getState().settings.playMode).toBe('hot')

    const backToList = okData(await executeAgentCommand({ command: 'mode_next' }))
    expect(backToList.play_mode).toBe('list')
    expect(usePlayQueueStore.getState().queue.map((s) => s.id)).toEqual(['1', '2', '3', '4'])
  })
})

describe('agentController - 歌单与播放', () => {
  it('歌单查询和播放会过滤隐藏歌曲并返回展示字段', async () => {
    const visible1 = makeSong({ id: 's1', title: '第一首', path: '/music/a.mp3' })
    const hidden = makeSong({ id: 's2', title: '隐藏', path: '/music/hidden.mp3' })
    const visible2 = makeSong({ id: 's3', title: '第二首', path: '/music/b.mp3' })
    useLibraryStore.setState({
      songs: [visible1, hidden, visible2],
      hiddenPaths: new Set([hidden.path]),
    })
    vi.mocked(mockApi.getPlaylists).mockResolvedValue([makePlaylist()])
    vi.mocked(mockApi.getPlaylistSongs).mockResolvedValue([visible1, hidden, visible2])

    const list = okData(await executeAgentCommand({ command: 'playlists_list' }))
    expect(list.items).toEqual([
      { playlist_id: 'liked', name: '我喜欢', song_count: 0 },
      { playlist_id: 'pl-1', name: '测试歌单', song_count: 2 },
    ])

    const shown = okData(
      await executeAgentCommand({ command: 'playlists_show', playlist_id: 'pl-1', limit: 1 })
    )
    expect(shown.total).toBe(2)
    expect((shown.items as Array<Record<string, unknown>>).length).toBe(1)
    expect(JSON.stringify(shown)).not.toContain('/music/')

    const calls: Array<{ song: Song; queue: Song[]; source: string; key: string | null }> = []
    usePlayerStore.setState({
      playSong: async (song, queue, source = 'local', sourceKey = null) => {
        calls.push({ song, queue: queue ?? [], source, key: sourceKey })
        usePlayerStore.setState({ currentSong: song, isPlaying: true })
      },
    })
    const played = okData(
      await executeAgentCommand({ command: 'play_playlist', playlist_id: 'pl-1' })
    )
    expect(played.queue_length).toBe(2)
    expect(calls).toHaveLength(1)
    expect(calls[0].song.id).toBe('s1')
    expect(calls[0].queue.map((s) => s.id)).toEqual(['s1', 's3'])
    expect(calls[0].source).toBe('playlist')
    expect(calls[0].key).toBe('pl-1')
  })

  it('「我喜欢」作为内置虚拟歌单可查询、可播放，并过滤隐藏歌曲', async () => {
    const liked1 = makeSong({ id: 'l1', title: '喜欢的 1', path: '/music/liked-1.mp3' })
    const likedHidden = makeSong({ id: 'l2', title: '喜欢的隐藏', path: '/music/liked-hidden.mp3' })
    const notLiked = makeSong({ id: 'l3', title: '未喜欢', path: '/music/plain.mp3' })
    useLibraryStore.setState({
      songs: [liked1, likedHidden, notLiked],
      likedPaths: new Set([liked1.path, likedHidden.path]),
      hiddenPaths: new Set([likedHidden.path]),
    })
    vi.mocked(mockApi.getPlaylists).mockResolvedValue([makePlaylist()])

    const list = okData(await executeAgentCommand({ command: 'playlists_list' }))
    expect((list.items as Array<Record<string, unknown>>)[0]).toEqual({
      playlist_id: 'liked',
      name: '我喜欢',
      song_count: 1,
    })

    // 同时接受中文别名「我喜欢」，返回规范 ID 且只包含未隐藏的已喜欢歌曲
    const shown = okData(
      await executeAgentCommand({ command: 'playlists_show', playlist_id: '我喜欢', limit: 20 })
    )
    expect(shown).toMatchObject({ playlist_id: 'liked', name: '我喜欢', total: 1 })
    expect((shown.items as Array<Record<string, unknown>>).map((item) => item.song_id)).toEqual([
      'l1',
    ])
    expect(JSON.stringify(shown)).not.toContain('/music/')

    const calls: Array<{ song: Song; queue: Song[]; source: string; key: string | null }> = []
    usePlayerStore.setState({
      playSong: async (song, queue, source = 'local', sourceKey = null) => {
        calls.push({ song, queue: queue ?? [], source, key: sourceKey })
        usePlayerStore.setState({ currentSong: song, isPlaying: true })
      },
    })
    const played = okData(
      await executeAgentCommand({ command: 'play_playlist', playlist_id: 'liked' })
    )
    expect(played).toMatchObject({
      playlist_id: 'liked',
      name: '我喜欢',
      queue_length: 1,
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].song.id).toBe('l1')
    expect(calls[0].queue.map((s) => s.id)).toEqual(['l1'])
    expect(calls[0].source).toBe('liked')
    expect(calls[0].key).toBeNull()

    // 没有喜欢的歌曲时给出明确的空歌单错误
    useLibraryStore.setState({ songs: [], likedPaths: new Set() })
    expect(
      errorCode(await executeAgentCommand({ command: 'play_playlist', playlist_id: 'liked' }))
    ).toBe('EMPTY_PLAYLIST')
  })

  it('歌单不存在或为空时返回明确错误', async () => {
    vi.mocked(mockApi.getPlaylists).mockResolvedValue([makePlaylist()])
    vi.mocked(mockApi.getPlaylistSongs).mockResolvedValue([])
    expect(
      errorCode(await executeAgentCommand({ command: 'play_playlist', playlist_id: 'missing' }))
    ).toBe('NOT_FOUND')
    expect(
      errorCode(await executeAgentCommand({ command: 'play_playlist', playlist_id: 'pl-1' }))
    ).toBe('EMPTY_PLAYLIST')
  })

  it('play song 只接受曲库内未隐藏歌曲 ID', async () => {
    const song = makeSong({ id: 's1' })
    useLibraryStore.setState({ songs: [song], hiddenPaths: new Set() })
    usePlayerStore.setState({
      playSong: async (target) => {
        usePlayerStore.setState({ currentSong: target, isPlaying: true })
      },
    })

    const data = okData(await executeAgentCommand({ command: 'play_song', song_id: 's1' }))
    expect((data.song as Record<string, unknown>).song_id).toBe('s1')
    expect(errorCode(await executeAgentCommand({ command: 'play_song', song_id: 'missing' }))).toBe(
      'NOT_FOUND'
    )
    useLibraryStore.setState({ hiddenPaths: new Set([song.path]) })
    expect(errorCode(await executeAgentCommand({ command: 'play_song', song_id: 's1' }))).toBe(
      'NOT_FOUND'
    )
  })
})

describe('agentController - 歌词与 mini 界面', () => {
  function installUiBridge() {
    const state = {
      lyricsOpen: false,
      mini: false,
      miniLyricsOpen: false,
      miniQueueOpen: false,
      currentView: 'liked',
      sidebarCollapsed: false,
      queuePanelOpen: false,
    }
    const openLyrics = vi.fn(() => {
      state.lyricsOpen = true
    })
    const closeLyrics = vi.fn(() => {
      state.lyricsOpen = false
    })
    const setLyricsStyle = vi.fn((style: ImmersiveLyricsStyleNumber) => {
      writeImmersiveLyricsStyle(
        style === 1
          ? 'classic'
          : style === 2
            ? 'flat-fx'
            : style === 3
              ? 'windows'
              : style === 6
                ? 'apple-css'
                : style === 7
                  ? 'apple-token'
                  : 'wild'
      )
      state.lyricsOpen = true
      state.miniLyricsOpen = false
      state.mini = false
    })
    const openMiniLyrics = vi.fn(() => {
      state.miniLyricsOpen = true
      state.miniQueueOpen = false
    })
    const closeMiniLyrics = vi.fn(() => {
      state.miniLyricsOpen = false
    })
    const openMiniQueue = vi.fn(() => {
      state.miniQueueOpen = true
      state.miniLyricsOpen = false
    })
    const closeMiniQueue = vi.fn(() => {
      state.miniQueueOpen = false
    })
    const enterMini = vi.fn(() => {
      state.lyricsOpen = false
      state.miniLyricsOpen = false
      state.miniQueueOpen = false
      state.mini = true
    })
    const exitMini = vi.fn(() => {
      state.mini = false
      state.miniLyricsOpen = false
      state.miniQueueOpen = false
    })
    const openView = vi.fn((view: string) => {
      state.currentView = view === 'artists' || view === 'albums' ? 'albums' : view
    })
    const openArtist = vi.fn(() => {
      state.currentView = 'albums'
    })
    const openAlbum = vi.fn(() => {
      state.currentView = 'albums'
    })
    const setSidebarCollapsed = vi.fn((collapsed: boolean) => {
      state.sidebarCollapsed = collapsed
    })
    const setQueuePanelOpen = vi.fn((open: boolean) => {
      if (open && state.mini) {
        state.mini = false
        state.miniLyricsOpen = false
      }
      state.queuePanelOpen = open
    })
    const locateCurrent = vi.fn()
    const unregister = registerAgentUiHandlers({
      openLyrics,
      closeLyrics,
      setLyricsStyle,
      openMiniLyrics,
      closeMiniLyrics,
      openMiniQueue,
      closeMiniQueue,
      enterMini,
      exitMini,
      openView,
      openArtist,
      openAlbum,
      openPlaylist: vi.fn(),
      setSidebarCollapsed,
      setQueuePanelOpen,
      locateCurrent,
      getUiState: () => ({ ...state }),
    })
    return {
      state,
      openLyrics,
      closeLyrics,
      setLyricsStyle,
      openMiniLyrics,
      closeMiniLyrics,
      openMiniQueue,
      closeMiniQueue,
      enterMini,
      exitMini,
      openView,
      openArtist,
      openAlbum,
      setSidebarCollapsed,
      setQueuePanelOpen,
      locateCurrent,
      unregister,
    }
  }

  it('普通模式下 lyrics open/close/style 控制全屏歌词与样式，并退出 mini', async () => {
    const ui = installUiBridge()
    expect(okData(await executeAgentCommand({ command: 'lyrics_open' }))).toEqual({
      lyrics_open: true,
      mini_lyrics_open: false,
      mini: false,
      lyrics_style: 1,
    })
    expect(ui.openLyrics).toHaveBeenCalledTimes(1)

    const targetStyle = IS_PRO_EDITION ? 2 : 6
    const styled = okData(
      await executeAgentCommand({ command: 'lyrics_style', style: targetStyle })
    )
    expect(styled).toEqual({
      lyrics_open: true,
      mini_lyrics_open: false,
      mini: false,
      lyrics_style: targetStyle,
    })
    expect(ui.setLyricsStyle).toHaveBeenCalledWith(targetStyle)

    expect(okData(await executeAgentCommand({ command: 'lyrics_close' }))).toEqual({
      lyrics_open: false,
      mini_lyrics_open: false,
      mini: false,
      lyrics_style: targetStyle,
    })
    expect(ui.closeLyrics).toHaveBeenCalledTimes(1)
    expect(ui.closeMiniLyrics).toHaveBeenCalledTimes(1)
    ui.unregister()
  })

  it('lyrics_style 6/12 双版可用；2/3/4/7 仅 Pro 版接受，标准版拒绝，空缺的 5 与 11 号始终无效', async () => {
    const ui = installUiBridge()
    expect(errorCode(await executeAgentCommand({ command: 'lyrics_style', style: 5 }))).toBe(
      'INVALID_ARGUMENT'
    )
    expect(errorCode(await executeAgentCommand({ command: 'lyrics_style', style: 11 }))).toBe(
      'INVALID_ARGUMENT'
    )
    const apple = okData(await executeAgentCommand({ command: 'lyrics_style', style: 6 }))
    expect(apple).toMatchObject({ lyrics_style: 6 })
    expect(ui.setLyricsStyle).toHaveBeenCalledWith(6)
    const vinyl = okData(await executeAgentCommand({ command: 'lyrics_style', style: 12 }))
    expect(vinyl).toMatchObject({ lyrics_style: 12 })
    expect(ui.setLyricsStyle).toHaveBeenCalledWith(12)

    if (IS_PRO_EDITION) {
      for (const style of [2, 3, 4, 7]) {
        const result = okData(await executeAgentCommand({ command: 'lyrics_style', style }))
        expect(result).toMatchObject({ lyrics_style: style })
        expect(ui.setLyricsStyle).toHaveBeenCalledWith(style)
      }
    } else {
      for (const style of [2, 3, 4, 7]) {
        expect(errorCode(await executeAgentCommand({ command: 'lyrics_style', style }))).toBe(
          'INVALID_ARGUMENT'
        )
        expect(ui.setLyricsStyle).not.toHaveBeenCalledWith(style)
      }
    }
    ui.unregister()
  })

  it('mini 模式下 lyrics open/close 作用于 mini 歌词且不退出 mini', async () => {
    const ui = installUiBridge()
    expect(okData(await executeAgentCommand({ command: 'mini_enter' }))).toEqual({
      mini: true,
      mini_lyrics_open: false,
      mini_queue_open: false,
    })
    expect(ui.enterMini).toHaveBeenCalledTimes(1)

    const opened = okData(await executeAgentCommand({ command: 'lyrics_open' }))
    expect(opened).toEqual({
      lyrics_open: false,
      mini_lyrics_open: true,
      mini: true,
      lyrics_style: 1,
    })
    expect(ui.openLyrics).not.toHaveBeenCalled()
    expect(ui.openMiniLyrics).toHaveBeenCalledTimes(1)
    expect(ui.exitMini).not.toHaveBeenCalled()
    expect(ui.state).toEqual({
      lyricsOpen: false,
      mini: true,
      miniLyricsOpen: true,
      miniQueueOpen: false,
      currentView: 'liked',
      sidebarCollapsed: false,
      queuePanelOpen: false,
    })

    const status = okData(await executeAgentCommand({ command: 'status' }))
    expect(status.ui).toEqual({
      lyrics_open: false,
      mini_lyrics_open: true,
      mini_queue_open: false,
      lyrics_style: 1,
      mini: true,
      current_view: 'liked',
      sidebar_collapsed: false,
      queue_open: false,
    })

    const closed = okData(await executeAgentCommand({ command: 'lyrics_close' }))
    expect(closed).toEqual({
      lyrics_open: false,
      mini_lyrics_open: false,
      mini: true,
      lyrics_style: 1,
    })
    expect(ui.closeMiniLyrics).toHaveBeenCalledTimes(1)
    expect(ui.closeLyrics).not.toHaveBeenCalled()
    expect(ui.exitMini).not.toHaveBeenCalled()
    ui.unregister()
  })

  it('mini lyrics on 未进入 mini 时自动进入 mini 并打开 mini 歌词，off 关闭', async () => {
    const ui = installUiBridge()
    const opened = okData(await executeAgentCommand({ command: 'mini_lyrics_open' }))
    expect(opened).toEqual({
      lyrics_open: false,
      mini_lyrics_open: true,
      mini: true,
      lyrics_style: 1,
    })
    expect(ui.enterMini).toHaveBeenCalledTimes(1)
    expect(ui.openMiniLyrics).toHaveBeenCalledTimes(1)
    expect(ui.openLyrics).not.toHaveBeenCalled()
    expect(ui.state).toEqual({
      lyricsOpen: false,
      mini: true,
      miniLyricsOpen: true,
      miniQueueOpen: false,
      currentView: 'liked',
      sidebarCollapsed: false,
      queuePanelOpen: false,
    })

    const closed = okData(await executeAgentCommand({ command: 'mini_lyrics_close' }))
    expect(closed).toEqual({
      lyrics_open: false,
      mini_lyrics_open: false,
      mini: true,
      lyrics_style: 1,
    })
    expect(ui.closeMiniLyrics).toHaveBeenCalledTimes(1)
    expect(ui.exitMini).not.toHaveBeenCalled()

    // 已在 mini 时再次 mini_lyrics_open 不重复触发 enterMini
    ui.enterMini.mockClear()
    okData(await executeAgentCommand({ command: 'mini_lyrics_open' }))
    expect(ui.enterMini).not.toHaveBeenCalled()
    expect(ui.openMiniLyrics).toHaveBeenCalledTimes(2)

    const exited = okData(await executeAgentCommand({ command: 'mini_exit' }))
    expect(exited).toEqual({ mini: false, mini_lyrics_open: false })
    expect(ui.exitMini).toHaveBeenCalledTimes(1)
    // 退出 mini 不再额外 closeMiniLyrics：保留用户开关记忆，仅由 exitMini 的 suspend 收起
    expect(ui.closeMiniLyrics).toHaveBeenCalledTimes(1)
    ui.unregister()
  })

  it('mini queue on / off / toggle 控制 mini 正在播放列表并与歌词互斥', async () => {
    const ui = installUiBridge()
    const opened = okData(await executeAgentCommand({ command: 'mini_queue_open' }))
    expect(opened).toEqual({
      lyrics_open: false,
      mini_lyrics_open: false,
      mini_queue_open: true,
      mini: true,
      lyrics_style: 1,
    })
    expect(ui.enterMini).toHaveBeenCalledTimes(1)
    expect(ui.openMiniQueue).toHaveBeenCalledTimes(1)
    expect(ui.state.miniQueueOpen).toBe(true)

    // 打开 mini 歌词时队列收起（由 App 的 openMiniLyrics 保证互斥）
    okData(await executeAgentCommand({ command: 'mini_lyrics_open' }))
    expect(ui.state.miniLyricsOpen).toBe(true)
    expect(ui.state.miniQueueOpen).toBe(false)

    // toggle 未打开时打开，再次 toggle 关闭
    const toggledOn = okData(await executeAgentCommand({ command: 'mini_queue_toggle' }))
    expect(toggledOn).toMatchObject({ mini_queue_open: true, mini_lyrics_open: false, mini: true })
    expect(ui.enterMini).toHaveBeenCalledTimes(1)
    const status = okData(await executeAgentCommand({ command: 'status' }))
    expect((status.ui as Record<string, unknown>).mini_queue_open).toBe(true)

    const toggledOff = okData(await executeAgentCommand({ command: 'mini_queue_toggle' }))
    expect(toggledOff).toMatchObject({ mini_queue_open: false, mini: true })
    expect(ui.closeMiniQueue).toHaveBeenCalledTimes(1)

    const closed = okData(await executeAgentCommand({ command: 'mini_queue_close' }))
    expect(closed).toMatchObject({ mini_queue_open: false, mini: true })
    ui.unregister()
  })

  it('界面桥未注册时返回 UI_NOT_READY', async () => {
    expect(errorCode(await executeAgentCommand({ command: 'lyrics_open' }))).toBe('UI_NOT_READY')
    expect(errorCode(await executeAgentCommand({ command: 'mini_enter' }))).toBe('UI_NOT_READY')
    expect(errorCode(await executeAgentCommand({ command: 'mini_lyrics_open' }))).toBe(
      'UI_NOT_READY'
    )
    expect(errorCode(await executeAgentCommand({ command: 'mini_lyrics_close' }))).toBe(
      'UI_NOT_READY'
    )
    expect(errorCode(await executeAgentCommand({ command: 'mini_queue_open' }))).toBe(
      'UI_NOT_READY'
    )
  })
})

describe('agentController - 界面切换与歌手 / 专辑播放', () => {
  function installNavBridge() {
    const state = {
      lyricsOpen: false,
      mini: false,
      miniLyricsOpen: false,
      miniQueueOpen: false,
      currentView: 'liked',
      sidebarCollapsed: false,
      queuePanelOpen: false,
    }
    const openView = vi.fn((view: string) => {
      state.currentView = view === 'albums' || view === 'artists' ? 'albums' : view
    })
    const openArtist = vi.fn(() => {
      state.currentView = 'albums'
    })
    const openAlbum = vi.fn(() => {
      state.currentView = 'albums'
    })
    const openPlaylist = vi.fn((_id: string) => {
      state.currentView = 'playlists'
    })
    const unregister = registerAgentUiHandlers({
      openLyrics: vi.fn(),
      closeLyrics: vi.fn(),
      setLyricsStyle: vi.fn(),
      openMiniLyrics: vi.fn(),
      closeMiniLyrics: vi.fn(),
      openMiniQueue: vi.fn(),
      closeMiniQueue: vi.fn(),
      enterMini: vi.fn(),
      exitMini: vi.fn(),
      openView,
      openArtist,
      openAlbum,
      openPlaylist,
      setSidebarCollapsed: vi.fn(),
      setQueuePanelOpen: vi.fn(),
      locateCurrent: vi.fn(),
      getUiState: () => ({ ...state }),
    })
    return { state, openView, openArtist, openAlbum, openPlaylist, unregister }
  }

  function installPlaybackProbe() {
    const calls: Array<{ song: Song; queue: Song[]; source: string; key: string | null }> = []
    usePlayerStore.setState({
      playSong: async (song, queue, source = 'local', sourceKey = null) => {
        calls.push({ song, queue: queue ?? [], source, key: sourceKey })
        usePlayerStore.setState({ currentSong: song, isPlaying: true })
      },
    })
    return calls
  }

  const wang = makeSong({
    id: 'w1',
    title: 'Why Why Why',
    artist: '王嘉尔',
    album: 'MAGIC MAN',
    path: '/music/w1.mp3',
  })
  const wang2 = makeSong({
    id: 'w2',
    title: '一个人',
    artist: '王嘉尔',
    album: 'MAGIC MAN',
    path: '/music/w2.mp3',
  })
  const hidden = makeSong({
    id: 'w3',
    title: '隐藏',
    artist: '王嘉尔',
    album: 'MAGIC MAN',
    path: '/music/w3.mp3',
  })
  const lrh = makeSong({
    id: 'l1',
    title: '黑马',
    artist: '李荣浩',
    album: '黑马',
    path: '/music/l1.mp3',
  })
  const duet = makeSong({
    id: 'd1',
    title: '合唱',
    artist: '李荣浩、王嘉尔',
    album: '合唱专辑',
    path: '/music/d1.mp3',
  })
  const lin = makeSong({
    id: 'j1',
    title: '江南',
    artist: '林俊杰',
    album: '第二天堂',
    path: '/music/j1.mp3',
  })
  const faye = makeSong({
    id: 'f1',
    title: '红豆',
    artist: '王菲',
    album: '唱游',
    path: '/music/f1.mp3',
  })

  it('view_open 支持侧栏全部界面（含已隐藏 / 设置）并走界面桥', async () => {
    const ui = installNavBridge()
    expect(okData(await executeAgentCommand({ command: 'view_open', view: 'history' }))).toEqual({
      view: 'history',
    })
    expect(ui.openView).toHaveBeenLastCalledWith('history')
    expect(ui.state.currentView).toBe('history')

    okData(await executeAgentCommand({ command: 'view_open', view: 'local' }))
    expect(ui.openView).toHaveBeenLastCalledWith('local')
    for (const view of ['liked', 'albums', 'artists', 'playlists', 'hidden', 'settings']) {
      expect(okData(await executeAgentCommand({ command: 'view_open', view }))).toEqual({ view })
      expect(ui.openView).toHaveBeenLastCalledWith(view)
    }
    expect(ui.state.currentView).toBe('settings')

    expect(errorCode(await executeAgentCommand({ command: 'view_open', view: 'mini' }))).toBe(
      'INVALID_ARGUMENT'
    )
    ui.unregister()
  })

  it('playlists_open 按名称 / ID 进入并停留在歌单详情，liked 进入喜欢界面', async () => {
    vi.mocked(mockApi.getPlaylists).mockResolvedValue([
      makePlaylist({ id: 'pl-1', name: '通勤', song_count: 4 }),
      makePlaylist({ id: 'pl-2', name: '通勤摇滚', song_count: 2 }),
    ])
    useLibraryStore.setState({
      songs: [wang, lrh],
      hiddenPaths: new Set(),
    })
    // 通过 liked 判定需要 likedPaths 字段
    useLibraryStore.setState({ likedPaths: new Set([wang.path]) })
    const ui = installNavBridge()

    const opened = okData(
      await executeAgentCommand({ command: 'playlists_open', playlist: '通勤' })
    )
    expect(opened).toEqual({ playlist_id: 'pl-1', name: '通勤', song_count: 4 })
    expect(ui.openPlaylist).toHaveBeenLastCalledWith('pl-1')
    expect(ui.state.currentView).toBe('playlists')

    const byId = okData(await executeAgentCommand({ command: 'playlists_open', playlist: 'pl-2' }))
    expect(byId.playlist_id).toBe('pl-2')

    const liked = okData(
      await executeAgentCommand({ command: 'playlists_open', playlist: 'liked' })
    )
    expect(liked).toMatchObject({ playlist_id: 'liked', view: 'liked' })
    expect(ui.openView).toHaveBeenLastCalledWith('liked')
    expect(ui.state.currentView).toBe('liked')

    expect(
      errorCode(await executeAgentCommand({ command: 'playlists_open', playlist: '不存在' }))
    ).toBe('NOT_FOUND')
    expect(
      errorCode(await executeAgentCommand({ command: 'playlists_open', playlist: '通' }))
    ).toBe('AMBIGUOUS')
    ui.unregister()
  })

  it('歌手列表 / 详情过滤隐藏歌曲并支持别名与 pinyin 解析', async () => {
    useLibraryStore.setState({
      songs: [wang, wang2, hidden, lrh, duet, lin, faye],
      hiddenPaths: new Set([hidden.path]),
    })
    const list = okData(await executeAgentCommand({ command: 'artists_list', query: '王嘉尔' }))
    expect(list.total).toBe(1)
    expect((list.items as Array<Record<string, unknown>>)[0]).toMatchObject({
      artist_id: '王嘉尔',
      name: '王嘉尔',
      song_count: 3,
      album_count: 2,
    })
    expect(JSON.stringify(list)).not.toContain('/music/')

    const shown = okData(
      await executeAgentCommand({ command: 'artists_show', artist: '王嘉尔', limit: 2 })
    )
    expect(shown).toMatchObject({ artist_id: '王嘉尔', name: '王嘉尔', total: 3 })
    expect((shown.items as Array<Record<string, unknown>>).map((item) => item.song_id)).toEqual([
      'w1',
      'w2',
    ])

    const pinyin = okData(
      await executeAgentCommand({ command: 'artists_show', artist: 'lironghao' })
    )
    expect(pinyin.name).toBe('李荣浩')

    expect(
      errorCode(await executeAgentCommand({ command: 'artists_show', artist: '不存在的歌手' }))
    ).toBe('NOT_FOUND')
    expect(errorCode(await executeAgentCommand({ command: 'artists_show', artist: '王' }))).toBe(
      'AMBIGUOUS'
    )
  })

  it('play_artist 进入歌手详情并把他全部可见歌曲放进队列（含合唱）', async () => {
    useLibraryStore.setState({
      songs: [wang, wang2, hidden, lrh, duet],
      hiddenPaths: new Set([hidden.path]),
    })
    const ui = installNavBridge()
    const calls = installPlaybackProbe()

    const played = okData(await executeAgentCommand({ command: 'play_artist', artist: '王嘉尔' }))
    expect(ui.openArtist).toHaveBeenCalledWith('王嘉尔')
    expect(ui.state.currentView).toBe('albums')
    expect(played.queue_length).toBe(3)
    expect((played.started_with as Record<string, unknown>).song_id).toBe('w1')
    expect(calls).toHaveLength(1)
    expect(calls[0].song.id).toBe('w1')
    expect(calls[0].queue.map((s) => s.id)).toEqual(['w1', 'w2', 'd1'])
    expect(calls[0].source).toBe('artist')
    expect(calls[0].key).toBe('王嘉尔')

    expect(errorCode(await executeAgentCommand({ command: 'play_artist', artist: '不存在' }))).toBe(
      'NOT_FOUND'
    )
    ui.unregister()
  })

  it('专辑查询与 play_album 支持同名专辑精确指定歌手', async () => {
    const otherAlbum = makeSong({
      id: 'o1',
      title: '同名曲',
      artist: '其他歌手',
      album: '黑马',
      path: '/music/o1.mp3',
    })
    useLibraryStore.setState({
      songs: [wang, lrh, otherAlbum],
      hiddenPaths: new Set(),
    })
    const ui = installNavBridge()
    const calls = installPlaybackProbe()

    const list = okData(await executeAgentCommand({ command: 'albums_list', query: '黑马' }))
    expect(list.total).toBe(2)
    const shown = okData(
      await executeAgentCommand({
        command: 'albums_show',
        album: '黑马',
        artist: '李荣浩',
        limit: 10,
      })
    )
    expect(shown).toMatchObject({ album: '黑马', artist: '李荣浩', song_count: 1, total: 1 })

    expect(errorCode(await executeAgentCommand({ command: 'play_album', album: '黑马' }))).toBe(
      'AMBIGUOUS'
    )

    const played = okData(
      await executeAgentCommand({ command: 'play_album', album: '黑马', artist: '李荣浩' })
    )
    const albumKey = `黑马\u0000李荣浩`
    expect(ui.openAlbum).toHaveBeenCalledWith(albumKey)
    expect(played.queue_length).toBe(1)
    expect(calls[0].queue.map((s) => s.id)).toEqual(['l1'])
    expect(calls[0].source).toBe('album')
    expect(calls[0].key).toBe(albumKey)

    const magic = okData(
      await executeAgentCommand({ command: 'play_album', album: 'MAGIC MAN', artist: '王嘉尔' })
    )
    expect(magic.queue_length).toBe(1)
    expect(ui.openAlbum).toHaveBeenLastCalledWith(`magic man\u0000王嘉尔`)

    ui.unregister()
  })
})

describe('agentController - 主界面操作（侧栏 / 队列 / 静音 / 定位）', () => {
  function installShellBridge(
    overrides: Partial<{
      currentView: string
      mini: boolean
      lyricsOpen: boolean
    }> = {}
  ) {
    const state = {
      lyricsOpen: overrides.lyricsOpen ?? false,
      mini: overrides.mini ?? false,
      miniLyricsOpen: false,
      miniQueueOpen: false,
      currentView: overrides.currentView ?? 'liked',
      sidebarCollapsed: false,
      queuePanelOpen: false,
    }
    const setSidebarCollapsed = vi.fn((collapsed: boolean) => {
      state.sidebarCollapsed = collapsed
    })
    const setQueuePanelOpen = vi.fn((open: boolean) => {
      if (open && state.mini) {
        state.mini = false
        state.miniLyricsOpen = false
      }
      state.queuePanelOpen = open
    })
    const locateCurrent = vi.fn()
    const unregister = registerAgentUiHandlers({
      openLyrics: vi.fn(),
      closeLyrics: vi.fn(),
      setLyricsStyle: vi.fn(),
      openMiniLyrics: vi.fn(),
      closeMiniLyrics: vi.fn(),
      openMiniQueue: vi.fn(),
      closeMiniQueue: vi.fn(),
      enterMini: vi.fn(),
      exitMini: vi.fn(() => {
        state.mini = false
        state.miniLyricsOpen = false
      }),
      openView: vi.fn(),
      openArtist: vi.fn(),
      openAlbum: vi.fn(),
      openPlaylist: vi.fn(),
      setSidebarCollapsed,
      setQueuePanelOpen,
      locateCurrent,
      getUiState: () => ({ ...state }),
    })
    return { state, setSidebarCollapsed, setQueuePanelOpen, locateCurrent, unregister }
  }

  it('sidebar set / toggle 控制侧栏收起并反映在 status.ui', async () => {
    const ui = installShellBridge()
    expect(okData(await executeAgentCommand({ command: 'sidebar_set', collapsed: true }))).toEqual({
      sidebar_collapsed: true,
    })
    expect(ui.setSidebarCollapsed).toHaveBeenLastCalledWith(true)
    expect(ui.state.sidebarCollapsed).toBe(true)

    expect(okData(await executeAgentCommand({ command: 'sidebar_toggle' }))).toEqual({
      sidebar_collapsed: false,
    })
    expect(ui.setSidebarCollapsed).toHaveBeenLastCalledWith(false)

    const status = okData(await executeAgentCommand({ command: 'status' }))
    expect((status.ui as Record<string, unknown>).sidebar_collapsed).toBe(false)

    expect(errorCode(await executeAgentCommand({ command: 'sidebar_set', collapsed: 'yes' }))).toBe(
      'INVALID_ARGUMENT'
    )
    expect(errorCode(await executeAgentCommand({ command: 'sidebar_set' }))).toBe(
      'INVALID_ARGUMENT'
    )
    ui.unregister()
  })

  it('queue open / close / toggle 只控制队列面板，mini 中打开会先退出 mini', async () => {
    const ui = installShellBridge({ mini: true })
    const opened = okData(await executeAgentCommand({ command: 'queue_set', open: true }))
    expect(opened).toEqual({ queue_open: true, mini: false })
    expect(ui.setQueuePanelOpen).toHaveBeenLastCalledWith(true)
    expect(ui.state.queuePanelOpen).toBe(true)

    const toggled = okData(await executeAgentCommand({ command: 'queue_toggle' }))
    expect(toggled).toEqual({ queue_open: false, mini: false })
    expect(ui.setQueuePanelOpen).toHaveBeenLastCalledWith(false)

    const closed = okData(await executeAgentCommand({ command: 'queue_set', open: false }))
    expect(closed).toEqual({ queue_open: false, mini: false })

    const status = okData(await executeAgentCommand({ command: 'status' }))
    expect((status.ui as Record<string, unknown>).queue_open).toBe(false)

    expect(errorCode(await executeAgentCommand({ command: 'queue_set', open: 'yes' }))).toBe(
      'INVALID_ARGUMENT'
    )
    ui.unregister()
  })

  it('volume mute / unmute / toggle 恢复静音前音量，调高音量自动解除静音', async () => {
    const song = makeSong()
    usePlayerStore.setState({ currentSong: song, isPlaying: true, volume: 0.65 })
    const ui = installShellBridge()

    const muted = okData(await executeAgentCommand({ command: 'mute_set', muted: true }))
    expect(muted).toEqual({ muted: true, volume_percent: 0, is_muted: true })
    expect(usePlayerStore.getState().volume).toBe(0)
    expect(useUiStore.getState().volumeMuted).toBe(true)

    // 重复静音不覆盖静音前音量
    okData(await executeAgentCommand({ command: 'mute_set', muted: true }))
    expect(useUiStore.getState().preMuteVolume).toBe(0.65)

    const unmuted = okData(await executeAgentCommand({ command: 'mute_set', muted: false }))
    expect(unmuted).toEqual({ muted: false, volume_percent: 65, is_muted: false })
    expect(usePlayerStore.getState().volume).toBe(0.65)

    const toggled = okData(await executeAgentCommand({ command: 'mute_toggle' }))
    expect(toggled).toEqual({ muted: true, volume_percent: 0, is_muted: true })
    let status = okData(await executeAgentCommand({ command: 'status' }))
    expect((status.playback as Record<string, unknown>).is_muted).toBe(true)

    // 调高音量会解除静音
    const raised = okData(await executeAgentCommand({ command: 'volume_set', percent: 40 }))
    expect(raised).toEqual({ volume_percent: 40, is_muted: false })
    status = okData(await executeAgentCommand({ command: 'status' }))
    expect((status.playback as Record<string, unknown>).is_muted).toBe(false)

    expect(errorCode(await executeAgentCommand({ command: 'mute_set', muted: 1 }))).toBe(
      'INVALID_ARGUMENT'
    )
    ui.unregister()
  })

  it('locate 只允许在带定位按钮的普通界面且有正在播放歌曲时执行', async () => {
    const song = makeSong()
    usePlayerStore.setState({ currentSong: song, isPlaying: true })
    const ui = installShellBridge({ currentView: 'liked' })

    const data = okData(await executeAgentCommand({ command: 'locate_current' }))
    expect(ui.locateCurrent).toHaveBeenCalledTimes(1)
    expect(data.view).toBe('liked')
    expect((data.current_song as Record<string, unknown>).song_id).toBe('song-1')
    ui.unregister()

    const miniUi = installShellBridge({ mini: true })
    expect(errorCode(await executeAgentCommand({ command: 'locate_current' }))).toBe(
      'ACTION_UNAVAILABLE'
    )
    expect(miniUi.locateCurrent).not.toHaveBeenCalled()
    miniUi.unregister()

    const lyricsUi = installShellBridge({ lyricsOpen: true })
    expect(errorCode(await executeAgentCommand({ command: 'locate_current' }))).toBe(
      'ACTION_UNAVAILABLE'
    )
    lyricsUi.unregister()

    const settingsUi = installShellBridge({ currentView: 'settings' })
    expect(errorCode(await executeAgentCommand({ command: 'locate_current' }))).toBe(
      'ACTION_UNAVAILABLE'
    )
    settingsUi.unregister()

    usePlayerStore.setState({ currentSong: null, isPlaying: false })
    const emptyUi = installShellBridge({ currentView: 'local' })
    expect(errorCode(await executeAgentCommand({ command: 'locate_current' }))).toBe(
      'NO_CURRENT_SONG'
    )
    emptyUi.unregister()
  })
})

describe('agentController - 当前歌曲喜欢 / 隐藏 / 加入歌单', () => {
  it('current like / unlike 只操作正在播放歌曲，重复调用幂等', async () => {
    const song = makeSong()
    usePlayerStore.setState({ currentSong: song, isPlaying: true })

    const liked = okData(await executeAgentCommand({ command: 'current_like' }))
    expect(liked.liked).toBe(true)
    expect(liked.changed).toBe(true)
    expect((liked.song as Record<string, unknown>).song_id).toBe('song-1')
    expect(JSON.stringify(liked)).not.toContain('/music/secret')
    expect(useLibraryStore.getState().likedPaths.has(song.path)).toBe(true)
    expect(mockApi.toggleLike).toHaveBeenCalledTimes(1)
    expect(mockApi.toggleLike).toHaveBeenCalledWith(song.path, true)

    const again = okData(await executeAgentCommand({ command: 'current_like' }))
    expect(again.liked).toBe(true)
    expect(again.changed).toBe(false)
    expect(mockApi.toggleLike).toHaveBeenCalledTimes(1)

    const unliked = okData(await executeAgentCommand({ command: 'current_unlike' }))
    expect(unliked.liked).toBe(false)
    expect(unliked.changed).toBe(true)
    expect(useLibraryStore.getState().likedPaths.has(song.path)).toBe(false)
    expect(mockApi.toggleLike).toHaveBeenLastCalledWith(song.path, false)

    const untouched = okData(await executeAgentCommand({ command: 'current_unlike' }))
    expect(untouched.changed).toBe(false)
    expect(mockApi.toggleLike).toHaveBeenCalledTimes(2)
  })

  it('current like 失败时明确报错并保持状态不变', async () => {
    const song = makeSong()
    usePlayerStore.setState({ currentSong: song, isPlaying: false })
    mockApi.toggleLike.mockRejectedValueOnce(new Error('网络错误'))

    expect(errorCode(await executeAgentCommand({ command: 'current_like' }))).toBe('ACTION_FAILED')
    expect(useLibraryStore.getState().likedPaths.has(song.path)).toBe(false)
  })

  it('current hide / unhide 只改软件内隐藏状态，并可通过喜欢自动恢复', async () => {
    const song = makeSong()
    usePlayerStore.setState({ currentSong: song, isPlaying: true })

    const hidden = okData(await executeAgentCommand({ command: 'current_hide' }))
    expect(hidden.hidden).toBe(true)
    expect(hidden.changed).toBe(true)
    expect(useLibraryStore.getState().hiddenPaths.has(song.path)).toBe(true)
    expect(mockApi.hideSong).toHaveBeenCalledWith(song.path)
    expect(JSON.stringify(hidden)).not.toContain('/music/secret')

    const repeated = okData(await executeAgentCommand({ command: 'current_hide' }))
    expect(repeated.changed).toBe(false)
    expect(mockApi.hideSong).toHaveBeenCalledTimes(1)

    const shown = okData(await executeAgentCommand({ command: 'current_unhide' }))
    expect(shown.hidden).toBe(false)
    expect(shown.changed).toBe(true)
    expect(useLibraryStore.getState().hiddenPaths.has(song.path)).toBe(false)
    expect(mockApi.unhideSong).toHaveBeenCalledWith(song.path)

    // 隐藏后再喜欢：与界面一致，自动恢复显示并记录 restored_from_hidden
    useLibraryStore.setState({ hiddenPaths: new Set([song.path]) })
    const liked = okData(await executeAgentCommand({ command: 'current_like' }))
    expect(liked.liked).toBe(true)
    expect(liked.hidden).toBe(false)
    expect(liked.restored_from_hidden).toBe(true)
    expect(mockApi.unhideSong).toHaveBeenLastCalledWith(song.path)
  })

  it('current 命令没有正在播放歌曲时返回 NO_CURRENT_SONG', async () => {
    for (const command of ['current_like', 'current_unlike', 'current_hide', 'current_unhide']) {
      expect(errorCode(await executeAgentCommand({ command }))).toBe('NO_CURRENT_SONG')
    }
    expect(
      errorCode(await executeAgentCommand({ command: 'current_add_to_playlist', playlist: '通勤' }))
    ).toBe('NO_CURRENT_SONG')
  })

  it('current add 按名称或 ID 加入已有歌单，处理重复 / 歧义 / 找不到 / 我喜欢', async () => {
    const song = makeSong()
    usePlayerStore.setState({ currentSong: song, isPlaying: true })
    const commute = makePlaylist({ id: 'pl-1', name: '通勤' })
    const picks = makePlaylist({ id: 'pl-2', name: '通勤精选' })
    mockApi.getPlaylists.mockResolvedValue([commute, picks])
    mockApi.addSongsToPlaylist.mockResolvedValue(1)

    const added = okData(
      await executeAgentCommand({ command: 'current_add_to_playlist', playlist: '通勤' })
    )
    expect(added.playlist_id).toBe('pl-1')
    expect(added.playlist_name).toBe('通勤')
    expect(added.added).toBe(1)
    expect(added.already_in_playlist).toBe(false)
    expect(mockApi.addSongsToPlaylist).toHaveBeenCalledWith('pl-1', [song.path])

    // 按歌单 ID 指定，重复加入由后端返回 0
    mockApi.addSongsToPlaylist.mockResolvedValue(0)
    const duplicate = okData(
      await executeAgentCommand({ command: 'current_add_to_playlist', playlist: 'pl-2' })
    )
    expect(duplicate.playlist_id).toBe('pl-2')
    expect(duplicate.added).toBe(0)
    expect(duplicate.already_in_playlist).toBe(true)

    expect(
      errorCode(
        await executeAgentCommand({ command: 'current_add_to_playlist', playlist: '不存在' })
      )
    ).toBe('NOT_FOUND')
    expect(
      errorCode(
        await executeAgentCommand({ command: 'current_add_to_playlist', playlist: '完全不存在' })
      )
    ).toBe('NOT_FOUND')
    // 精确名称优先于子串：同名唯一命中 pl-2
    const exact = okData(
      await executeAgentCommand({ command: 'current_add_to_playlist', playlist: '通勤精选' })
    )
    expect(exact.playlist_id).toBe('pl-2')

    // 子串同时命中多个歌单
    mockApi.getPlaylists.mockResolvedValue([
      makePlaylist({ id: 'pl-3', name: '夜跑精选' }),
      makePlaylist({ id: 'pl-4', name: '驾车精选' }),
    ])
    expect(
      errorCode(await executeAgentCommand({ command: 'current_add_to_playlist', playlist: '精选' }))
    ).toBe('AMBIGUOUS')

    // 「我喜欢」必须走 current like，而不是加入虚拟歌单
    for (const playlist of ['我喜欢', '我喜欢的音乐', 'liked']) {
      expect(
        errorCode(await executeAgentCommand({ command: 'current_add_to_playlist', playlist }))
      ).toBe('INVALID_ARGUMENT')
    }
    expect(errorCode(await executeAgentCommand({ command: 'current_add_to_playlist' }))).toBe(
      'INVALID_ARGUMENT'
    )
  })

  it('current add 成功时把隐藏歌曲自动恢复显示', async () => {
    const song = makeSong()
    usePlayerStore.setState({ currentSong: song, isPlaying: true })
    useLibraryStore.setState({ hiddenPaths: new Set([song.path]) })
    mockApi.getPlaylists.mockResolvedValue([makePlaylist({ id: 'pl-1', name: '通勤' })])
    mockApi.addSongsToPlaylist.mockResolvedValue(1)
    mockApi.unhideSongsBatch.mockResolvedValue(1)

    const added = okData(
      await executeAgentCommand({ command: 'current_add_to_playlist', playlist: 'pl-1' })
    )
    expect(added.restored_from_hidden).toBe(true)
    expect(added.hidden).toBe(false)
    expect(mockApi.unhideSongsBatch).toHaveBeenCalledWith([song.path])
    expect(useLibraryStore.getState().hiddenPaths.has(song.path)).toBe(false)
  })
})

describe('api mock sanity', () => {
  it('exposes mocked agent respond', () => {
    expect(typeof agentApi.agentControlRespond).toBe('function')
  })
})
