import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Song } from '../../../types'

const { toastMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  }),
}))

const apiMock = vi.hoisted(() => ({
  getPlaylistSongs: vi.fn(),
  selectFolder: vi.fn(),
  getPrimaryMusicFolder: vi.fn(),
  setSetting: vi.fn(),
  scanFolder: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: toastMock }))
vi.mock('../../../api', () => ({ default: apiMock }))

import { useLibraryStore } from '../../../stores/libraryStore'
import { usePlayerStore } from '../../../stores/playerStore'
import { usePlayerSettingsStore } from '../../../stores/playQueueStore'
import { switchMiniPlaylist, selectMiniMusicFolder } from '../actions'

const SONG_A: Song = {
  id: 'a',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 200,
  path: '/music/a.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const SONG_B: Song = {
  id: 'b',
  title: '七里香',
  artist: '周杰伦',
  album: '七里香',
  duration: 210,
  path: '/music/b.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

describe('miniMenuActions', () => {
  const playSong = vi.fn(async () => {})
  const fetchSongsAfterScan = vi.fn(async () => {})

  beforeEach(() => {
    vi.clearAllMocks()
    playSong.mockResolvedValue(undefined)
    fetchSongsAfterScan.mockResolvedValue(undefined)
    useLibraryStore.setState({
      songs: [SONG_A, SONG_B],
      likedPaths: new Set([SONG_A.path]),
      hiddenPaths: new Set([SONG_B.path]),
      fetchSongsAfterScan,
    })
    usePlayerStore.setState({ currentSong: SONG_A, playSong })
    usePlayerSettingsStore.setState({
      settings: { ...usePlayerSettingsStore.getState().settings, playMode: 'list' },
    })
    apiMock.getPlaylistSongs.mockResolvedValue([SONG_B])
    apiMock.selectFolder.mockResolvedValue('/new-music')
    apiMock.getPrimaryMusicFolder.mockResolvedValue('/old-music')
    apiMock.setSetting.mockResolvedValue(undefined)
    apiMock.scanFolder.mockResolvedValue({
      normal: 3,
      encrypted: 1,
      skipped: 0,
      save_failed: 0,
      metadata_errors: 0,
    })
  })

  it('切换到我喜欢的：按当前播放模式从列表起点开始播放并提示', async () => {
    await expect(switchMiniPlaylist({ kind: 'liked' })).resolves.toBe(true)
    expect(playSong).toHaveBeenCalledWith(SONG_A, [SONG_A], 'liked', null)
    expect(toastMock).toHaveBeenCalledWith(expect.stringContaining('我喜欢的音乐'))
  })

  it('切换到本地：过滤隐藏歌曲并使用 local 队列来源', async () => {
    await expect(switchMiniPlaylist({ kind: 'local' })).resolves.toBe(true)
    expect(playSong).toHaveBeenCalledWith(SONG_A, [SONG_A], 'local', null)
  })

  it('切换到自建歌单：拉取歌单曲目并使用 playlist 队列来源', async () => {
    await expect(
      switchMiniPlaylist({ kind: 'playlist', playlistId: 'pl-1', playlistName: '通勤' })
    ).resolves.toBe(true)
    expect(apiMock.getPlaylistSongs).toHaveBeenCalledWith('pl-1')
    expect(playSong).toHaveBeenCalledWith(SONG_B, [SONG_B], 'playlist', 'pl-1')
    expect(toastMock).toHaveBeenCalledWith(expect.stringContaining('通勤'))
  })

  it('目标歌单为空时提示且不调用播放', async () => {
    useLibraryStore.setState({ likedPaths: new Set() })
    await expect(switchMiniPlaylist({ kind: 'liked' })).resolves.toBe(false)
    expect(playSong).not.toHaveBeenCalled()
    expect(toastMock).toHaveBeenCalledWith('「我喜欢」里还没有歌曲', expect.any(Object))
  })

  it('选择新文件夹：更新音乐文件夹、静默扫描并刷新曲库', async () => {
    await expect(selectMiniMusicFolder()).resolves.toBe(true)
    expect(apiMock.selectFolder).toHaveBeenCalledTimes(1)
    expect(apiMock.setSetting).toHaveBeenCalledWith('music_folder', '/new-music')
    expect(apiMock.scanFolder).toHaveBeenCalledWith('/new-music')
    expect(fetchSongsAfterScan).toHaveBeenCalledWith(
      expect.objectContaining({ normal: 3, encrypted: 1 })
    )
    expect(toastMock.success).toHaveBeenCalledWith('已更新音乐文件夹')
    expect(playSong).not.toHaveBeenCalled()
  })

  it('选择新文件夹后若当前未播放，自动开始本地可见歌曲播放', async () => {
    usePlayerStore.setState({ currentSong: null, playSong })
    await expect(selectMiniMusicFolder()).resolves.toBe(true)
    expect(playSong).toHaveBeenCalledWith(SONG_A, [SONG_A], 'local', null)
    expect(toastMock).toHaveBeenCalledWith(expect.stringContaining('本地'))
  })

  it('取消选择或选择当前文件夹时不写入设置、不扫描', async () => {
    apiMock.selectFolder.mockResolvedValueOnce(null)
    await expect(selectMiniMusicFolder()).resolves.toBe(false)
    expect(apiMock.setSetting).not.toHaveBeenCalled()

    apiMock.selectFolder.mockResolvedValueOnce('/old-music')
    await expect(selectMiniMusicFolder()).resolves.toBe(false)
    expect(apiMock.setSetting).not.toHaveBeenCalled()
    expect(apiMock.scanFolder).not.toHaveBeenCalled()
  })
})
