import { useSongMenuStore } from '../stores/songMenuStore'
import { toggleMiniLyricsPanel, toggleMiniQueuePanel } from '../stores/miniPanels'
import { useMiniLyricsStore } from '../stores/miniLyricsStore'
import { useMiniQueueStore } from '../stores/miniQueueStore'
import type { Song } from '../types'

/** Mini 右键菜单版本：标准版 / Aura 精简版 */
export type MiniContextMenuVariant = 'standard' | 'compact'

export interface MiniSongMenuOptions {
  /** 点击处的窗口内坐标：用于 HTML 兜底菜单定位与「新建歌单…」浮层的锚点 */
  x: number
  y: number
  /** 「返回主界面」动作（mini 模式下退出回正常主界面） */
  onBackToMain?: () => void
  /** mini 窗口提供的「最小化」动作（Windows / macOS；原生 Mini 走原生面板最小化） */
  onMinimize?: () => void
  /**
   * 原生 Mini（主窗口隐藏）专用：「新建歌单…」需要先打开主窗口才能看到表单，
   * 未提供时沿用默认的窗口内新建表单（普通 React Mini）。
   */
  onCreatePlaylist?: () => void
  /** 菜单版本：精简菜单（小窗歌词文案、Mac 不显示最小化、收藏按第一歌单呈现） */
  variant?: MiniContextMenuVariant
  /** 菜单底部版本信息（由调用方注入，共享菜单不反向依赖 Aura 模块） */
  versionLabel?: string
}

/** 原生菜单 / Windows 弹出窗口都失败时，退回窗口内 SongContextMenu */
export function openMiniFallbackMenu(song: Song | null, options: MiniSongMenuOptions): void {
  const { x, y, onBackToMain, onMinimize, variant, versionLabel } = options
  useSongMenuStore.getState().open({
    songs: song ? [song] : [],
    x,
    y,
    ...(onBackToMain ? { onBackToMain } : {}),
    ...(onMinimize ? { onMinimize } : {}),
    ...(variant && variant !== 'standard' ? { miniVariant: variant } : {}),
    ...(versionLabel ? { miniVersionLabel: versionLabel } : {}),
    onShowMiniQueue: toggleMiniQueuePanel,
    onToggleMiniLyrics: toggleMiniLyricsPanel,
    miniLyricsOpen: useMiniLyricsStore.getState().open,
    miniQueueOpen: useMiniQueueStore.getState().open,
  })
}
