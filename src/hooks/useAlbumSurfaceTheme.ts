import { useEffect } from 'react'
import { colord } from 'colord'
import { DEFAULT_PLAYER_BAR_SURFACE } from './playerBarSurfaceDefaults'
import { useAlbumSurfaceBase } from './albumSurfaceChannel'
import {
  clearAlbumSurfaceVarsFromRoot,
  writeAlbumSurfaceVarsToRoot,
} from '../utils/themeRootWriter'

export interface AlbumSurfaceVars {
  '--surface-0': string
  '--surface-1': string
  '--surface-2': string
  '--surface-3': string
  '--scrim': string
  '--scrim-soft': string
  /** 不透明的专辑表面色备份：整屏背景主题据此派生半透明玻璃表面，避免变量自引用 */
  '--theme-surface-0': string
  '--theme-surface-1': string
  '--theme-surface-2': string
  '--theme-surface-3': string
}

/**
 * 从底边栏同源的专辑色推导整套中性表面色。
 * 原先的 --surface-* / 弹窗遮罩是固定黑灰，现在统一带当前专辑的色相与饱和度，
 * 这样设置分段器、卡片、菜单、对话框、隐藏页说明条都会跟随专辑色，而不是发灰发黑。
 */
export function deriveAlbumSurfaceVars(base: string): AlbumSurfaceVars {
  const parsed = colord(base)
  if (!parsed.isValid()) {
    return deriveAlbumSurfaceVars(DEFAULT_PLAYER_BAR_SURFACE)
  }
  const hex = parsed.toHex()
  const surface0 = parsed.darken(0.03).toHex()
  const surface2 = parsed.lighten(0.04).toHex()
  const surface3 = parsed.lighten(0.075).toHex()
  return {
    '--surface-0': surface0,
    '--surface-1': hex,
    '--surface-2': surface2,
    '--surface-3': surface3,
    '--scrim': parsed.darken(0.02).alpha(0.72).toRgbString(),
    '--scrim-soft': parsed.darken(0.02).alpha(0.35).toRgbString(),
    '--theme-surface-0': surface0,
    '--theme-surface-1': hex,
    '--theme-surface-2': surface2,
    '--theme-surface-3': surface3,
  }
}

/**
 * 把专辑主题色备与遮罩写到 documentElement，覆盖全应用（包括挂在 body 上的 portal 菜单 / 对话框）。
 * --surface-* 由 CSS 按当前主题从 --theme-surface-* 派生；切歌时所有颜色一起平滑过渡，不跳色。
 *
 * 颜色基准由全局单例驱动器（`useAlbumSurfaceBase`）提供，写入统一走 themeRootWriter，
 * 与 ThemeShellSync 的主题类 / dataset 写入收口到同一套入口。
 */
export function useAlbumSurfaceTheme(duration = 320): void {
  // 基准色由全局单例驱动器提供（整应用一份 RAF），写入统一走 themeRootWriter
  const base = useAlbumSurfaceBase(duration)

  useEffect(() => {
    const vars = deriveAlbumSurfaceVars(base)
    writeAlbumSurfaceVarsToRoot(document.documentElement, vars)
  }, [base])

  useEffect(() => {
    return () => clearAlbumSurfaceVarsFromRoot(document.documentElement)
  }, [])
}
