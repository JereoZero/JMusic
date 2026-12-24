import { Menu, MenuItem, PredefinedMenuItem, Submenu } from '@tauri-apps/api/menu'
import { toast } from 'sonner'
import api from '../api'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useSongMenuStore } from '../stores/songMenuStore'
import { toggleMiniLyricsPanel, toggleMiniQueuePanel } from '../stores/miniPanels'
import { useMiniLyricsStore } from '../stores/miniLyricsStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import { getLanguage } from '../stores/languageStore'
import { translateUiText } from '../i18n/translations'
import { isMacOS, isWindows } from './platform'
import { anchorFromPoint } from './anchor'
import { showMiniPopupSongMenu } from './miniPopup'
import type { PlaylistSummary, Song } from '../types'

export interface MiniSongMenuOptions {
  /** 点击处的窗口内坐标：用于 HTML 兜底菜单定位与「新建歌单…」浮层的锚点 */
  x: number
  y: number
  /** 「返回主界面」动作（mini 模式下退出回正常主界面） */
  onBackToMain?: () => void
  /** Windows 标题栏隐藏后提供的「最小化」动作 */
  onMinimize?: () => void
}

type NativeMenuEntry = MenuItem | Submenu | PredefinedMenuItem

/** 原生菜单文本不走 DOM 翻译，按当前语言手动取词 */
function nativeLabel(zh: string): string {
  return getLanguage() === 'en' ? translateUiText(zh) : zh
}

/**
 * mini 模式专属的歌曲右键菜单。
 *
 * - Windows：使用独立的无边框小窗口渲染软件内自定义菜单与歌单选择面板（`showMiniPopupSongMenu`），
 *   窗口直接定位在鼠标屏幕位置，能自然超出 320px 的 mini 窗口，视觉与主界面右键菜单一致；
 * - macOS / Linux：使用系统原生菜单（Tauri Menu.popup），不传坐标时在鼠标当前位置弹出，
 *   菜单可超出 mini 窗口边界，「加入歌单」为原生子菜单；
 * - 原生菜单创建失败时退回窗口内的 SongContextMenu 作为兜底。
 */
export async function showMiniSongMenu(
  song: Song | null,
  options: MiniSongMenuOptions
): Promise<void> {
  const { x, y, onBackToMain, onMinimize } = options

  if (isWindows) {
    try {
      await showMiniPopupSongMenu(song, options)
      return
    } catch (err) {
      console.error('[mini] Windows 自定义菜单弹窗创建失败，退回窗口内菜单:', err)
      useSongMenuStore.getState().open({
        songs: song ? [song] : [],
        x,
        y,
        ...(onBackToMain ? { onBackToMain } : {}),
        ...(onMinimize ? { onMinimize } : {}),
        onShowMiniQueue: toggleMiniQueuePanel,
        onToggleMiniLyrics: toggleMiniLyricsPanel,
        miniLyricsOpen: useMiniLyricsStore.getState().open,
        miniQueueOpen: useMiniQueueStore.getState().open,
      })
      return
    }
  }

  const openFallback = () => {
    useSongMenuStore.getState().open({
      songs: song ? [song] : [],
      x,
      y,
      ...(onBackToMain ? { onBackToMain } : {}),
      ...(onMinimize ? { onMinimize } : {}),
      onShowMiniQueue: toggleMiniQueuePanel,
      onToggleMiniLyrics: toggleMiniLyricsPanel,
      miniLyricsOpen: useMiniLyricsStore.getState().open,
      miniQueueOpen: useMiniQueueStore.getState().open,
    })
  }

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
      useMiniLyricsStore.getState().open ? nativeLabel('关闭歌词') : nativeLabel('显示歌词'),
      () => {
        toggleMiniLyricsPanel()
      }
    )

    await addItem(
      'show-mini-queue',
      useMiniQueueStore.getState().open ? nativeLabel('隐藏播放列表') : nativeLabel('显示播放列表'),
      () => {
        toggleMiniQueuePanel()
      }
    )

    items.push(await PredefinedMenuItem.new({ item: 'Separator' }))

    if (song) {
      const path = song.path
      // macOS / Linux 原生菜单的子菜单：列表长时可滚动，且不受 mini 窗口边界限制。
      await usePlaylistStore
        .getState()
        .fetchPlaylists()
        .catch(() => {})

      const playlistItems: NativeMenuEntry[] = []
      playlistItems.push(
        await MenuItem.new({
          id: 'mini-add-liked',
          text: nativeLabel('我喜欢'),
          action: () => {
            useSongMenuStore.getState().close()
            if (useLibraryStore.getState().likedPaths.has(path)) {
              toast('这些歌曲已在「我喜欢」中', { duration: 1800 })
              return
            }
            void useLibraryStore
              .getState()
              .batchToggleLike([path], true, { silent: true })
              .then(() => {
                toast.success('已添加到「我喜欢」')
              })
              .catch((err: unknown) => {
                toast.error(err instanceof Error ? err.message : '添加到喜欢失败')
              })
          },
        })
      )
      playlistItems.push(await PredefinedMenuItem.new({ item: 'Separator' }))

      const playlists = usePlaylistStore.getState().playlists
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
            // 新建表单本身很窄可容纳；只在 mini 里避开狭小的歌单选择列表
            usePlaylistDialogStore.getState().openAdd([path], anchorFromPoint(x, y), true)
          },
        })
      )

      items.push(
        await Submenu.new({
          id: 'add-to-playlist',
          text: nativeLabel('加入歌单'),
          items: playlistItems,
        })
      )
    }

    if (song) {
      const revealLabel = isMacOS ? '在访达中显示' : '在资源管理器中显示'
      await addItem('reveal-in-folder', nativeLabel(revealLabel), () => {
        void api.revealSongInFolder(song.path).catch((err) => {
          toast.error(err instanceof Error ? err.message : '无法打开所在文件夹')
        })
      })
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
      // 不传坐标：系统在当前鼠标位置弹出，菜单可突破 mini 窗口边界
      await menu.popup()
    } finally {
      await menu.close().catch(() => {})
    }
  } catch (err) {
    console.error('[mini] 原生右键菜单创建失败，退回窗口内菜单:', err)
    openFallback()
  }
}

async function addSongToPlaylist(path: string, playlist: PlaylistSummary): Promise<void> {
  try {
    const store = usePlaylistStore.getState()
    const added = await store.addSongsToPlaylist(playlist.id, [path])
    if (added === 0) {
      toast(`这些歌曲已在歌单「${playlist.name}」中`, { duration: 1800 })
      return
    }
    toast.success(`已添加到歌单「${playlist.name}」`)
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '添加失败')
  }
}
