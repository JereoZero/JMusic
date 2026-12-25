import type { AlbumSurfaceVars } from '../hooks/useAlbumSurfaceTheme'
import type { MainBackgroundKind, MainBackgroundMode } from './mainBackground'

/**
 * documentElement（<html>）主题状态的统一写入入口。
 *
 * 原先 `ThemeShellSync`（主题类 / dataset）与 `useAlbumSurfaceTheme`（`--theme-surface-*` /
 * `--scrim*`）各自直接操作 root.style / classList / dataset，两套写入分散在不同模块。
 * 这里收口为同一组纯函数：所有对 <html> 的主题类、dataset 与表面变量写入都经过这里，
 * 避免两处各写一套、互相覆盖；CSS 变量的派生关系与现有视觉语义保持不变。
 */

export interface ThemeShellState {
  mode: MainBackgroundMode
  glass: boolean
  kind: MainBackgroundKind
  tone: 'bright' | 'mid' | 'dark'
  isThemeBackground: boolean
}

/** 把背景档位 / 玻璃开关 / 主题壳层类与 dataset 写到 <html> */
export function writeThemeShellToRoot(root: HTMLElement, state: ThemeShellState): void {
  root.classList.toggle('main-bg-theme-shell', state.isThemeBackground)
  root.classList.toggle('main-bg-glass-shell', state.glass)
  root.dataset.mainBackgroundKind = state.kind
  root.dataset.mainBackgroundMode = state.mode
  if (state.isThemeBackground) {
    root.dataset.mainBgTone = state.tone
  } else {
    delete root.dataset.mainBgTone
  }
}

/** 清空主题壳层在 <html> 上留下的类与 dataset（卸载时调用） */
export function clearThemeShellFromRoot(root: HTMLElement): void {
  root.classList.remove('main-bg-theme-shell', 'main-bg-glass-shell')
  delete root.dataset.mainBackgroundKind
  delete root.dataset.mainBackgroundMode
  delete root.dataset.mainBgTone
}

/** 需要写到 <html> 的专辑表面变量键（--surface-* 仍由 CSS 按主题从 --theme-surface-* 派生） */
const SURFACE_VAR_KEYS: Array<keyof AlbumSurfaceVars> = [
  '--scrim',
  '--scrim-soft',
  '--theme-surface-0',
  '--theme-surface-1',
  '--theme-surface-2',
  '--theme-surface-3',
]

/** 把专辑色备与遮罩变量写到 <html>，覆盖全应用（含挂到 body 的 portal 菜单 / 对话框） */
export function writeAlbumSurfaceVarsToRoot(root: HTMLElement, vars: AlbumSurfaceVars): void {
  for (const key of SURFACE_VAR_KEYS) {
    root.style.setProperty(key, vars[key])
  }
}

/** 卸载时清掉专辑表面变量，避免残留到下一段主题状态 */
export function clearAlbumSurfaceVarsFromRoot(root: HTMLElement): void {
  for (const key of SURFACE_VAR_KEYS) {
    root.style.removeProperty(key)
  }
}

/** 把当前主色写到 <html> 的 --primary-color */
export function writePrimaryColorToRoot(root: HTMLElement, color: string): void {
  root.style.setProperty('--primary-color', color)
}
