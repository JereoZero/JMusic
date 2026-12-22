import { Menu, MenuItem, PredefinedMenuItem } from '@tauri-apps/api/menu'
import { toast } from 'sonner'
import api from '../api'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { usePlaylistDialogStore } from '../stores/playlistDialogStore'
import { useSongMenuStore } from '../stores/songMenuStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import { toggleMiniQueuePanel } from '../stores/miniPanels'
import { isMacOS } from './platform'
import type { Song } from '../types'

export interface MiniSongMenuOptions {
  /** 点击处的窗口内坐标：仅原生菜单创建失败、退回窗口内 HTML 菜单时使用 */
  x: number
  y: number
  /** Windows 标题栏隐藏后提供的「最小化」动作 */
  onMinimize?: () => void
}

/**
 * mini 模式专属的歌曲右键菜单。
 *
 * mini 窗口只有一张专辑图大小，HTML 菜单会被 WKWebView / WebView2 裁在窗口内，
 * 320px 高的窗口里要滚动才能点到选项。这里改用系统原生菜单（Tauri Menu.popup），
 * 不传坐标时系统会在鼠标当前位置弹出，菜单可以自然超出 mini 窗口边界。
 * 原生菜单创建失败时退回窗口内的 SongContextMenu 作为兜底。
 */
export async function showMiniSongMenu(
  song: Song | null,
  options: MiniSongMenuOptions
): Promise<void> {
  const { x, y, onMinimize } = options

  const openFallback = () => {
    useSongMenuStore.getState().open({
      songs: song ? [song] : [],
      x,
      y,
      ...(onMinimize ? { onMinimize } : {}),
      onToggleMiniQueue: toggleMiniQueuePanel,
      miniQueueOpen: useMiniQueueStore.getState().open,
    })
  }

  try {
    const items: Array<MenuItem | PredefinedMenuItem> = []
    const addSeparator = async () => {
      items.push(await PredefinedMenuItem.new({ item: 'Separator' }))
    }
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

    if (song) {
      const path = song.path
      const liked = useLibraryStore.getState().likedPaths.has(path)
      const hidden = useLibraryStore.getState().hiddenPaths.has(path)

      await addItem('play-next', '下一首播放', () => {
        usePlayQueueStore.getState().addToQueueNext(song)
      })
      await addItem('add-to-queue', '加入播放队列', () => {
        usePlayQueueStore.getState().addBatchToQueue([song])
      })
      await addItem('add-to-playlist', '加入歌单…', () => {
        usePlaylistDialogStore.getState().openAdd([path])
      })
      await addSeparator()
      await addItem('toggle-like', liked ? '取消喜欢' : '喜欢', () => {
        void useLibraryStore.getState().batchToggleLike([path], !liked)
      })
      await addItem('toggle-hidden', hidden ? '恢复' : '隐藏', () => {
        void useLibraryStore.getState().batchToggleHidden([path], !hidden)
      })
      await addSeparator()
    }

    await addItem(
      'toggle-mini-queue',
      useMiniQueueStore.getState().open ? '隐藏正在播放列表' : '显示正在播放列表',
      () => {
        toggleMiniQueuePanel()
      }
    )

    if (song) {
      await addSeparator()
      const revealLabel = isMacOS ? '在访达中显示' : '在资源管理器中显示'
      await addItem('reveal-in-folder', revealLabel, () => {
        void api.revealSongInFolder(song.path).catch((err) => {
          toast.error(err instanceof Error ? err.message : '无法打开所在文件夹')
        })
      })
      await addItem('song-properties', '歌曲属性', () => {
        useSongMenuStore.getState().openProperties(song)
      })
    }

    if (onMinimize) {
      await addSeparator()
      await addItem('minimize-window', '最小化', () => {
        onMinimize()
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
