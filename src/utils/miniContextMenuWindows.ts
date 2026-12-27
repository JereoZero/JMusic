import { openMiniFallbackMenu, type MiniSongMenuOptions } from './miniContextMenuShared'
import type { Song } from '../types'

/**
 * Windows mini 右键菜单：直接在 mini 窗口内渲染与主界面相同的 SongContextMenu。
 * 不再使用独立的纯色弹窗，因此能复用 `.theme-overlay` 的 backdrop-filter 与半透明
 * `--surface-2`，右键菜单直接模糊背后的专辑封面，观感与主界面右键菜单一致。
 * 菜单与应用内「加入歌单」浮层都会由现有定位逻辑夹在 mini 窗口内，超出时可滚动。
 */
export async function showMiniSongMenuWindows(
  song: Song | null,
  options: MiniSongMenuOptions
): Promise<void> {
  openMiniFallbackMenu(song, options)
}
