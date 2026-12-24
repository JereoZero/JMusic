import { showMiniPopupSongMenu } from './miniPopup'
import { openMiniFallbackMenu, type MiniSongMenuOptions } from './miniContextMenuShared'
import type { Song } from '../types'

/**
 * Windows mini 右键菜单：使用独立的无边框小窗口渲染软件内自定义菜单与歌单选择面板，
 * 能自然超出 320px 的 mini 窗口；创建失败时退回窗口内菜单。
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
