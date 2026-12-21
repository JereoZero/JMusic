import { useEffect } from 'react'
import { colord } from 'colord'
import { usePlayerBarSurface, DEFAULT_PLAYER_BAR_SURFACE } from './usePlayerBarSurface'

export interface AlbumSurfaceVars {
  '--surface-0': string
  '--surface-1': string
  '--surface-2': string
  '--surface-3': string
  '--scrim': string
  '--scrim-soft': string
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
  return {
    '--surface-0': parsed.darken(0.03).toHex(),
    '--surface-1': hex,
    '--surface-2': parsed.lighten(0.04).toHex(),
    '--surface-3': parsed.lighten(0.075).toHex(),
    '--scrim': parsed.darken(0.02).alpha(0.72).toRgbString(),
    '--scrim-soft': parsed.darken(0.02).alpha(0.35).toRgbString(),
  }
}

const SURFACE_VAR_KEYS: Array<keyof AlbumSurfaceVars> = [
  '--surface-0',
  '--surface-1',
  '--surface-2',
  '--surface-3',
  '--scrim',
  '--scrim-soft',
]

/**
 * 把专辑表面色写到 documentElement，覆盖全应用（包括挂在 body 上的 portal 菜单 / 对话框）。
 * 使用 usePlayerBarSurface 自带的 320ms 平滑过渡，切歌时所有表面一起渐变，不跳色。
 */
export function useAlbumSurfaceTheme(duration = 320): void {
  const base = usePlayerBarSurface(duration)

  useEffect(() => {
    const vars = deriveAlbumSurfaceVars(base)
    const root = document.documentElement
    for (const key of SURFACE_VAR_KEYS) {
      root.style.setProperty(key, vars[key])
    }
  }, [base])

  useEffect(() => {
    return () => {
      const root = document.documentElement
      for (const key of SURFACE_VAR_KEYS) {
        root.style.removeProperty(key)
      }
    }
  }, [])
}
