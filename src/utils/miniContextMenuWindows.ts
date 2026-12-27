import { showMiniPopupSongMenu } from './miniPopup'
import { openMiniFallbackMenu, type MiniSongMenuOptions } from './miniContextMenuShared'
import type { Song } from '../types'

/**
 * Windows mini 右键菜单：使用独立的无边框透明小窗口渲染软件内自定义菜单与歌单选择面板，
 * 菜单锚定鼠标位置并可自然超出 mini 窗口；弹窗面板使用半透毛玻璃质感。
 * 仅在弹窗创建失败时退回窗口内主界面同款 SongContextMenu。
 */
export async function showMiniSongMenuWindows(
  song: Song | null,
  options: MiniSongMenuOptions
): Promise<void> {
  try {
    await showMiniPopupSongMenu(song, options)
  } catch (err) {
    console.error('[mini] Windows 自定义菜单弹窗创建失败，退回窗口内菜单:', err)
    openMiniFallbackMenu(song, options)
  }
}
