import { Menu, MenuItem, PredefinedMenuItem, Submenu } from '@tauri-apps/api/menu'
import { LogicalPosition } from '@tauri-apps/api/dpi'
import { toast } from 'sonner'
import { usePlaylistStore } from '../stores/playlistStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useSongMenuStore } from '../stores/songMenuStore'
import { toggleMiniLyricsPanel, toggleMiniQueuePanel } from '../stores/miniPanels'
import { useMiniLyricsStore } from '../stores/miniLyricsStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import { getLanguage } from '../stores/languageStore'
import { translateUiText } from '../i18n/translations'
import { openMiniFallbackMenu, type MiniSongMenuOptions } from './miniContextMenuShared'
import { anchorFromPoint } from './anchor'
import { setSongsLiked, addSongsToPlaylist, openAddSongsDialog } from './songActions'
import type { PlaylistSummary, Song } from '../types'

type NativeMenuEntry = MenuItem | Submenu | PredefinedMenuItem

/** 原生菜单文本不走 DOM 翻译，按当前语言手动取词 */
function nativeLabel(zh: string): string {
  return getLanguage() === 'en' ? translateUiText(zh) : zh
}

/** 原生菜单为阻塞式弹出：同一时间只允许一个构造/弹出流程，避免快速连点叠出多个菜单 */
let nativeMenuShowing = false

/**
 * 标准版 / Pro 的 mini 歌曲右键菜单：使用系统原生菜单（Tauri Menu.popup），
 * 显式传入右键时的窗口内逻辑坐标，菜单可超出 mini 窗口边界。
 * Aura 的原生两级菜单位于 src/aura/mini/nativeMenu.ts，不经过本模块。
 */
export async function showMiniSongMenuNative(
  song: Song | null,
  options: MiniSongMenuOptions
): Promise<void> {
  if (nativeMenuShowing) return
  nativeMenuShowing = true
  try {
    await buildAndShowMiniSongMenuNative(song, options)
  } finally {
    nativeMenuShowing = false
  }
}

async function buildAndShowMiniSongMenuNative(
  song: Song | null,
  options: MiniSongMenuOptions
): Promise<void> {
  const { x, y, onBackToMain, onMinimize, onCreatePlaylist } = options
  try {
    const items: NativeMenuEntry[] = []
    const addItem = async (id: string, text: string, run: () => void) => {
      items.push(
        await MenuItem.new({
          id,
          text,
          action: () => {
            useSongMenuStore.getState().close()
            run()
          },
        })
      )
    }

    // 分割线上固定 2 项：显示歌词置顶，播放列表第二；返回主界面固定放最底
    await addItem(
      'toggle-mini-lyrics',
      nativeLabel(useMiniLyricsStore.getState().open ? '关闭歌词' : '显示歌词'),
      () => {
        toggleMiniLyricsPanel()
      }
    )
    await addItem(
      'show-mini-queue',
      nativeLabel(useMiniQueueStore.getState().open ? '隐藏播放列表' : '显示播放列表'),
      () => {
        toggleMiniQueuePanel()
      }
    )

    items.push(await PredefinedMenuItem.new({ item: 'Separator' }))

    await usePlaylistStore
      .getState()
      .fetchPlaylists()
      .catch(() => {})
    const playlists = usePlaylistStore.getState().playlists

    if (song) {
      items.push(
        await Submenu.new({
          id: 'add-to-playlist',
          text: nativeLabel('加入歌单'),
          items: await buildStandardAddPlaylistItems(song, playlists, x, y, onCreatePlaylist),
        })
      )
    }

    if (onMinimize) {
      await addItem('minimize-window', nativeLabel('最小化'), () => {
        onMinimize()
      })
    }

    if (onBackToMain) {
      await addItem('back-to-main', nativeLabel('返回主界面'), () => {
        onBackToMain()
      })
    }

    const menu = await Menu.new({ items })
    try {
      // 用右键事件坐标定位，菜单可突破 mini 窗口边界；
      // 异步构造菜单期间即使指针移动，菜单也不会跑到别处或看起来没出现。
      await menu.popup(new LogicalPosition(Math.round(x), Math.round(y)))
    } finally {
      await menu.close().catch(() => {})
    }
  } catch (err) {
    console.error('[mini] 原生右键菜单创建失败，退回窗口内菜单:', err)
    openMiniFallbackMenu(song, options)
  }
}

async function buildStandardAddPlaylistItems(
  song: Song,
  playlists: PlaylistSummary[],
  x: number,
  y: number,
  onCreatePlaylist?: () => void
): Promise<NativeMenuEntry[]> {
  const path = song.path
  const playlistItems: NativeMenuEntry[] = []
  const likedAction = () => {
    useSongMenuStore.getState().close()
    if (useLibraryStore.getState().likedPaths.has(path)) {
      toast('这些歌曲已在「我喜欢」中', { duration: 1800 })
      return
    }
    void setSongsLiked([path], true, { silent: true })
      .then(() => {
        toast.success('已添加到「我喜欢」')
      })
      .catch((err: unknown) => {
        toast.error(err instanceof Error ? err.message : '添加到喜欢失败')
      })
  }
  playlistItems.push(
    await MenuItem.new({
      id: 'mini-add-liked',
      text: nativeLabel('我喜欢'),
      action: likedAction,
    })
  )
  playlistItems.push(await PredefinedMenuItem.new({ item: 'Separator' }))

  if (playlists.length === 0) {
    playlistItems.push(
      await MenuItem.new({
        id: 'mini-no-playlists',
        text: nativeLabel('还没有歌单'),
        enabled: false,
      })
    )
  }
  for (const playlist of playlists) {
    playlistItems.push(
      await MenuItem.new({
        id: `mini-add-playlist-${playlist.id}`,
        text: playlist.name,
        action: () => {
          useSongMenuStore.getState().close()
          void addSongToPlaylist(path, playlist)
        },
      })
    )
  }

  playlistItems.push(await PredefinedMenuItem.new({ item: 'Separator' }))
  playlistItems.push(
    await MenuItem.new({
      id: 'mini-new-playlist',
      text: nativeLabel('新建歌单…'),
      action: () => {
        useSongMenuStore.getState().close()
        if (onCreatePlaylist) {
          onCreatePlaylist()
        } else {
          openAddSongsDialog([path], anchorFromPoint(x, y), true)
        }
      },
    })
  )
  return playlistItems
}

async function addSongToPlaylist(path: string, playlist: PlaylistSummary): Promise<void> {
  try {
    const added = await addSongsToPlaylist(playlist.id, [path])
    if (added === 0) {
      toast(`这些歌曲已在歌单「${playlist.name}」中`, { duration: 1800 })
      return
    }
    toast.success(`已添加到歌单「${playlist.name}」`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '添加失败')
  }
}
