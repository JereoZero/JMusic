import {
  THEMES,
  DEFAULT_THEME_ID,
  DEFAULT_CUSTOM_COLOR,
  CUSTOM_THEME_ID,
  ADAPTIVE_THEME_ID,
  isThemeId,
  isThemeSelection,
  normalizeHex,
  ensureReadableAccent,
  type ThemeSelection,
} from '../config/themes'
import {
  DEFAULT_MAIN_BACKGROUND_MODE,
  NO_COVER_BACKGROUND_ACCENT,
  NO_COVER_BACKGROUND_BASE,
  getBackgroundTone,
  getMainBackgroundKind,
  isMainBackgroundMode,
  type MainBackgroundMode,
} from './mainBackground'
import { writePrimaryColorToRoot, writeThemeShellToRoot } from './themeRootWriter'
import { readStorageString } from './storage'
import { IS_PRO_EDITION } from '../config/edition'

/**
 * 主题 / 背景持久化的首帧引导与共享裁决纯函数。
 *
 * 背景：此前 `main.tsx` 渲染前内联解析 `theme-storage`，而 `themeStore` 的 persist `merge`
 * 另有一套裁决；`backgroundStore` 的 `migrate/merge` 又是第三套。这里把持久化状态的
 * 「读档 → 裁决 → 回退」统一成一组纯函数，store 的 persist 选项与渲染前引导共用同一套规则，
 * 避免两套解析漂移造成首帧跳色。
 */

function readLocalStorage(key: string): string | null {
  return readStorageString('local', key)
}

// ---------------------------------------------------------------------------
// 主题（primary-color）
// ---------------------------------------------------------------------------

export const THEME_STORAGE_KEY = 'theme-storage'

export interface PersistedThemeState {
  currentThemeId: ThemeSelection
  customColor: string
}

/**
 * 裁决持久化的主题选择与自定义色，与 `themeStore` persist `merge` 完全同一规则：
 * - 未知 / 缺失的 `currentThemeId` 回退「随专辑」（ADAPTIVE），而不是默认预设
 * - 自定义色非法时回退默认自定义色
 */
export function resolvePersistedThemeState(persisted: unknown): PersistedThemeState {
  const saved = (persisted ?? {}) as Partial<{
    currentThemeId: unknown
    customColor: unknown
  }>
  const currentThemeId: ThemeSelection = isThemeSelection(saved.currentThemeId)
    ? saved.currentThemeId
    : ADAPTIVE_THEME_ID
  const customColor =
    normalizeHex(typeof saved.customColor === 'string' ? saved.customColor : null) ??
    DEFAULT_CUSTOM_COLOR
  return { currentThemeId, customColor }
}

export interface PrimaryColorInput {
  currentThemeId: ThemeSelection
  customColor: string
  adaptiveColor?: string | null
}

/** 未做可读性换算的基础主题色：预设走表、自定义走 customColor、随专辑走 adaptiveColor */
export function resolveBasePrimaryColor(state: PrimaryColorInput): string {
  if (state.currentThemeId === CUSTOM_THEME_ID) {
    return normalizeHex(state.customColor) ?? DEFAULT_CUSTOM_COLOR
  }
  if (state.currentThemeId === ADAPTIVE_THEME_ID) {
    // 没有封面（或封面是灰阶）时回退默认蓝色
    return normalizeHex(state.adaptiveColor) ?? THEMES[DEFAULT_THEME_ID].primary
  }
  if (isThemeId(state.currentThemeId)) {
    return THEMES[state.currentThemeId].primary
  }
  return THEMES[DEFAULT_THEME_ID].primary
}

/** 统一主色：过亮的自定义色 / 封面色压暗到白字可读基线；未知 id 兜底默认蓝色 */
export function resolvePrimaryColor(state: PrimaryColorInput): string {
  return ensureReadableAccent(resolveBasePrimaryColor(state))
}

/** 从 localStorage 读取并裁决主题状态；坏 JSON / 缺字段按空持久化处理 */
export function readStoredThemeState(): PersistedThemeState {
  const raw = readLocalStorage(THEME_STORAGE_KEY)
  if (!raw) return resolvePersistedThemeState(null)
  let parsed: { state?: unknown }
  try {
    parsed = JSON.parse(raw)
  } catch {
    return resolvePersistedThemeState(null)
  }
  return resolvePersistedThemeState(parsed.state ?? parsed)
}

// ---------------------------------------------------------------------------
// 背景壳层（mode / glass / 类 / dataset）
// ---------------------------------------------------------------------------

export const MAIN_BACKGROUND_STORAGE_KEY = 'main-background-storage'
/** v5：背景主题内部 id 收敛为 gradient / blur，旧 v4 存档在读取时显式迁移 */
export const MAIN_BACKGROUND_STORAGE_VERSION = 5
const LEGACY_MAIN_BACKGROUND_STORAGE_VERSION = 4
export const DEFAULT_MAIN_BACKGROUND_GLASS = false
export const DEFAULT_LOGO_FOLLOW_THEME = true

interface SavedBackground {
  mode?: unknown
  glass?: unknown
}

/**
 * v4 旧值 → 保留后的基础主题：
 * - 渐变 1 / 渐变 2 → 渐变（原第一档视觉）
 * - 模糊 1（blur-2）/ 模糊 2（blur-1）→ 模糊（原界面「模糊 1」视觉）
 * - liquid-glass：Pro 保留；标准 / Aura 不在有效选项内，回退默认「渐变」
 */
const LEGACY_BACKGROUND_MODE_MAP: Record<string, MainBackgroundMode> = {
  'gradient-1': 'gradient',
  'gradient-2': 'gradient',
  'blur-1': 'blur',
  'blur-2': 'blur',
  'liquid-glass': 'liquid-glass',
}

/** 当前背景主题校验：有效值保留，旧 id 迁移，未知值回退默认「渐变」 */
export function resolveValidatedBackgroundMode(mode: unknown): MainBackgroundMode {
  if (isMainBackgroundMode(mode)) return mode
  const mapped = typeof mode === 'string' ? LEGACY_BACKGROUND_MODE_MAP[mode] : undefined
  if (mapped && isMainBackgroundMode(mapped)) return mapped
  return DEFAULT_MAIN_BACKGROUND_MODE
}

/**
 * 裁决持久化玻璃开关：
 * - 仅 Pro 版保留「液态玻璃质感」；标准 / Aura 无论旧存档如何均强制关闭
 * - Pro 版显式布尔值直接采用，缺失时回退到传入的 fallback（store 内为当前值，首帧为默认值）
 */
export function resolvePersistedBackgroundGlass(saved: unknown, fallbackGlass: boolean): boolean {
  if (!IS_PRO_EDITION) return false
  const s = (saved ?? {}) as SavedBackground
  return typeof s.glass === 'boolean' ? s.glass : fallbackGlass
}

export interface PersistedBackgroundShell {
  mode: MainBackgroundMode
  glass: boolean
}

/** 从 localStorage 读取并裁决背景壳层状态（未知值回退默认） */
export function readStoredBackgroundShell(): PersistedBackgroundShell {
  const fallback: PersistedBackgroundShell = {
    mode: DEFAULT_MAIN_BACKGROUND_MODE,
    glass: DEFAULT_MAIN_BACKGROUND_GLASS,
  }
  const raw = readLocalStorage(MAIN_BACKGROUND_STORAGE_KEY)
  if (!raw) return fallback
  let parsed: { state?: unknown; version?: number }
  try {
    parsed = JSON.parse(raw)
  } catch {
    return fallback
  }
  if (
    parsed.version !== MAIN_BACKGROUND_STORAGE_VERSION &&
    parsed.version !== LEGACY_MAIN_BACKGROUND_STORAGE_VERSION
  ) {
    return fallback
  }
  const saved = (parsed.state ?? parsed) as SavedBackground
  const mode = resolveValidatedBackgroundMode(saved.mode)
  const glass = resolvePersistedBackgroundGlass(saved, DEFAULT_MAIN_BACKGROUND_GLASS)
  return { mode, glass }
}

/**
 * 渲染前引导：把首帧 primary-color 与背景壳层 class/dataset 写到 `<html>`，
 * 消除 React 挂载前按默认平面主题绘制的首帧闪烁。
 *
 * @param applyShell 为 false 时只写主色（用于独立 mini 弹窗，背景由弹窗组件自管）
 */
export function applyInitialThemeAndShell(
  root: HTMLElement,
  options?: { applyShell?: boolean }
): void {
  const { currentThemeId, customColor } = readStoredThemeState()
  const primary = resolvePrimaryColor({ currentThemeId, customColor, adaptiveColor: null })
  writePrimaryColorToRoot(root, primary)

  if (options?.applyShell === false) return

  const { mode, glass } = readStoredBackgroundShell()
  const kind = getMainBackgroundKind(mode)
  const isThemeBackground = kind !== 'plane'
  // 首帧尚无封面：按无封面兜底背景 / 强调色估算 tone；React 挂载后 ThemeShellSync 按运行时背景重算
  const tone = getBackgroundTone({
    mode,
    base: NO_COVER_BACKGROUND_BASE,
    accent: NO_COVER_BACKGROUND_ACCENT,
  })
  writeThemeShellToRoot(root, { mode, glass, kind, tone, isThemeBackground })
}
