import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import {
  createSonnerMock,
  createTauriCoreMock,
  setTauriInternalsEnabled,
} from '../../test/tauriMocks'
import type { Song } from '../../types'
import { InvokeTimeoutError } from '../../api/modules/types'
import { toast } from 'sonner'
import { EDITION_PROFILE } from '@edition-profile'

// 极简入口（Aura）不请求主界面专用的格式能力表与歌手封面映射。
const HAS_MAIN_INTERFACE = EDITION_PROFILE.capabilities.mainInterface
const itMainInterface = HAS_MAIN_INTERFACE ? it : it.skip
const itWithoutMainInterface = HAS_MAIN_INTERFACE ? it.skip : it

// mock 底层 invoke，使 invokeApi 在 jsdom 环境下可被追踪
vi.mock('@tauri-apps/api/core', () => createTauriCoreMock())

vi.mock('sonner', () => createSonnerMock())

vi.mock('../../utils/artistAvatarCache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/artistAvatarCache')>()
  return {
    ...actual,
    clearArtistAvatarCache: vi.fn(actual.clearArtistAvatarCache),
  }
})

const createMockSong = (overrides?: Partial<Song>): Song => ({
  id: 'test-id-1',
  title: 'Test Song',
  artist: 'Test Artist',
  album: 'Test Album',
  duration: 180,
  path: '/music/test.mp3',
  created_at: '2024-01-01T00:00:00.000Z',
  ...overrides,
})

describe('libraryStore', () => {
  beforeEach(async () => {
    vi.resetModules()
    // 与 src/api/index.ts 的检测方式保持一致（__TAURI_INTERNALS__）
    setTauriInternalsEnabled(true)
  })

  afterEach(() => {
    setTauriInternalsEnabled(false)
    vi.restoreAllMocks()
  })

  describe('初始状态', () => {
    it('应该有正确的初始状态', async () => {
      const { useLibraryStore } = await import('../libraryStore')
      const state = useLibraryStore.getState()
      expect(state.songs).toEqual([])
      expect(state.likedPaths).toBeInstanceOf(Set)
      expect(state.likedPaths.size).toBe(0)
      expect(state.hiddenPaths).toBeInstanceOf(Set)
      expect(state.hiddenPaths.size).toBe(0)
      expect(state.hiddenPathsLoaded).toBe(false)
      // 初始即为加载中（App 启动即 fetchSongs），避免首帧闪现空状态
      expect(state.isLoading).toBe(true)
    })
  })

  describe('状态更新', () => {
    it('应该能够设置 songs', async () => {
      const { useLibraryStore } = await import('../libraryStore')
      const mockSongs = [createMockSong({ id: '1' }), createMockSong({ id: '2' })]

      useLibraryStore.setState({ songs: mockSongs })

      expect(useLibraryStore.getState().songs).toEqual(mockSongs)
    })

    it('应该能够设置 likedPaths', async () => {
      const { useLibraryStore } = await import('../libraryStore')
      const paths = new Set(['/music/song1.mp3', '/music/song2.mp3'])

      useLibraryStore.setState({ likedPaths: paths })

      expect(useLibraryStore.getState().likedPaths).toEqual(paths)
    })

    it('应该能够设置 hiddenPaths', async () => {
      const { useLibraryStore } = await import('../libraryStore')
      const paths = new Set(['/music/hidden1.mp3', '/music/hidden2.mp3'])

      useLibraryStore.setState({ hiddenPaths: paths })

      expect(useLibraryStore.getState().hiddenPaths).toEqual(paths)
    })

    it('曲库与隐藏列表变化时同步专辑代表封面路径', async () => {
      const { useLibraryStore } = await import('../libraryStore')
      const { getAlbumCoverPath } = await import('../../utils/albumCoverCache')
      const { albumKeyOfSong } = await import('../../utils/albums')
      const songA = createMockSong({
        id: '1',
        path: '/music/album/a1.mp3',
        album: '共享专辑',
        artist: '歌手',
      })
      const songB = createMockSong({
        id: '2',
        path: '/music/album/a2.mp3',
        album: '共享专辑',
        artist: '歌手',
      })
      const albumKey = albumKeyOfSong(songA)

      useLibraryStore.setState({ songs: [songA, songB], hiddenPaths: new Set() })
      expect(getAlbumCoverPath(albumKey)).toBe(songA.path)

      useLibraryStore.setState({ hiddenPaths: new Set([songA.path]) })
      expect(getAlbumCoverPath(albumKey)).toBe(songB.path)

      useLibraryStore.setState({ hiddenPaths: new Set(), songs: [songB, songA] })
      expect(getAlbumCoverPath(albumKey)).toBe(songB.path)
    })

    it('fetchHiddenPaths 空结果也标记 hiddenPathsLoaded=true（S5-16）', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      vi.mocked(invoke).mockImplementation(async (cmd: string) => {
        if (cmd === 'get_hidden_paths') return { success: true, data: [] } as never
        return { success: true, data: null } as never
      })
      const { useLibraryStore } = await import('../libraryStore')

      await useLibraryStore.getState().fetchHiddenPaths()

      expect(useLibraryStore.getState().hiddenPaths.size).toBe(0)
      expect(useLibraryStore.getState().hiddenPathsLoaded).toBe(true)
    })

    it('fetchHiddenPaths 失败时不标记已加载，保留后续重试机会（S5-16）', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      vi.mocked(invoke).mockRejectedValueOnce(new Error('ipc down'))
      const { useLibraryStore } = await import('../libraryStore')

      await useLibraryStore.getState().fetchHiddenPaths()

      expect(useLibraryStore.getState().hiddenPathsLoaded).toBe(false)
    })

    it('初始 supportedFormats 使用支持 OGA/Opus/NCM 的标准兜底集合', async () => {
      const { useLibraryStore } = await import('../libraryStore')
      const supported = useLibraryStore.getState().supportedFormats

      expect(supported.has('oga')).toBe(true)
      expect(supported.has('opus')).toBe(true)
      expect(supported.has('ncm')).toBe(true)
      expect(supported.has('wma')).toBe(false)
    })

    itMainInterface('fetchSupportedFormats 同步后端能力并规范化扩展名', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      vi.mocked(invoke).mockImplementation(async (cmd: string) => {
        if (cmd === 'get_audio_format_capabilities') {
          return {
            success: true,
            data: {
              supported_extensions: [
                'mp3',
                'oga',
                '.WMA',
                'APE',
                'TAK',
                'MPC',
                'wv',
                'tta',
                'mp3',
                '',
              ],
              pro_formats: true,
            },
          } as never
        }
        return { success: true, data: null } as never
      })
      const { useLibraryStore } = await import('../libraryStore')

      await useLibraryStore.getState().fetchSupportedFormats()

      const supported = useLibraryStore.getState().supportedFormats
      expect(supported.has('wma')).toBe(true)
      expect(supported.has('ape')).toBe(true)
      expect(supported.has('tak')).toBe(true)
      expect(supported.has('mpc')).toBe(true)
      expect(supported.has('wv')).toBe(true)
      expect(supported.has('tta')).toBe(true)
      expect(supported.has('oga')).toBe(true)
      expect(supported.has('')).toBe(false)
    })

    itMainInterface('能力查询失败时保留静态兜底集合且不弹错', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      vi.mocked(invoke).mockRejectedValueOnce(new Error('ipc down'))
      const { useLibraryStore } = await import('../libraryStore')

      await useLibraryStore.getState().fetchSupportedFormats()

      const supported = useLibraryStore.getState().supportedFormats
      expect(supported.has('mp3')).toBe(true)
      expect(supported.has('oga')).toBe(true)
      expect(supported.has('wma')).toBe(false)
      expect(vi.mocked(toast.error)).not.toHaveBeenCalled()
    })

    itWithoutMainInterface('极简入口不请求格式能力与歌手封面映射，保留静态兜底', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      const invokeMock = vi.mocked(invoke)
      invokeMock.mockResolvedValue({ success: true, data: null } as never)

      const { useLibraryStore } = await import('../libraryStore')
      await useLibraryStore.getState().fetchSupportedFormats()
      await useLibraryStore.getState().fetchArtistCovers()

      expect(invokeMock).not.toHaveBeenCalled()
      const state = useLibraryStore.getState()
      expect(state.supportedFormats.has('oga')).toBe(true)
      expect(state.supportedFormats.has('wma')).toBe(false)
      expect(state.artistCovers).toEqual({})
    })

    it('应该能够设置 isLoading', async () => {
      const { useLibraryStore } = await import('../libraryStore')

      useLibraryStore.setState({ isLoading: true })
      expect(useLibraryStore.getState().isLoading).toBe(true)

      useLibraryStore.setState({ isLoading: false })
      expect(useLibraryStore.getState().isLoading).toBe(false)
    })
  })

  describe('Set 操作', () => {
    it('likedPaths 应该支持添加和删除', async () => {
      const { useLibraryStore } = await import('../libraryStore')
      const path = '/music/test.mp3'

      const newSet = new Set<string>()
      newSet.add(path)
      useLibraryStore.setState({ likedPaths: newSet })

      expect(useLibraryStore.getState().likedPaths.has(path)).toBe(true)

      newSet.delete(path)
      useLibraryStore.setState({ likedPaths: new Set(newSet) })

      expect(useLibraryStore.getState().likedPaths.has(path)).toBe(false)
    })

    it('hiddenPaths 应该支持添加和删除', async () => {
      const { useLibraryStore } = await import('../libraryStore')
      const path = '/music/test.mp3'

      const newSet = new Set<string>()
      newSet.add(path)
      useLibraryStore.setState({ hiddenPaths: newSet })

      expect(useLibraryStore.getState().hiddenPaths.has(path)).toBe(true)

      newSet.delete(path)
      useLibraryStore.setState({ hiddenPaths: new Set(newSet) })

      expect(useLibraryStore.getState().hiddenPaths.has(path)).toBe(false)
    })
  })

  describe('toggleLike 对隐藏歌曲的处理', () => {
    it('对隐藏歌曲点喜欢应同时取消隐藏（否则「我喜欢」列表过滤后看不到）', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      const invokeMock = vi.mocked(invoke)
      const calls: string[] = []
      invokeMock.mockImplementation(async (cmd: string) => {
        calls.push(cmd)
        return { success: true, data: null } as never
      })

      const { useLibraryStore } = await import('../libraryStore')
      const path = '/music/hidden-like.mp3'
      useLibraryStore.setState({ hiddenPaths: new Set([path]) })

      await useLibraryStore.getState().toggleLike(path, true)

      expect(calls).toContain('unhide_song')
      expect(useLibraryStore.getState().hiddenPaths.has(path)).toBe(false)
      expect(useLibraryStore.getState().likedPaths.has(path)).toBe(true)
    })

    it('对未隐藏歌曲点喜欢不应触发取消隐藏', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      const invokeMock = vi.mocked(invoke)
      const calls: string[] = []
      invokeMock.mockImplementation(async (cmd: string) => {
        calls.push(cmd)
        return { success: true, data: null } as never
      })

      const { useLibraryStore } = await import('../libraryStore')
      const path = '/music/visible.mp3'
      useLibraryStore.setState({ hiddenPaths: new Set() })

      await useLibraryStore.getState().toggleLike(path, true)

      expect(calls).not.toContain('unhide_song')
      expect(useLibraryStore.getState().likedPaths.has(path)).toBe(true)
    })
  })

  describe('隐藏歌曲被喜欢自动恢复显示', () => {
    it('批量喜欢隐藏歌曲时同时取消隐藏并更新 hiddenPaths', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      const invokeMock = vi.mocked(invoke)
      const calls: Array<{ cmd: string; args?: unknown }> = []
      invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
        calls.push({ cmd, args })
        return { success: true, data: null } as never
      })

      const { useLibraryStore } = await import('../libraryStore')
      const hiddenA = '/music/hidden-a.mp3'
      const visibleB = '/music/visible-b.mp3'
      useLibraryStore.setState({
        hiddenPaths: new Set([hiddenA]),
        likedPaths: new Set(),
      })

      await useLibraryStore.getState().batchToggleLike([hiddenA, visibleB], true, {
        silent: true,
      })

      expect(calls.filter((c) => c.cmd === 'unhide_songs_batch')).toHaveLength(1)
      expect(calls.find((c) => c.cmd === 'unhide_songs_batch')?.args).toEqual({
        paths: [hiddenA],
      })
      expect(useLibraryStore.getState().hiddenPaths.has(hiddenA)).toBe(false)
      expect(useLibraryStore.getState().likedPaths.has(hiddenA)).toBe(true)
      expect(useLibraryStore.getState().likedPaths.has(visibleB)).toBe(true)
    })

    it('unhidePathsSilently 只恢复隐藏路径，未隐藏路径不触发请求', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      const invokeMock = vi.mocked(invoke)
      invokeMock.mockClear()
      invokeMock.mockImplementation(async () => ({ success: true, data: 1 }) as never)

      const { useLibraryStore } = await import('../libraryStore')
      const hidden = '/music/hidden-playlist.mp3'
      useLibraryStore.setState({ hiddenPaths: new Set([hidden]) })

      const restored = await useLibraryStore
        .getState()
        .unhidePathsSilently([hidden, '/music/visible.mp3'])

      expect(restored).toBe(1)
      expect(invokeMock).toHaveBeenCalledWith('unhide_songs_batch', {
        paths: [hidden],
      })
      expect(useLibraryStore.getState().hiddenPaths.has(hidden)).toBe(false)
    })
  })

  describe('per-path 串行化并发保护', () => {
    it('同一 path 连续 toggleLike 应串行切换（非竞态）', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      const invokeMock = vi.mocked(invoke)
      const likedArgs: boolean[] = []
      invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
        if (cmd === 'toggle_like') {
          likedArgs.push((args as { liked: boolean } | undefined)?.liked as boolean)
        }
        // invokeApi 要求 data !== undefined，返回 null 通过校验
        return { success: true, data: null } as never
      })

      const { useLibraryStore } = await import('../libraryStore')
      const { toggleLike } = useLibraryStore.getState()
      const path = '/music/concurrent-test.mp3'

      // 并发发起 3 次同 path toggleLike
      await Promise.all([toggleLike(path), toggleLike(path), toggleLike(path)])

      // 串行执行：每次基于前一次结果切换 → true → false → true
      // 若无串行化（竞态）：3 次都基于初始 false，全为 true
      expect(likedArgs).toEqual([true, false, true])
    })

    it('不同 path 的 toggleLike 应并行执行（互不阻塞）', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      const invokeMock = vi.mocked(invoke)
      let activeCount = 0
      let maxActive = 0
      invokeMock.mockImplementation(async (cmd: string) => {
        if (cmd === 'toggle_like') {
          activeCount++
          maxActive = Math.max(maxActive, activeCount)
          // 让出微任务，让其他 toggle_like 有机会并发进入
          await Promise.resolve()
          await Promise.resolve()
          activeCount--
        }
        return { success: true, data: null } as never
      })

      const { useLibraryStore } = await import('../libraryStore')
      const { toggleLike } = useLibraryStore.getState()

      // 不同 path 并发，应同时进入（maxActive > 1）
      await Promise.all([
        toggleLike('/music/a.mp3'),
        toggleLike('/music/b.mp3'),
        toggleLike('/music/c.mp3'),
      ])

      expect(maxActive).toBeGreaterThan(1)
    })

    it('同一 path 连续 toggleHidden 应串行切换（非竞态）', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      const invokeMock = vi.mocked(invoke)
      const hiddenCmds: string[] = []
      invokeMock.mockImplementation(async (cmd: string) => {
        if (cmd === 'hide_song' || cmd === 'unhide_song') {
          hiddenCmds.push(cmd)
        }
        return { success: true, data: null } as never
      })

      const { useLibraryStore } = await import('../libraryStore')
      const { toggleHidden } = useLibraryStore.getState()
      const path = '/music/concurrent-hidden-test.mp3'

      // 并发发起 3 次同 path toggleHidden
      await Promise.all([toggleHidden(path), toggleHidden(path), toggleHidden(path)])

      // 串行执行：每次基于前一次结果切换 → hide → unhide → hide
      // 若无串行化（竞态）：3 次都基于初始 false，全为 hide
      expect(hiddenCmds).toEqual(['hide_song', 'unhide_song', 'hide_song'])
    })

    it('toggleHidden 同 path 并发时 hide/unhide 不并发（mutex 串行）', async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      const invokeMock = vi.mocked(invoke)
      let activeCount = 0
      let maxActive = 0
      invokeMock.mockImplementation(async (cmd: string) => {
        if (cmd === 'hide_song' || cmd === 'unhide_song') {
          activeCount++
          maxActive = Math.max(maxActive, activeCount)
          await Promise.resolve()
          await Promise.resolve()
          activeCount--
        }
        return { success: true, data: null } as never
      })

      const { useLibraryStore } = await import('../libraryStore')
      const { toggleHidden } = useLibraryStore.getState()

      // 同 path 并发：应串行（maxActive === 1）
      await Promise.all([toggleHidden('/music/x.mp3'), toggleHidden('/music/x.mp3')])

      expect(maxActive).toBe(1)
    })
  })
})

describe('libraryStore · 播放次数', () => {
  beforeEach(() => {
    vi.resetModules()
    setTauriInternalsEnabled(true)
  })

  afterEach(() => {
    setTauriInternalsEnabled(false)
    vi.restoreAllMocks()
  })

  it('fetchPlayCounts 一次性拉取并过滤 0；incrementPlayCount 只改内存计数', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    invokeMock.mockResolvedValue({
      success: true,
      data: { '/music/a.mp3': 2, '/music/zero.mp3': 0, '/music/b.mp3': 5 },
    } as never)

    const { useLibraryStore } = await import('../libraryStore')
    await useLibraryStore.getState().fetchPlayCounts()

    expect(invokeMock).toHaveBeenCalledWith('get_play_counts')
    expect(useLibraryStore.getState().playCounts.get('/music/a.mp3')).toBe(2)
    expect(useLibraryStore.getState().playCounts.get('/music/b.mp3')).toBe(5)
    expect(useLibraryStore.getState().playCounts.has('/music/zero.mp3')).toBe(false)

    invokeMock.mockClear()
    useLibraryStore.getState().incrementPlayCount('/music/a.mp3')
    expect(useLibraryStore.getState().playCounts.get('/music/a.mp3')).toBe(3)
    // 本地 +1 不触发后端请求
    expect(invokeMock).not.toHaveBeenCalled()
  })
})

describe('libraryStore · 歌手自定义封面', () => {
  beforeEach(() => {
    vi.resetModules()
    setTauriInternalsEnabled(true)
  })

  afterEach(() => {
    setTauriInternalsEnabled(false)
    vi.restoreAllMocks()
  })

  itMainInterface('fetchArtistCovers 拉取映射，失败时静默保留旧值', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    invokeMock.mockResolvedValueOnce({
      success: true,
      data: { 周杰伦: '/music/a.mp3' },
    } as never)

    const { useLibraryStore } = await import('../libraryStore')
    await useLibraryStore.getState().fetchArtistCovers()
    expect(invokeMock).toHaveBeenCalledWith('get_artist_covers')
    expect(useLibraryStore.getState().artistCovers).toEqual({ 周杰伦: '/music/a.mp3' })

    invokeMock.mockRejectedValueOnce(new Error('offline'))
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await useLibraryStore.getState().fetchArtistCovers()
    expect(useLibraryStore.getState().artistCovers).toEqual({ 周杰伦: '/music/a.mp3' })
    errSpy.mockRestore()
  })

  it('setArtistCover 乐观更新并归一化 key，传 null 时删除映射', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    invokeMock.mockResolvedValue({ success: true, data: null } as never)

    const { useLibraryStore } = await import('../libraryStore')
    await useLibraryStore.getState().setArtistCover('  周杰伦 ', '/music/b.mp3')
    expect(invokeMock).toHaveBeenCalledWith('set_artist_cover', {
      artistKey: '周杰伦',
      songPath: '/music/b.mp3',
    })
    expect(useLibraryStore.getState().artistCovers).toEqual({ 周杰伦: '/music/b.mp3' })

    await useLibraryStore.getState().setArtistCover('周杰伦', null)
    expect(useLibraryStore.getState().artistCovers).toEqual({})
  })

  it('setArtistCover 保存失败只回滚本次歌手的键', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    invokeMock.mockRejectedValueOnce(new Error('disk full'))

    const { useLibraryStore } = await import('../libraryStore')
    useLibraryStore.setState({ artistCovers: { 周杰伦: '/music/a.mp3', 王嘉尔: '/music/w.mp3' } })

    await expect(
      useLibraryStore.getState().setArtistCover('周杰伦', '/music/b.mp3')
    ).rejects.toThrow('disk full')
    expect(useLibraryStore.getState().artistCovers).toEqual({
      周杰伦: '/music/a.mp3',
      王嘉尔: '/music/w.mp3',
    })
  })
})

describe('libraryStore · 刷新按钮重新扫描本地文件夹', () => {
  beforeEach(() => {
    vi.resetModules()
    setTauriInternalsEnabled(true)
  })

  afterEach(() => {
    setTauriInternalsEnabled(false)
    vi.restoreAllMocks()
  })

  it('refreshAll 先调用 scan_folder 扫主音乐文件夹，再拉取曲库并提示新增/更新/封面/歌词数量', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const { toast } = await import('sonner')
    const invokeMock = vi.mocked(invoke)
    const before = createMockSong({ id: 'old', path: '/music/old.mp3', title: 'Old' })
    const updated = createMockSong({ id: 'old', path: '/music/old.mp3', title: 'Old Updated' })
    const added = createMockSong({ id: 'new', path: '/music/new.mp3', title: 'New' })

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_primary_music_folder') return { success: true, data: '/music' } as never
      if (cmd === 'scan_folder') {
        return {
          success: true,
          data: {
            normal: 2,
            encrypted: 0,
            skipped: 5,
            metadata_errors: 0,
            saved: 2,
            save_failed: 0,
            covers: 2,
            lyrics: 1,
            artist_avatars_changed: false,
            changed_cover_paths: ['/music/new.mp3'],
          },
        } as never
      }
      if (cmd === 'get_songs') return { success: true, data: [updated, added] } as never
      if (cmd === 'get_liked_paths' || cmd === 'get_hidden_paths') {
        return { success: true, data: [] } as never
      }
      if (cmd === 'get_play_counts' || cmd === 'get_play_last_played') {
        return { success: true, data: {} } as never
      }
      if (cmd === 'get_artist_covers') return { success: true, data: {} } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const { clearArtistAvatarCache } = await import('../../utils/artistAvatarCache')
    vi.mocked(clearArtistAvatarCache).mockClear()
    useLibraryStore.setState({ songs: [before], isLoading: false })

    await useLibraryStore.getState().refreshAll()

    expect(clearArtistAvatarCache).not.toHaveBeenCalled()
    expect(invokeMock).toHaveBeenCalledWith('scan_folder', { path: '/music' })
    expect(useLibraryStore.getState().songs.map((song) => song.title)).toEqual([
      'Old Updated',
      'New',
    ])
    expect(useLibraryStore.getState().hiddenPathsLoaded).toBe(true)
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith(
      '已刷新本地曲库',
      expect.objectContaining({
        description: '新增 1 首歌曲 · 更新 1 首歌曲 · 封面 2 张 · 歌词 1 份 · 曲库共 2 首',
      })
    )
  })

  it('refreshSongPaths 只刷新传入路径（去重），并提示对应界面刷新数量', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const { toast } = await import('sonner')
    const invokeMock = vi.mocked(invoke)
    const before = createMockSong({ id: '1', path: '/music/a.mp3', title: 'A' })
    const updated = createMockSong({ id: '1', path: '/music/a.mp3', title: 'A Refreshed' })

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'refresh_songs_metadata') {
        return {
          success: true,
          data: {
            requested: 2,
            refreshed: 2,
            failed: 0,
            covers: 1,
            lyrics: 1,
            external_covers_changed: false,
            artist_avatars_changed: false,
          },
        } as never
      }
      if (cmd === 'get_songs') return { success: true, data: [updated] } as never
      if (cmd === 'get_artist_covers') return { success: true, data: {} } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const { clearArtistAvatarCache } = await import('../../utils/artistAvatarCache')
    vi.mocked(clearArtistAvatarCache).mockClear()
    useLibraryStore.setState({ songs: [before], isLoading: false })

    await useLibraryStore
      .getState()
      .refreshSongPaths(['/music/a.mp3', '/music/a.mp3', '/music/b.mp3'], {
        zh: '「我喜欢」',
        en: 'Liked Songs',
      })

    expect(clearArtistAvatarCache).not.toHaveBeenCalled()
    expect(invokeMock).toHaveBeenCalledWith('refresh_songs_metadata', {
      paths: ['/music/a.mp3', '/music/b.mp3'],
    })
    expect(invokeMock).not.toHaveBeenCalledWith('scan_folder', expect.anything())
    expect(useLibraryStore.getState().songs.map((song) => song.title)).toEqual(['A Refreshed'])
    expect(useLibraryStore.getState().isRefreshing).toBe(false)
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith(
      '已刷新「我喜欢」',
      expect.objectContaining({
        description: '刷新 2 首歌曲 · 封面 1 张 · 歌词 1 份',
      })
    )
  })

  it('refreshSongPaths 精确失效刷新/删除/迁移路径的封面缓存，保留未受影响歌曲缓存', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const songA = createMockSong({ id: '1', path: '/music/a.mp3', title: 'A' })
    const songB = createMockSong({ id: '2', path: '/music/b.mp3', title: 'B' })
    const oldSong = createMockSong({ id: '3', path: '/music/old-c.mp3', title: 'C' })
    const refreshedA = createMockSong({ id: '1', path: '/music/a.mp3', title: 'A Refreshed' })
    const migratedSong = createMockSong({ id: '4', path: '/music/new-d.mp3', title: 'D' })

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'refresh_songs_metadata') {
        return {
          success: true,
          data: {
            requested: 1,
            refreshed: 1,
            failed: 0,
            covers: 1,
            lyrics: 1,
            external_covers_changed: false,
            artist_avatars_changed: false,
          },
        } as never
      }
      if (cmd === 'get_songs') {
        return { success: true, data: [refreshedA, songB, migratedSong] } as never
      }
      if (cmd === 'get_artist_covers') return { success: true, data: {} } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const { setCachedCover, getCachedCover } = await import('../../hooks/useSongCover')
    useLibraryStore.setState({ songs: [songA, songB, oldSong], isLoading: false })
    setCachedCover('/music/a.mp3', 'small', 'old-a')
    setCachedCover('/music/b.mp3', 'small', 'cover-b')
    setCachedCover('/music/old-c.mp3', 'small', 'old-c')
    setCachedCover('/music/new-d.mp3', 'small', 'stale-d')

    await useLibraryStore.getState().refreshSongPaths(['/music/a.mp3'], {
      zh: '「测试」',
      en: 'Test',
    })

    // 刷新路径（封面更新）与删除/迁移路径失效；未参与刷新的歌曲封面缓存保留
    expect(getCachedCover('/music/a.mp3', 'small')).toBeUndefined()
    expect(getCachedCover('/music/old-c.mp3', 'small')).toBeUndefined()
    expect(getCachedCover('/music/new-d.mp3', 'small')).toBeUndefined()
    expect(getCachedCover('/music/b.mp3', 'small')).toBe('cover-b')
  })

  it('refreshSongPaths 后端全库同步改到其他歌曲封面时清空全部封面缓存', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const songA = createMockSong({ id: '1', path: '/music/a.mp3', title: 'A' })
    const songB = createMockSong({ id: '2', path: '/music/b.mp3', title: 'B' })
    const refreshedA = createMockSong({ id: '1', path: '/music/a.mp3', title: 'A Refreshed' })

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'refresh_songs_metadata') {
        return {
          success: true,
          data: {
            requested: 1,
            refreshed: 1,
            failed: 0,
            covers: 1,
            lyrics: 1,
            external_covers_changed: true,
            artist_avatars_changed: false,
          },
        } as never
      }
      if (cmd === 'get_songs') {
        return { success: true, data: [refreshedA, songB] } as never
      }
      if (cmd === 'get_artist_covers') return { success: true, data: {} } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const { setCachedCover, getCachedCover } = await import('../../hooks/useSongCover')
    useLibraryStore.setState({ songs: [songA, songB], isLoading: false })
    setCachedCover('/music/a.mp3', 'small', 'old-a')
    setCachedCover('/music/b.mp3', 'small', 'cover-b')

    await useLibraryStore.getState().refreshSongPaths(['/music/a.mp3'], {
      zh: '「测试」',
      en: 'Test',
    })

    // 未参与本次刷新、但后端资料目录全库同步可能改到封面的其他歌曲也必须失效
    expect(getCachedCover('/music/a.mp3', 'small')).toBeUndefined()
    expect(getCachedCover('/music/b.mp3', 'small')).toBeUndefined()
  })

  it('refreshSongPaths 刷新同专辑任意歌曲时失效共享专辑代表路径缓存', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const songA = createMockSong({
      id: '1',
      path: '/music/album/a1.mp3',
      album: '共享专辑',
      artist: '歌手',
    })
    const songB = createMockSong({
      id: '2',
      path: '/music/album/a2.mp3',
      album: '共享专辑',
      artist: '歌手',
    })

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'refresh_songs_metadata') {
        return {
          success: true,
          data: {
            requested: 1,
            refreshed: 1,
            failed: 0,
            covers: 1,
            lyrics: 1,
            external_covers_changed: false,
            artist_avatars_changed: false,
          },
        } as never
      }
      if (cmd === 'get_songs') {
        return { success: true, data: [songA, songB] } as never
      }
      if (cmd === 'get_artist_covers') return { success: true, data: {} } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const { setCachedCover, getCachedCover } = await import('../../hooks/useSongCover')
    const { albumKeyOfSong } = await import('../../utils/albums')
    const { resolveAlbumCoverPath, getAlbumCoverPath } = await import('../../utils/albumCoverCache')
    const albumKey = albumKeyOfSong(songA)
    const canonicalPath = resolveAlbumCoverPath(albumKey, songA.path)
    expect(canonicalPath).toBe(songA.path)
    setCachedCover(canonicalPath, 'small', 'old-shared-cover')
    useLibraryStore.setState({ songs: [songA, songB], isLoading: false })

    await useLibraryStore.getState().refreshSongPaths([songB.path], {
      zh: '「测试」',
      en: 'Test',
    })

    // 代表路径仍稳定指向专辑首曲，只清缓存；下一次同专辑歌曲仍读写同一缓存键
    expect(getAlbumCoverPath(albumKey)).toBe(songA.path)
    expect(getCachedCover(songA.path, 'small')).toBeUndefined()
    expect(resolveAlbumCoverPath(albumKey, songB.path)).toBe(songA.path)
  })

  it('refreshSongPaths 空列表时不调用后端刷新，并提示没有可刷新的歌曲', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const { toast } = await import('sonner')
    const invokeMock = vi.mocked(invoke)
    invokeMock.mockClear()

    const { useLibraryStore } = await import('../libraryStore')
    useLibraryStore.setState({ isLoading: false })
    await useLibraryStore.getState().refreshSongPaths([], { zh: '「歌单」', en: 'Playlists' })

    expect(invokeMock).not.toHaveBeenCalled()
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith(
      '已刷新「歌单」',
      expect.objectContaining({ description: '当前列表没有可刷新的歌曲' })
    )
  })

  it('没有新增/更新时仍给出封面与歌词数量反馈', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const { toast } = await import('sonner')
    const invokeMock = vi.mocked(invoke)
    const existing = createMockSong({ id: 'old', path: '/music/old.mp3' })
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_primary_music_folder') return { success: true, data: '/music' } as never
      if (cmd === 'scan_folder') {
        return {
          success: true,
          data: {
            normal: 0,
            encrypted: 0,
            skipped: 1,
            metadata_errors: 0,
            saved: 0,
            save_failed: 0,
            covers: 0,
            lyrics: 0,
            artist_avatars_changed: false,
            changed_cover_paths: [],
          },
        } as never
      }
      if (cmd === 'get_songs') return { success: true, data: [existing] } as never
      if (cmd === 'get_liked_paths' || cmd === 'get_hidden_paths') {
        return { success: true, data: [] } as never
      }
      if (cmd === 'get_play_counts' || cmd === 'get_play_last_played') {
        return { success: true, data: {} } as never
      }
      if (cmd === 'get_artist_covers') return { success: true, data: {} } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const { clearCoverCache, setCachedCover, getCachedCover } =
      await import('../../hooks/useSongCover')
    clearCoverCache()
    useLibraryStore.setState({ songs: [existing], isLoading: false })
    setCachedCover(existing.path, 'small', 'cover-existing')
    await useLibraryStore.getState().refreshAll()

    expect(getCachedCover(existing.path, 'small')).toBe('cover-existing')
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith(
      '已刷新本地曲库',
      expect.objectContaining({
        description: '未发现新增或更新 · 封面 0 张 · 歌词 0 份 · 曲库共 1 首',
      })
    )
  })

  it('fetchSongsAfterScan 无封面变化时保留已加载封面，避免扫描完成后闪空重取', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const songA = createMockSong({ id: 'a', path: '/music/a.mp3', album: '专辑 A', artist: '歌手' })
    const songB = createMockSong({ id: 'b', path: '/music/b.mp3', album: '专辑 B', artist: '歌手' })

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_songs') return { success: true, data: [songA, songB] } as never
      if (cmd === 'get_artist_covers') return { success: true, data: {} } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const { clearCoverCache, setCachedCover, getCachedCover } =
      await import('../../hooks/useSongCover')
    clearCoverCache()
    useLibraryStore.setState({ songs: [songA, songB], isLoading: false })
    setCachedCover(songA.path, 'small', 'cover-a')
    setCachedCover(songB.path, 'small', 'cover-b')

    await useLibraryStore.getState().fetchSongsAfterScan({
      normal: 0,
      encrypted: 0,
      skipped: 2,
      metadata_errors: 0,
      saved: 0,
      save_failed: 0,
      covers: 0,
      lyrics: 0,
      artist_avatars_changed: false,
      changed_cover_paths: [],
    })

    expect(getCachedCover(songA.path, 'small')).toBe('cover-a')
    expect(getCachedCover(songB.path, 'small')).toBe('cover-b')
  })

  it('fetchSongsAfterScan 仅在 artist_avatars_changed 为 true 或旧载荷缺失时清空歌手头像缓存', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const song = createMockSong({ id: 'a', path: '/music/a.mp3' })

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_songs') return { success: true, data: [song] } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const { clearArtistAvatarCache } = await import('../../utils/artistAvatarCache')
    const clearAvatarMock = vi.mocked(clearArtistAvatarCache)
    const baseSummary = {
      normal: 0,
      encrypted: 0,
      skipped: 1,
      metadata_errors: 0,
      saved: 0,
      save_failed: 0,
      covers: 0,
      lyrics: 0,
      changed_cover_paths: [],
    }
    useLibraryStore.setState({ songs: [song], isLoading: false })

    clearAvatarMock.mockClear()
    await useLibraryStore
      .getState()
      .fetchSongsAfterScan({ ...baseSummary, artist_avatars_changed: false })
    expect(clearAvatarMock).not.toHaveBeenCalled()

    await useLibraryStore
      .getState()
      .fetchSongsAfterScan({ ...baseSummary, artist_avatars_changed: true })
    expect(clearAvatarMock).toHaveBeenCalledTimes(1)

    // 旧版后端载荷缺少该字段：无法判断头像是否变化，保守清空
    clearAvatarMock.mockClear()
    await useLibraryStore.getState().fetchSongsAfterScan(baseSummary as never)
    expect(clearAvatarMock).toHaveBeenCalledTimes(1)
  })

  it('fetchSongsAfterScan 仅失效 changed_cover_paths 涉及的封面，其他歌曲封面保持缓存', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const songA = createMockSong({ id: 'a', path: '/music/a.mp3', album: '专辑 A', artist: '歌手' })
    const songB = createMockSong({ id: 'b', path: '/music/b.mp3', album: '专辑 B', artist: '歌手' })

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_songs') return { success: true, data: [songA, songB] } as never
      if (cmd === 'get_artist_covers') return { success: true, data: {} } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const { clearCoverCache, setCachedCover, getCachedCover } =
      await import('../../hooks/useSongCover')
    clearCoverCache()
    useLibraryStore.setState({ songs: [songA, songB], isLoading: false })
    setCachedCover(songA.path, 'small', 'cover-a')
    setCachedCover(songB.path, 'small', 'cover-b')

    await useLibraryStore.getState().fetchSongsAfterScan({
      normal: 1,
      encrypted: 0,
      skipped: 1,
      metadata_errors: 0,
      saved: 1,
      save_failed: 0,
      covers: 1,
      lyrics: 0,
      artist_avatars_changed: false,
      changed_cover_paths: [songA.path],
    })

    expect(getCachedCover(songA.path, 'small')).toBeUndefined()
    expect(getCachedCover(songB.path, 'small')).toBe('cover-b')
  })

  it('fetchSongsAfterScan 在封面变化快照未知（null）时回退全量失效，保证封面正确性', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const songA = createMockSong({ id: 'a', path: '/music/a.mp3', album: '专辑 A', artist: '歌手' })
    const songB = createMockSong({ id: 'b', path: '/music/b.mp3', album: '专辑 B', artist: '歌手' })

    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_songs') return { success: true, data: [songA, songB] } as never
      if (cmd === 'get_artist_covers') return { success: true, data: {} } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const { clearCoverCache, setCachedCover, getCachedCover } =
      await import('../../hooks/useSongCover')
    clearCoverCache()
    useLibraryStore.setState({ songs: [songA, songB], isLoading: false })
    setCachedCover(songA.path, 'small', 'cover-a')
    setCachedCover(songB.path, 'small', 'cover-b')

    await useLibraryStore.getState().fetchSongsAfterScan({
      normal: 0,
      encrypted: 0,
      skipped: 2,
      metadata_errors: 0,
      saved: 0,
      save_failed: 0,
      covers: 0,
      lyrics: 0,
      artist_avatars_changed: false,
      changed_cover_paths: null,
    })

    expect(getCachedCover(songA.path, 'small')).toBeUndefined()
    expect(getCachedCover(songB.path, 'small')).toBeUndefined()
  })
})

describe('libraryStore · 多步操作失败补偿与后端一致（#210）', () => {
  beforeEach(() => {
    vi.resetModules()
    setTauriInternalsEnabled(true)
  })

  afterEach(() => {
    setTauriInternalsEnabled(false)
    vi.restoreAllMocks()
  })

  const ok = { success: true, data: null } as never

  it('unhideSong 成功后 toggleLike 失败，补偿 hideSong 成功 → 本地回滚为隐藏、喜欢保持原值', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const calls: Array<{ cmd: string; args?: unknown }> = []
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      calls.push({ cmd, args })
      if (cmd === 'toggle_like') throw new Error('toggle like fail')
      return ok
    })

    const { useLibraryStore } = await import('../libraryStore')
    const path = '/music/comp-like.mp3'
    useLibraryStore.setState({ hiddenPaths: new Set([path]), likedPaths: new Set() })

    await useLibraryStore.getState().toggleLike(path, true)

    // 补偿：hide_song 被反向调用以恢复后端隐藏
    expect(calls.filter((c) => c.cmd === 'hide_song')).toHaveLength(1)
    expect(useLibraryStore.getState().hiddenPaths.has(path)).toBe(true)
    expect(useLibraryStore.getState().likedPaths.has(path)).toBe(false)
  })

  it('补偿 hideSong 也失败 → 重新拉取以后端真实状态为准', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'toggle_like') throw new Error('toggle like fail')
      if (cmd === 'hide_song') throw new Error('comp fail')
      if (cmd === 'get_liked_paths') return { success: true, data: [] } as never
      if (cmd === 'get_hidden_paths') return { success: true, data: [] } as never
      return ok
    })

    const { useLibraryStore } = await import('../libraryStore')
    const path = '/music/comp-like-resync.mp3'
    useLibraryStore.setState({ hiddenPaths: new Set([path]), likedPaths: new Set() })

    await useLibraryStore.getState().toggleLike(path, true)

    // 后端实际：未隐藏、未喜欢
    expect(useLibraryStore.getState().hiddenPaths.has(path)).toBe(false)
    expect(useLibraryStore.getState().likedPaths.has(path)).toBe(false)
  })

  it('hideSong 成功后取消喜欢失败，补偿 toggleLike(true) 成功 → 本地保留隐藏、恢复喜欢', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const likedArgs: boolean[] = []
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'toggle_like') {
        likedArgs.push((args as { liked: boolean }).liked)
        if (likedArgs.length === 1) throw new Error('unlike fail')
      }
      return ok
    })

    const { useLibraryStore } = await import('../libraryStore')
    const path = '/music/comp-hidden.mp3'
    useLibraryStore.setState({ hiddenPaths: new Set(), likedPaths: new Set([path]) })

    await useLibraryStore.getState().toggleHidden(path, true)

    // 第二次 toggle_like(true) 为补偿调用
    expect(likedArgs).toEqual([false, true])
    expect(useLibraryStore.getState().hiddenPaths.has(path)).toBe(true)
    expect(useLibraryStore.getState().likedPaths.has(path)).toBe(true)
  })

  it('hide 后取消喜欢的补偿也失败 → 重同步到后端真实状态', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const path = '/music/comp-hidden-resync.mp3'
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'toggle_like') throw new Error('fail')
      if (cmd === 'get_hidden_paths') return { success: true, data: [path] } as never
      if (cmd === 'get_liked_paths') return { success: true, data: [] } as never
      return ok
    })

    const { useLibraryStore } = await import('../libraryStore')
    useLibraryStore.setState({ hiddenPaths: new Set(), likedPaths: new Set([path]) })

    await useLibraryStore.getState().toggleHidden(path, true)

    // 后端实际：已隐藏、未喜欢
    expect(useLibraryStore.getState().hiddenPaths.has(path)).toBe(true)
    expect(useLibraryStore.getState().likedPaths.has(path)).toBe(false)
  })

  it('正常路径：隐藏歌曲点喜欢保持原行为（取消隐藏 + 喜欢）', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    invokeMock.mockResolvedValue(ok)

    const { useLibraryStore } = await import('../libraryStore')
    const path = '/music/normal-like.mp3'
    useLibraryStore.setState({ hiddenPaths: new Set([path]), likedPaths: new Set() })

    await useLibraryStore.getState().toggleLike(path, true)

    expect(useLibraryStore.getState().hiddenPaths.has(path)).toBe(false)
    expect(useLibraryStore.getState().likedPaths.has(path)).toBe(true)
  })

  it('正常路径：隐藏并取消喜欢成功 → 隐藏且未喜欢', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    invokeMock.mockResolvedValue(ok)

    const { useLibraryStore } = await import('../libraryStore')
    const path = '/music/normal-hide.mp3'
    useLibraryStore.setState({ hiddenPaths: new Set(), likedPaths: new Set([path]) })

    await useLibraryStore.getState().toggleHidden(path, true)

    expect(useLibraryStore.getState().hiddenPaths.has(path)).toBe(true)
    expect(useLibraryStore.getState().likedPaths.has(path)).toBe(false)
  })
})

describe('libraryStore · 写超时未知与启动并行读取（S5-10 / S5-15）', () => {
  beforeEach(() => {
    vi.resetModules()
    setTauriInternalsEnabled(true)
    vi.mocked(toast.warning).mockClear()
    vi.mocked(toast.error).mockClear()
  })

  afterEach(() => {
    setTauriInternalsEnabled(false)
    vi.restoreAllMocks()
  })

  it('refreshAll 扫描超时结果未知：不报确定失败，按真源重新拉取曲库并弹 warning', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const song = createMockSong({ path: '/music/after-scan.mp3' })
    let songsPulled = 0
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_primary_music_folder') return { success: true, data: '/music' } as never
      if (cmd === 'scan_folder') {
        throw new InvokeTimeoutError('scan_folder', 1_800_000, 'write')
      }
      if (cmd === 'get_songs') {
        songsPulled += 1
        return { success: true, data: [song] } as never
      }
      if (cmd === 'get_liked_paths' || cmd === 'get_hidden_paths') {
        return { success: true, data: [] } as never
      }
      if (cmd === 'get_play_counts' || cmd === 'get_play_last_played') {
        return { success: true, data: {} } as never
      }
      if (cmd === 'get_artist_covers') return { success: true, data: {} } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    await useLibraryStore.getState().refreshAll()

    expect(songsPulled).toBe(1)
    expect(useLibraryStore.getState().songs.map((item) => item.path)).toContain(song.path)
    expect(toast.warning).toHaveBeenCalledWith('刷新曲库结果未确认', {
      description: '操作可能已生效，已刷新最新数据，请核对。',
      duration: 7000,
    })
    expect(toast.error).not.toHaveBeenCalled()
  })

  itMainInterface('fetchPlayCounts 并行请求播放次数与最近播放时间，不互相等待', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    let resolveCounts!: (value: unknown) => void
    const commands: string[] = []
    invokeMock.mockImplementation((cmd: string) => {
      commands.push(cmd)
      if (cmd === 'get_play_counts') {
        return new Promise((resolve) => {
          resolveCounts = resolve
        }) as never
      }
      if (cmd === 'get_play_last_played') {
        return Promise.resolve({ success: true, data: { '/music/a.mp3': 12345 } }) as never
      }
      return Promise.resolve({ success: true, data: null }) as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    const pending = useLibraryStore.getState().fetchPlayCounts()
    await Promise.resolve()
    // get_play_counts 还没返回时，get_play_last_played 已被并行发出
    expect([...commands].sort()).toEqual(['get_play_counts', 'get_play_last_played'])

    resolveCounts({ success: true, data: { '/music/a.mp3': 3, '/music/zero.mp3': 0 } })
    await pending

    expect(useLibraryStore.getState().playCounts.get('/music/a.mp3')).toBe(3)
    expect(useLibraryStore.getState().playCounts.has('/music/zero.mp3')).toBe(false)
    expect(useLibraryStore.getState().lastPlayedAt.get('/music/a.mp3')).toBe(12345)
  })

  itMainInterface('最近播放时间接口失败不影响播放次数提交，并保留已有最近播放时间', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'get_play_counts') return { success: true, data: { '/music/a.mp3': 4 } } as never
      if (cmd === 'get_play_last_played') throw new Error('last played down')
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    useLibraryStore.setState({ lastPlayedAt: new Map([['/music/old.mp3', 999]]) })
    await useLibraryStore.getState().fetchPlayCounts()

    expect(useLibraryStore.getState().playCounts.get('/music/a.mp3')).toBe(4)
    expect(useLibraryStore.getState().lastPlayedAt.get('/music/old.mp3')).toBe(999)
  })

  itWithoutMainInterface('极简入口只拉取播放次数，不请求最近播放时间', async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const invokeMock = vi.mocked(invoke)
    const commands: string[] = []
    invokeMock.mockImplementation(async (cmd: string) => {
      commands.push(cmd)
      if (cmd === 'get_play_counts') return { success: true, data: { '/music/a.mp3': 4 } } as never
      return { success: true, data: null } as never
    })

    const { useLibraryStore } = await import('../libraryStore')
    useLibraryStore.setState({ lastPlayedAt: new Map([['/music/old.mp3', 999]]) })
    await useLibraryStore.getState().fetchPlayCounts()

    expect(commands).toEqual(['get_play_counts'])
    expect(useLibraryStore.getState().playCounts.get('/music/a.mp3')).toBe(4)
    expect(useLibraryStore.getState().lastPlayedAt.get('/music/old.mp3')).toBe(999)
  })
})
