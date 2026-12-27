import { useDisplayCoverColors } from './useDisplayCoverColors'
import { NO_COVER_BACKGROUND_BASE } from '../utils/mainBackground'

export interface ShellBackgroundColors {
  mainBgColor: string
  sidebarBgColor?: string
  playerBarBgColor?: string
}

/**
 * 主容器 / 侧栏 / 底栏共用的专辑底色。
 * 统一走 useDisplayCoverColors：切歌取色 pending 期间保留上一首已解析配色，
 * 不走原始 coverStore.colors，避免回退默认色/undefined 造成闪动。
 */
export function useShellBackgroundColors(): ShellBackgroundColors {
  const colors = useDisplayCoverColors()
  return {
    mainBgColor: colors.main ?? NO_COVER_BACKGROUND_BASE,
    sidebarBgColor: colors.sidebar ?? undefined,
    playerBarBgColor: colors.playerBar ?? undefined,
  }
}
