import { describe, it, expect, vi, beforeEach } from 'vitest'
import { showMiniSongMenu } from '../miniContextMenu'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayQueueStore } from '../../stores/playQueueStore'
import { useSongMenuStore } from '../../stores/songMenuStore'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import type { Song } from '../../types'

const popupMock = vi.fn()
const closeMock = vi.fn()
const menuApi = vi.hoisted(() => ({
  Menu: { new: vi.fn() },
  MenuItem: { new: vi.fn() },
  PredefinedMenuItem: { new: vi.fn() },
}))

vi.mock('@tauri-apps/api/menu', () => menuApi)
vi.mock('../platform', () => ({ isMacOS: false, isWindows: true, isLinux: false }))

const SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 200,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

function lastMenuItems(): Array<{ id: string; text?: string; action?: () => void }> {
  const calls = menuApi.Menu.new.mock.calls
  const call = calls[calls.length - 1]?.[0]
  return (call?.items ?? []) as Array<{ id: string; text?: string; action?: () => void }>
}

describe('showMiniSongMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    useLibraryStore.setState({ likedPaths: new Set(), hiddenPaths: new Set() })
    usePlayQueueStore.setState({ queue: [], originalQueue: [], currentIndex: -1 })
    useSongMenuStore.setState({ menu: null, propertiesSong: null })
    useMiniQueueStore.setState({ open: false })
    popupMock.mockResolvedValue(undefined)
    closeMock.mockResolvedValue(undefined)
    menuApi.MenuItem.new.mockImplementation(async (opts: Record<string, unknown>) => ({
      ...opts,
    }))
    menuApi.PredefinedMenuItem.new.mockImplementation(async (opts: Record<string, unknown>) => ({
      ...opts,
    }))
    menuApi.Menu.new.mockImplementation(async (opts: { items: unknown[] }) => ({
      items: opts.items,
      popup: popupMock,
      close: closeMock,
    }))
  })

  it('构建完整原生菜单（含喜欢状态/恢复/正在播放列表/属性/最小化），在鼠标处弹出后关闭', async () => {
    useLibraryStore.setState({
      likedPaths: new Set([SONG.path]),
      hiddenPaths: new Set([SONG.path]),
    })
    useMiniQueueStore.setState({ open: true })
    const onMinimize = vi.fn()

    await showMiniSongMenu(SONG, { x: 10, y: 20, onMinimize })

    expect(menuApi.Menu.new).toHaveBeenCalledTimes(1)
    const texts = lastMenuItems()
      .filter((item) => item.text !== undefined)
      .map((item) => item.text)
    expect(texts).toEqual([
      '下一首播放',
      '加入播放队列',
      '加入歌单…',
      '取消喜欢',
      '恢复',
      '隐藏正在播放列表',
      '在资源管理器中显示',
      '歌曲属性',
      '最小化',
    ])
    // 不传坐标：让系统在当前鼠标位置弹出，菜单可超出 mini 窗口
    expect(popupMock).toHaveBeenCalledWith()
    expect(popupMock.mock.calls[0]).toEqual([])
    expect(closeMock).toHaveBeenCalledTimes(1)
    expect(useSongMenuStore.getState().menu).toBeNull()
  })

  it('菜单项动作按单曲逻辑执行：取消喜欢、切换队列、最小化、属性', async () => {
    useLibraryStore.setState({ likedPaths: new Set([SONG.path]) })
    const batchToggleLike = vi
      .spyOn(useLibraryStore.getState(), 'batchToggleLike')
      .mockResolvedValue()
    const onMinimize = vi.fn()
    await showMiniSongMenu(SONG, { x: 0, y: 0, onMinimize })

    const findItem = (id: string) => lastMenuItems().find((item) => item.id === id)!
    findItem('toggle-like').action!()
    expect(batchToggleLike).toHaveBeenCalledWith([SONG.path], false)

    findItem('toggle-mini-queue').action!()
    expect(useMiniQueueStore.getState().open).toBe(true)

    findItem('minimize-window').action!()
    expect(onMinimize).toHaveBeenCalledTimes(1)

    findItem('song-properties').action!()
    expect(useSongMenuStore.getState().propertiesSong).toMatchObject({ path: SONG.path })
  })

  it('未在播放时只提供正在播放列表与最小化', async () => {
    const onMinimize = vi.fn()
    await showMiniSongMenu(null, { x: 0, y: 0, onMinimize })

    const texts = lastMenuItems()
      .filter((item) => item.text !== undefined)
      .map((item) => item.text)
    expect(texts).toEqual(['显示正在播放列表', '最小化'])
  })

  it('原生菜单创建失败时退回窗口内 SongContextMenu', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    menuApi.Menu.new.mockRejectedValueOnce(new Error('unsupported'))
    const onMinimize = vi.fn()

    await showMiniSongMenu(SONG, { x: 33, y: 44, onMinimize })

    const menu = useSongMenuStore.getState().menu
    expect(menu).not.toBeNull()
    expect(menu?.songs).toEqual([SONG])
    expect(menu?.x).toBe(33)
    expect(menu?.y).toBe(44)
    expect(menu?.onMinimize).toBe(onMinimize)
    expect(typeof menu?.onToggleMiniQueue).toBe('function')
    expect(menu?.miniQueueOpen).toBe(false)
    errorSpy.mockRestore()
  })
})
