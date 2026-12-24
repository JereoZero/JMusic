import { isWindows } from './platform'
import { showMiniSongMenuWindows } from './miniContextMenuWindows'
import { showMiniSongMenuNative } from './miniContextMenuNative'
import type { MiniSongMenuOptions } from './miniContextMenuShared'
import type { Song } from '../types'

export type { MiniSongMenuOptions }

/**
 * mini 模式专属歌曲右键菜单分发入口：
 * - Windows 走独立无边框弹窗（可超出 mini 窗口，样式与主界面一致）；
 * - macOS / Linux 走系统原生菜单（Tauri Menu.popup），失败时退回窗口内菜单。
 * 平台实现分别位于 miniContextMenuWindows.ts / miniContextMenuNative.ts，互不引用。
 */
export async function showMiniSongMenu(
  song: Song | null,
  options: MiniSongMenuOptions
): Promise<void> {
  if (isWindows) {
    await showMiniSongMenuWindows(song, options)
    return
  }
  await showMiniSongMenuNative(song, options)
}
