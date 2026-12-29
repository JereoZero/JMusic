import { describe, it, expect, vi, beforeEach } from 'vitest'
import { showMiniSongMenu } from '../miniContextMenu'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayQueueStore } from '../../stores/playQueueStore'
import { useSongMenuStore } from '../../stores/songMenuStore'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import { useMiniLyricsStore } from '../../stores/miniLyricsStore'
import { usePlaylistStore } from '../../stores/playlistStore'
import { usePlaylistDialogStore } from '../../stores/playlistDialogStore'
import { useLanguageStore } from '../../stores/languageStore'
import { AURA_VERSION_LABEL } from '../../editions/aura/devVersion'
import type { Song } from '../../types'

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
const platformMock = vi.hoisted(() => {
  const mock: {
    isMacOS: boolean
    isWindows: boolean
    isLinux: boolean
  } = {
    isMacOS: true,
    isWindows: false,
    isLinux: false,
  }
  return mock
})
vi.mock('../platform', () => platformMock)
const miniPopupMock = vi.hoisted(() => ({ showMiniPopupSongMenu: vi.fn() }))
vi.mock('../miniPopup', () => miniPopupMock)
const miniMenuActionsMock = vi.hoisted(() => ({
  switchMiniPlaylist: vi.fn(async () => true),
  selectMiniMusicFolder: vi.fn(async () => true),
}))
vi.mock('../miniMenuActions', () => miniMenuActionsMock)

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

describe('showMiniSongMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    platformMock.isMacOS = true
    platformMock.isWindows = false
    localStorage.clear()
    useLibraryStore.setState({ likedPaths: new Set(), hiddenPaths: new Set() })
    usePlayQueueStore.setState({ queue: [], originalQueue: [], currentIndex: -1 })
    useSongMenuStore.setState({ menu: null, propertiesSong: null })
    useMiniQueueStore.setState({ open: false })
    useMiniLyricsStore.setState({ open: false })
    useLanguageStore.setState({ language: 'zh' })
    usePlaylistStore.setState({
      playlists: [],
      fetchPlaylists: vi.fn(async () => {}),
    })
    miniPopupMock.showMiniPopupSongMenu.mockResolvedValue(undefined)
    closeMock.mockResolvedValue(undefined)
    menuApi.MenuItem.new.mockImplementation(async (opts: Record<string, unknown>) => ({
      ...opts,
    }))
    menuApi.CheckMenuItem.new.mockImplementation(async (opts: Record<string, unknown>) => ({
      ...opts,
    }))
    menuApi.PredefinedMenuItem.new.mockImplementation(async (opts: Record<string, unknown>) => ({
      ...opts,
    }))
    menuApi.Submenu.new.mockImplementation(async (opts: Record<string, unknown>) => ({
      ...opts,
    }))
    menuApi.Menu.new.mockImplementation(async (opts: { items: unknown[] }) => ({
      items: opts.items,
      popup: popupMock,
      close: closeMock,
    }))
  })

  it('macOS 原生菜单顺序：显示歌词 / 播放列表 / 分割线 / 加入歌单 / 最小化 / 返回主界面，不再出现显示所在文件夹', async () => {
    const onMinimize = vi.fn()
    const onBackToMain = vi.fn()

    await showMiniSongMenu(SONG, { x: 10, y: 20, onBackToMain, onMinimize })

    expect(menuApi.Menu.new).toHaveBeenCalledTimes(1)
    const items = lastMenuItems()
    expect(items[0]?.id).toBe('toggle-mini-lyrics')
    expect(items[0]?.text).toBe('显示歌词')
    expect(items[1]?.id).toBe('show-mini-queue')
    expect(items[1]?.text).toBe('显示播放列表')
    expect(items[2]?.item).toBe('Separator')
    expect(visibleTexts(items.slice(3))).toEqual(['加入歌单', '最小化', '返回主界面'])
    expect(items.some((item) => item.id === 'reveal-in-folder')).toBe(false)
    expect(items[items.length - 1]?.id).toBe('back-to-main')
    expect(popupMock).toHaveBeenCalledTimes(1)
    const popupPosition = popupMock.mock.calls[0]?.[0] as { x?: number; y?: number } | undefined
    expect(popupPosition?.x).toBe(10)
    expect(popupPosition?.y).toBe(20)
    expect(closeMock).toHaveBeenCalledTimes(1)
    expect(useSongMenuStore.getState().menu).toBeNull()
  })

  it('歌词开关位于第一项、队列开关第二项，并按当前状态切换文案', async () => {
    useMiniLyricsStore.setState({ open: true })
    useMiniQueueStore.setState({ open: true })
    await showMiniSongMenu(SONG, { x: 0, y: 0, onBackToMain: vi.fn() })
    expect(lastMenuItems()[0]?.text).toBe('关闭歌词')
    expect(lastMenuItems()[1]?.text).toBe('隐藏播放列表')

    useMiniQueueStore.setState({ open: false })
    useMiniLyricsStore.setState({ open: false })
    await showMiniSongMenu(SONG, { x: 0, y: 0, onBackToMain: vi.fn() })
    const queueItem = lastMenuItems().find((item) => item.id === 'show-mini-queue')!
    queueItem.action!()
    expect(useMiniQueueStore.getState().open).toBe(true)
    expect(useMiniLyricsStore.getState().open).toBe(false)
  })

  it('macOS 菜单保持分割线上 2 项，线下为加入歌单 / 返回主界面（无最小化回调时）', async () => {
    platformMock.isMacOS = true
    platformMock.isWindows = false
    await showMiniSongMenu(SONG, { x: 0, y: 0, onBackToMain: vi.fn() })

    const items = lastMenuItems()
    expect(items[2]?.item).toBe('Separator')
    expect(visibleTexts(items)).toEqual(['显示歌词', '显示播放列表', '加入歌单', '返回主界面'])
    expect(items[items.length - 1]?.id).toBe('back-to-main')
  })

  it('Windows mini 不使用系统原生菜单，改用可溢出 mini 框的独立弹窗承载菜单与歌单面板', async () => {
    platformMock.isMacOS = false
    platformMock.isWindows = true
    const onBackToMain = vi.fn()
    const onMinimize = vi.fn()
    await showMiniSongMenu(SONG, { x: 37, y: 91, onBackToMain, onMinimize })

    expect(miniPopupMock.showMiniPopupSongMenu).toHaveBeenCalledTimes(1)
    expect(miniPopupMock.showMiniPopupSongMenu).toHaveBeenCalledWith(SONG, {
      x: 37,
      y: 91,
      onBackToMain,
      onMinimize,
    })
    expect(menuApi.Menu.new).not.toHaveBeenCalled()
    expect(useSongMenuStore.getState().menu).toBeNull()
  })

  it('Windows 自定义弹窗创建失败时退回窗口内 SongContextMenu', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    platformMock.isMacOS = false
    platformMock.isWindows = true
    miniPopupMock.showMiniPopupSongMenu.mockRejectedValueOnce(new Error('popup failed'))
    const onMinimize = vi.fn()
    const onBackToMain = vi.fn()
    await showMiniSongMenu(SONG, { x: 12, y: 34, onBackToMain, onMinimize })

    const menu = useSongMenuStore.getState().menu
    expect(menu).not.toBeNull()
    expect(menu?.songs).toEqual([SONG])
    expect(menu?.x).toBe(12)
    expect(menu?.y).toBe(34)
    expect(menu?.onMinimize).toBe(onMinimize)
    expect(menu?.onBackToMain).toBe(onBackToMain)
    expect(typeof menu?.onShowMiniQueue).toBe('function')
    expect(typeof menu?.onToggleMiniLyrics).toBe('function')
    expect(menuApi.Menu.new).not.toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('macOS 的加入歌单保持原生子菜单：直接列出我喜欢与歌单', async () => {
    platformMock.isMacOS = true
    platformMock.isWindows = false
    const addSongsToPlaylist = vi.fn(async () => 1)
    usePlaylistStore.setState({
      playlists: [
        {
          id: 'p1',
          name: '通勤',
          song_count: 3,
          cover_path: null,
        },
      ],
      fetchPlaylists: vi.fn(async () => {}),
      addSongsToPlaylist,
    })
    await showMiniSongMenu(SONG, { x: 0, y: 0, onBackToMain: vi.fn() })

    const submenu = lastMenuItems().find((item) => item.id === 'add-to-playlist')!
    const childTexts = visibleTexts(submenu.items ?? [])
    expect(childTexts).toEqual(['我喜欢', '通勤', '新建歌单…'])

    const playlistItem = (submenu.items ?? []).find((item) => item.id === 'mini-add-playlist-p1')!
    playlistItem.action!()
    expect(addSongsToPlaylist).toHaveBeenCalledWith('p1', [SONG.path])
  })

  it('子菜单「新建歌单…」打开直接进入新建表单的浮层', async () => {
    platformMock.isMacOS = true
    platformMock.isWindows = false
    const openAdd = vi
      .spyOn(usePlaylistDialogStore.getState(), 'openAdd')
      .mockImplementation(() => {})
    await showMiniSongMenu(SONG, { x: 10, y: 20, onBackToMain: vi.fn() })

    const submenu = lastMenuItems().find((item) => item.id === 'add-to-playlist')!
    const newItem = (submenu.items ?? []).find((item) => item.id === 'mini-new-playlist')!
    newItem.action!()
    expect(openAdd).toHaveBeenCalledWith(
      [SONG.path],
      { left: 10, top: 20, right: 10, bottom: 20 },
      true
    )
  })

  it('英文模式下原生菜单标签也切到英文', async () => {
    useLanguageStore.setState({ language: 'en' })
    await showMiniSongMenu(null, { x: 0, y: 0, onBackToMain: vi.fn() })
    expect(visibleTexts(lastMenuItems())).toEqual([
      'Show lyrics',
      'Show playlist',
      'Back to main view',
    ])
  })

  it('菜单项动作：返回主界面、切换歌词、最小化', async () => {
    const onMinimize = vi.fn()
    const onBackToMain = vi.fn()
    useMiniLyricsStore.setState({ open: true })
    await showMiniSongMenu(SONG, { x: 0, y: 0, onBackToMain, onMinimize })

    const findItem = (id: string) => lastMenuItems().find((item) => item.id === id)!
    expect(findItem('toggle-mini-lyrics').text).toBe('关闭歌词')

    findItem('back-to-main').action!()
    expect(onBackToMain).toHaveBeenCalledTimes(1)

    findItem('toggle-mini-lyrics').action!()
    expect(useMiniLyricsStore.getState().open).toBe(false)

    findItem('minimize-window').action!()
    expect(onMinimize).toHaveBeenCalledTimes(1)
  })

  it('未在播放时仍提供显示歌词、播放列表、最小化与返回主界面，分割线仍在第 2 项后', async () => {
    const onMinimize = vi.fn()
    const onBackToMain = vi.fn()
    await showMiniSongMenu(null, { x: 0, y: 0, onBackToMain, onMinimize })

    const items = lastMenuItems()
    expect(items[2]?.item).toBe('Separator')
    expect(visibleTexts(items)).toEqual(['显示歌词', '显示播放列表', '最小化', '返回主界面'])
    expect(items[items.length - 1]?.id).toBe('back-to-main')
  })

  it('原生菜单创建失败时退回窗口内 SongContextMenu', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    menuApi.Menu.new.mockRejectedValueOnce(new Error('unsupported'))
    const onMinimize = vi.fn()
    const onBackToMain = vi.fn()
    await showMiniSongMenu(SONG, { x: 33, y: 44, onBackToMain, onMinimize })

    const menu = useSongMenuStore.getState().menu
    expect(menu).not.toBeNull()
    expect(menu?.songs).toEqual([SONG])
    expect(menu?.x).toBe(33)
    expect(menu?.y).toBe(44)
    expect(menu?.onMinimize).toBe(onMinimize)
    expect(menu?.onBackToMain).toBe(onBackToMain)
    expect(typeof menu?.onShowMiniQueue).toBe('function')
    expect(typeof menu?.onToggleMiniLyrics).toBe('function')
    expect(menu?.miniLyricsOpen).toBe(false)
    expect(menu?.miniQueueOpen).toBe(false)
    errorSpy.mockRestore()
  })

  it('Aura macOS 原生菜单为两级结构：小窗歌词 / 播放列表 / 切换歌单 / 加入歌单 / 设置，无最小化、返回主界面与版本信息', async () => {
    platformMock.isMacOS = true
    platformMock.isWindows = false
    await showMiniSongMenu(SONG, {
      x: 0,
      y: 0,
      variant: 'compact',
      versionLabel: AURA_VERSION_LABEL,
      onBackToMain: vi.fn(),
      onMinimize: vi.fn(),
    })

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
    await showMiniSongMenu(SONG, {
      x: 0,
      y: 0,
      variant: 'compact',
      versionLabel: AURA_VERSION_LABEL,
    })
    expect(lastMenuItems()[0]?.text).toBe('隐藏小窗歌词')
  })

  it('Aura 切换歌单二级：我喜欢 / 本地 / 自建歌单，设置二级选择文件夹均调用菜单动作', async () => {
    platformMock.isMacOS = true
    platformMock.isWindows = false
    usePlaylistStore.setState({
      playlists: [{ id: 'p1', name: '通勤', song_count: 3, cover_path: null }],
      fetchPlaylists: vi.fn(async () => {}),
    })
    await showMiniSongMenu(SONG, { x: 0, y: 0, variant: 'compact' })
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

  it('Aura 的「加入歌单」第一项「我喜欢」用勾选态反映收藏，已收藏时禁用防重复添加', async () => {
    platformMock.isMacOS = true
    platformMock.isWindows = false
    useLibraryStore.setState({ likedPaths: new Set(), hiddenPaths: new Set() })

    await showMiniSongMenu(SONG, { x: 0, y: 0, variant: 'compact' })
    const unlikedSubmenu = lastMenuItems().find((item) => item.id === 'add-to-playlist')!
    const unlikedLiked = (unlikedSubmenu.items ?? []).find((item) => item.id === 'mini-add-liked')!
    expect(unlikedLiked.text).toBe('我喜欢')
    expect(unlikedLiked.checked).toBe(false)
    expect(unlikedLiked.enabled).toBe(true)

    useLibraryStore.setState({ likedPaths: new Set([SONG.path]), hiddenPaths: new Set() })
    await showMiniSongMenu(SONG, { x: 0, y: 0, variant: 'compact' })
    const likedSubmenu = lastMenuItems().find((item) => item.id === 'add-to-playlist')!
    const likedItem = (likedSubmenu.items ?? []).find((item) => item.id === 'mini-add-liked')!
    expect(likedItem.checked).toBe(true)
    expect(likedItem.enabled).toBe(false)
  })

  it('Aura Windows 菜单把 variant / 收藏状态传给弹窗，不再由调用层追加最小化', async () => {
    platformMock.isMacOS = false
    platformMock.isWindows = true
    useLibraryStore.setState({ likedPaths: new Set([SONG.path]), hiddenPaths: new Set() })
    await showMiniSongMenu(SONG, {
      x: 18,
      y: 28,
      variant: 'compact',
      versionLabel: AURA_VERSION_LABEL,
    })

    expect(miniPopupMock.showMiniPopupSongMenu).toHaveBeenCalledWith(SONG, {
      x: 18,
      y: 28,
      variant: 'compact',
      versionLabel: AURA_VERSION_LABEL,
    })
  })

  it('Aura 英文模式下小窗歌词文案也切到英文', async () => {
    useLanguageStore.setState({ language: 'en' })
    await showMiniSongMenu(null, {
      x: 0,
      y: 0,
      variant: 'compact',
      versionLabel: AURA_VERSION_LABEL,
    })
    expect(visibleTexts(lastMenuItems())).toEqual([
      'Show mini lyrics',
      'Show playlist',
      'Switch playlist',
      'Settings',
    ])
  })
})
