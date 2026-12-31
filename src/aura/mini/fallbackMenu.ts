import { toggleMiniLyricsPanel, toggleMiniQueuePanel } from '../../stores/miniPanels'
import { useMiniLyricsStore } from '../../stores/miniLyricsStore'
import { useMiniQueueStore } from '../../stores/miniQueueStore'
import type { Song } from '../../types'
import { useAuraFallbackMenuStore } from './fallbackMenuStore'
import type { MiniPopupMenuOptions } from '../../utils/miniPopupProtocol'

/** 原生菜单 / Windows 弹窗都失败时，退回 Aura 专属窗口内两级菜单。 */
export function openAuraFallbackMenu(song: Song | null, options: MiniPopupMenuOptions): void {
  useAuraFallbackMenuStore.getState().open({
    songs: song ? [song] : [],
    x: options.x,
    y: options.y,
    onShowMiniQueue: toggleMiniQueuePanel,
    onToggleMiniLyrics: toggleMiniLyricsPanel,
    miniLyricsOpen: useMiniLyricsStore.getState().open,
    miniQueueOpen: useMiniQueueStore.getState().open,
  })
}
