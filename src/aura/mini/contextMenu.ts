import { isWindows } from '../../utils/platform'
import type { Song } from '../../types'
import { showAuraMiniPopupSongMenu } from './popup'
import { showAuraMiniSongMenuNative } from './nativeMenu'
import { openAuraFallbackMenu } from './fallbackMenu'
import type { MiniPopupMenuOptions } from '../../utils/miniPopupProtocol'

export type { MiniPopupMenuOptions as AuraMiniMenuOptions }

/**
 * Aura Mini 专属右键入口：
 * - Windows 走 Aura 自己的无边框弹窗（两级菜单 + 二级贴边面板）；
 * - macOS / Linux 走 Aura 自己的原生子菜单；
 * - 初始化失败退回 Aura 专属窗口内两级菜单。
 */
export async function showAuraMiniSongMenu(
  song: Song | null,
  options: MiniPopupMenuOptions
): Promise<void> {
  if (isWindows) {
    try {
      await showAuraMiniPopupSongMenu(song, options)
    } catch (err) {
      console.error('[aura] Windows 自定义菜单弹窗创建失败，退回窗口内菜单:', err)
      openAuraFallbackMenu(song, options)
    }
    return
  }
  await showAuraMiniSongMenuNative(song, options)
}
