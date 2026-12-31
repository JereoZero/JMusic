import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from '@tauri-apps/api/menu'
import { LogicalPosition } from '@tauri-apps/api/dpi'
import { toast } from 'sonner'
import { usePlaylistStore } from '../../stores/playlistStore'
import { useLibraryStore } from '../../stores/libraryStore'
import { toggleMiniLyricsPanel, toggleMiniQueuePanel } from '../../stores/miniPanels'
import { useMiniLyricsStore } from '../../stores/miniLyricsStore'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import { getLanguage } from '../../stores/languageStore'
import { translateUiText } from '../../i18n/translations'
import { setSongsLiked, addSongsToPlaylist, openAddSongsDialog } from '../../utils/songActions'
import { anchorFromPoint } from '../../utils/anchor'
import type { PlaylistSummary, Song } from '../../types'
import { switchMiniPlaylist, selectMiniMusicFolder } from './actions'
import { openAuraFallbackMenu } from './fallbackMenu'
import { useAuraFallbackMenuStore } from './fallbackMenuStore'
import type { MiniPopupMenuOptions } from '../../utils/miniPopupProtocol'

type NativeMenuEntry = MenuItem | CheckMenuItem | Submenu | PredefinedMenuItem

function nativeLabel(zh: string): string {
  return getLanguage() === 'en' ? translateUiText(zh) : zh
}

/** 原生菜单为阻塞式弹出：同一时间只允许一个构造/弹出流程，避免快速连点叠出多个菜单 */
let nativeMenuShowing = false

/**
 * Aura macOS / Linux Mini 右键原生菜单：
 * 小窗歌词 / 播放列表 → 切换歌单 ▸ / 加入歌单 ▸ → 设置 ▸；
 * 不包含最小化、返回主界面与版本信息。失败时退回 Aura 专属窗口内兜底菜单。
 */
export async function showAuraMiniSongMenuNative(
  song: Song | null,
  options: MiniPopupMenuOptions
): Promise<void> {
  if (nativeMenuShowing) return
  nativeMenuShowing = true
  try {
    await buildAndShowAuraMiniSongMenuNative(song, options)
  } finally {
    nativeMenuShowing = false
  }
}

async function buildAndShowAuraMiniSongMenuNative(
  song: Song | null,
  options: MiniPopupMenuOptions
): Promise<void> {
  const { x, y } = options
  try {
    const items: NativeMenuEntry[] = []
    const closeMenu = () => useAuraFallbackMenuStore.getState().close()
    const addItem = async (id: string, text: string, run: () => void) => {
      items.push(
        await MenuItem.new({
          id,
          text,
          action: () => {
            closeMenu()
            run()
          },
        })
      )
    }

    const lyricsOpen = useMiniLyricsStore.getState().open
    await addItem(
      'toggle-mini-lyrics',
      nativeLabel(lyricsOpen ? '隐藏小窗歌词' : '显示小窗歌词'),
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

    items.push(
      await Submenu.new({
        id: 'switch-playlist',
        text: nativeLabel('切换歌单'),
        items: await buildSwitchPlaylistItems(playlists, closeMenu),
      })
    )

    if (song) {
      items.push(
        await Submenu.new({
          id: 'add-to-playlist',
          text: nativeLabel('加入歌单'),
          items: await buildAddPlaylistItems(song, playlists, x, y, closeMenu),
        })
      )
    }

    items.push(await PredefinedMenuItem.new({ item: 'Separator' }))
    items.push(
      await Submenu.new({
        id: 'mini-settings',
        text: nativeLabel('设置'),
        items: [
          await MenuItem.new({
            id: 'mini-select-folder',
            text: nativeLabel('选择文件夹'),
            action: () => {
              closeMenu()
              void selectMiniMusicFolder()
            },
          }),
        ],
      })
    )

    const menu = await Menu.new({ items })
    try {
      await menu.popup(new LogicalPosition(Math.round(x), Math.round(y)))
    } finally {
      await menu.close().catch(() => {})
    }
  } catch (err) {
    console.error('[aura] 原生右键菜单创建失败，退回窗口内菜单:', err)
    openAuraFallbackMenu(song, options)
  }
}

async function buildSwitchPlaylistItems(
  playlists: PlaylistSummary[],
  closeMenu: () => void
): Promise<NativeMenuEntry[]> {
  const entries: NativeMenuEntry[] = [
    await MenuItem.new({
      id: 'mini-switch-liked',
      text: nativeLabel('我喜欢'),
      action: () => {
        closeMenu()
        void switchMiniPlaylist({ kind: 'liked' })
      },
    }),
    await MenuItem.new({
      id: 'mini-switch-local',
      text: nativeLabel('本地'),
      action: () => {
        closeMenu()
        void switchMiniPlaylist({ kind: 'local' })
      },
    }),
    await PredefinedMenuItem.new({ item: 'Separator' }),
  ]

  if (playlists.length === 0) {
    entries.push(
      await MenuItem.new({
        id: 'mini-switch-no-playlists',
        text: nativeLabel('还没有歌单'),
        enabled: false,
      })
    )
  }
  for (const playlist of playlists) {
    entries.push(
      await MenuItem.new({
        id: `mini-switch-playlist-${playlist.id}`,
        text: playlist.name,
        action: () => {
          closeMenu()
          void switchMiniPlaylist({
            kind: 'playlist',
            playlistId: playlist.id,
            playlistName: playlist.name,
          })
        },
      })
    )
  }
  return entries
}

async function buildAddPlaylistItems(
  song: Song,
  playlists: PlaylistSummary[],
  x: number,
  y: number,
  closeMenu: () => void
): Promise<NativeMenuEntry[]> {
  const path = song.path
  const playlistItems: NativeMenuEntry[] = []
  const liked = useLibraryStore.getState().likedPaths.has(path)
  playlistItems.push(
    await CheckMenuItem.new({
      id: 'mini-add-liked',
      text: nativeLabel('我喜欢'),
      checked: liked,
      enabled: !liked,
      action: () => {
        closeMenu()
        void addSongToLiked(path)
      },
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
          closeMenu()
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
        closeMenu()
        // 新建表单本身很窄可容纳；只在 mini 里避开狭小的歌单选择列表
        openAddSongsDialog([path], anchorFromPoint(x, y), true)
      },
    })
  )
  return playlistItems
}

async function addSongToLiked(path: string): Promise<void> {
  try {
    await setSongsLiked([path], true, { silent: true })
    toast.success('已添加到「我喜欢」')
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '添加到喜欢失败')
  }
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
