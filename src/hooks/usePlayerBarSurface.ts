import type { CSSProperties } from 'react'
import { colord } from 'colord'
import { useCoverStore } from '../stores/coverStore'
import { useSmoothedColor } from './useSmoothedColor'
import { useBackgroundStore } from '../stores/backgroundStore'
import { getMainBackgroundKind } from '../utils/mainBackground'

/** 底边栏在无专辑色时的默认表面色（与 --surface-1 一致） */
export const DEFAULT_PLAYER_BAR_SURFACE = '#111114'

/**
 * 与底边栏（PlayerBar）同源、同深度的专辑色表面。
 *
 * 直接读取 coverStore 里给底栏用的 colors.playerBar（从封面主色推导的深色阶），
 * 并用 useSmoothedColor 平滑过渡：
 * - 新歌取色还没完成时保持上一首的颜色，不闪回默认灰
 * - 最终确认没有可用颜色时回到与底栏一致的默认表面色
 */
export function usePlayerBarSurface(duration = 320): string {
  const playerBar = useCoverStore((s) => s.colors.playerBar)
  const colorsPath = useCoverStore((s) => s.colorsPath)
  const path = useCoverStore((s) => s.path)
  const resolved =
    playerBar ?? (path !== null && colorsPath === path ? DEFAULT_PLAYER_BAR_SURFACE : null)
  return useSmoothedColor(resolved, DEFAULT_PLAYER_BAR_SURFACE, duration)
}

/**
 * 在底栏深度的表面上抬一档（用于搜索框聚焦态、浮层内占位封面等需要与底色拉开层级的小块）。
 * 返回 hex；输入非法时退回 fallback。
 */
export function raisedPlayerBarSurface(base: string, amount = 0.055, fallback = '#1e1e23'): string {
  const parsed = colord(base)
  return parsed.isValid() ? parsed.lighten(amount).toHex() : fallback
}

/**
 * 把 `--surface-2 / --surface-3` 局部覆盖成底边栏深度（及上抬一档），
 * 让内部沿用现有 `bg-[var(--surface-2)]` / `focus:bg-[var(--surface-3)]` 的工具类自动换色。
 */
export function usePlayerBarSurfaceVars(duration = 320): CSSProperties {
  const surface = usePlayerBarSurface(duration)
  const mode = useBackgroundStore((s) => s.mode)
  const glass = useBackgroundStore((s) => s.glass)
  // 平面 1 / 2（且未开玻璃）继续沿用旧版底栏同源表面；
  // 渐变 / 模糊 / 玻璃主题把表面层交给 ThemeShellSync 挂到 html 的 CSS 变量统一派生。
  if (getMainBackgroundKind(mode) !== 'plane' || glass) return {}
  return {
    '--surface-2': surface,
    '--surface-3': raisedPlayerBarSurface(surface),
  } as CSSProperties
}
