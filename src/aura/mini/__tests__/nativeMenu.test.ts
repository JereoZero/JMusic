import { describe, it, expect, vi, beforeEach } from 'vitest'
import { showAuraMiniSongMenuNative } from '../nativeMenu'
import { showAuraMiniSongMenu } from '../contextMenu'
import { useLibraryStore } from '../../../stores/libraryStore'
import { useSongMenuStore } from '../../../stores/songMenuStore'
import { useMiniQueueStore } from '../../../stores/miniQueueStore'
import { useMiniLyricsStore } from '../../../stores/miniLyricsStore'
import { usePlaylistStore } from '../../../stores/playlistStore'
import { useAuraFallbackMenuStore } from '../fallbackMenuStore'
import { useLanguageStore } from '../../../stores/languageStore'
import type { Song } from '../../../types'

const popupMock = vi.fn()
const closeMock = vi.fn()
const menuApi = vi.hoisted(() => ({
  Menu: { new: vi.fn() },
  MenuItem: { new: vi.fn() },
  CheckMenuItem: { new: vi.fn() },
  PredefinedMenuItem: { new: vi.fn() },
  Submenu: { new: vi.fn() },
}))
vi.mock('@tauri-apps/api/menu', () => menuApi)
const platformMock = vi.hoisted(() => ({
  isMacOS: true,
  isWindows: false,
  isLinux: false,
}))
vi.mock('../../../utils/platform', () => platformMock)
const miniPopupMock = vi.hoisted(() => ({ showAuraMiniPopupSongMenu: vi.fn() }))
vi.mock('../popup', () => miniPopupMock)
const miniMenuActionsMock = vi.hoisted(() => ({
  switchMiniPlaylist: vi.fn(async () => true),
  selectMiniMusicFolder: vi.fn(async () => true),
}))
vi.mock('../actions', () => miniMenuActionsMock)

const SONG: Song = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 200,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

interface MockMenuItem {
  id?: string
  text?: string
  item?: string
  enabled?: boolean
  checked?: boolean
  action?: () => void
  items?: MockMenuItem[]
}

function lastMenuItems(): MockMenuItem[] {
  const calls = menuApi.Menu.new.mock.calls
  const call = calls[calls.length - 1]?.[0]
  return (call?.items ?? []) as MockMenuItem[]
}

function visibleTexts(items: MockMenuItem[]): string[] {
  return items.filter((item) => item.text !== undefined).map((item) => item.text!)
}

describe('showAuraMiniSongMenuNative', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    platformMock.isMacOS = true
    platformMock.isWindows = false
    localStorage.clear()
    useLibraryStore.setState({ likedPaths: new Set(), hiddenPaths: new Set() })
    useSongMenuStore.setState({ menu: null, propertiesSong: null })
    useAuraFallbackMenuStore.setState({ menu: null, propertiesSong: null })
    useMiniQueueStore.setState({ open: false })
    useMiniLyricsStore.setState({ open: false })
    useLanguageStore.setState({ language: 'zh' })
    usePlaylistStore.setState({
      playlists: [],
      fetchPlaylists: vi.fn(async () => {}),
    })
    miniPopupMock.showAuraMiniPopupSongMenu.mockResolvedValue(undefined)
    closeMock.mockResolvedValue(undefined)
    menuApi.MenuItem.new.mockImplementation(async (opts: Record<string, unknown>) => ({ ...opts }))
    menuApi.CheckMenuItem.new.mockImplementation(async (opts: Record<string, unknown>) => ({
      ...opts,
    }))
    menuApi.PredefinedMenuItem.new.mockImplementation(async (opts: Record<string, unknown>) => ({
      ...opts,
    }))
    menuApi.Submenu.new.mockImplementation(async (opts: Record<string, unknown>) => ({ ...opts }))
    menuApi.Menu.new.mockImplementation(async (opts: { items: unknown[] }) => ({
      items: opts.items,
      popup: popupMock,
      close: closeMock,
    }))
  })

  it('macOS 原生菜单为两级结构：小窗歌词 / 播放列表 / 切换歌单 / 加入歌单 / 设置，无最小化、返回主界面与版本信息', async () => {
    await showAuraMiniSongMenuNative(SONG, { x: 0, y: 0 })

    const items = lastMenuItems()
    expect(items[0]?.text).toBe('显示小窗歌词')
    expect(items[1]?.text).toBe('显示播放列表')
    expect(items[2]?.item).toBe('Separator')
    expect(visibleTexts(items)).toEqual([
      '显示小窗歌词',
      '显示播放列表',
      '切换歌单',
      '加入歌单',
      '设置',
    ])
    expect(items.some((item) => item.id === 'mini-version-info')).toBe(false)
    expect(items.some((item) => item.id === 'minimize-window')).toBe(false)
    expect(items.some((item) => item.id === 'back-to-main')).toBe(false)

    const switchMenu = items.find((item) => item.id === 'switch-playlist')!
    expect(visibleTexts(switchMenu.items ?? [])).toEqual(['我喜欢', '本地', '还没有歌单'])

    const settingsMenu = items.find((item) => item.id === 'mini-settings')!
    expect(visibleTexts(settingsMenu.items ?? [])).toEqual(['选择文件夹'])

    useMiniLyricsStore.setState({ open: true })
    await showAuraMiniSongMenuNative(SONG, { x: 0, y: 0 })
    expect(lastMenuItems()[0]?.text).toBe('隐藏小窗歌词')
  })

  it('切换歌单二级与设置二级调用 Aura 菜单动作', async () => {
    usePlaylistStore.setState({
      playlists: [{ id: 'p1', name: '通勤', song_count: 3, cover_path: null }],
      fetchPlaylists: vi.fn(async () => {}),
    })
    await showAuraMiniSongMenuNative(SONG, { x: 0, y: 0 })
    const items = lastMenuItems()
    const switchMenu = items.find((item) => item.id === 'switch-playlist')!
    expect(visibleTexts(switchMenu.items ?? [])).toEqual(['我喜欢', '本地', '通勤'])

    ;(switchMenu.items ?? []).find((item) => item.id === 'mini-switch-liked')!.action!()
    expect(miniMenuActionsMock.switchMiniPlaylist).toHaveBeenLastCalledWith({ kind: 'liked' })
    ;(switchMenu.items ?? []).find((item) => item.id === 'mini-switch-local')!.action!()
    expect(miniMenuActionsMock.switchMiniPlaylist).toHaveBeenLastCalledWith({ kind: 'local' })
    ;(switchMenu.items ?? []).find((item) => item.id === 'mini-switch-playlist-p1')!.action!()
    expect(miniMenuActionsMock.switchMiniPlaylist).toHaveBeenLastCalledWith({
      kind: 'playlist',
      playlistId: 'p1',
      playlistName: '通勤',
    })

    const settingsMenu = items.find((item) => item.id === 'mini-settings')!
    ;(settingsMenu.items ?? []).find((item) => item.id === 'mini-select-folder')!.action!()
    expect(miniMenuActionsMock.selectMiniMusicFolder).toHaveBeenCalledTimes(1)
  })

  it('「加入歌单」第一项「我喜欢」用勾选态反映收藏，已收藏时禁用防重复添加', async () => {
    useLibraryStore.setState({ likedPaths: new Set(), hiddenPaths: new Set() })
    await showAuraMiniSongMenuNative(SONG, { x: 0, y: 0 })
    const unlikedSubmenu = lastMenuItems().find((item) => item.id === 'add-to-playlist')!
    const unlikedLiked = (unlikedSubmenu.items ?? []).find((item) => item.id === 'mini-add-liked')!
    expect(unlikedLiked.text).toBe('我喜欢')
    expect(unlikedLiked.checked).toBe(false)
    expect(unlikedLiked.enabled).toBe(true)

    useLibraryStore.setState({ likedPaths: new Set([SONG.path]), hiddenPaths: new Set() })
    await showAuraMiniSongMenuNative(SONG, { x: 0, y: 0 })
    const likedSubmenu = lastMenuItems().find((item) => item.id === 'add-to-playlist')!
    const likedItem = (likedSubmenu.items ?? []).find((item) => item.id === 'mini-add-liked')!
    expect(likedItem.checked).toBe(true)
    expect(likedItem.enabled).toBe(false)
  })

  it('原生菜单创建失败时退回 Aura 专属窗口内两级菜单', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    menuApi.Menu.new.mockRejectedValueOnce(new Error('unsupported'))
    await showAuraMiniSongMenuNative(SONG, { x: 33, y: 44 })

    const menu = useAuraFallbackMenuStore.getState().menu
    expect(menu?.songs).toEqual([SONG])
    expect(menu?.x).toBe(33)
    expect(menu?.y).toBe(44)
    expect(typeof menu?.onShowMiniQueue).toBe('function')
    expect(typeof menu?.onToggleMiniLyrics).toBe('function')
    expect(useSongMenuStore.getState().menu).toBeNull()
    errorSpy.mockRestore()
  })

  it('Windows 走 Aura 弹窗，不调用原生菜单', async () => {
    platformMock.isWindows = true
    platformMock.isMacOS = false
    await showAuraMiniSongMenu(SONG, { x: 18, y: 28 })
    expect(miniPopupMock.showAuraMiniPopupSongMenu).toHaveBeenCalledWith(SONG, { x: 18, y: 28 })
    expect(menuApi.Menu.new).not.toHaveBeenCalled()
  })

  it('英文模式下小窗歌词文案也切到英文', async () => {
    useLanguageStore.setState({ language: 'en' })
    await showAuraMiniSongMenuNative(null, { x: 0, y: 0 })
    expect(visibleTexts(lastMenuItems())).toEqual([
      'Show mini lyrics',
      'Show playlist',
      'Switch playlist',
      'Settings',
    ])
  })
})
