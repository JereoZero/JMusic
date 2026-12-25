import { describe, it, expect, beforeEach } from 'vitest'
import { useThemeStore } from '../../stores/themeStore'
import { useBackgroundStore } from '../../stores/backgroundStore'
import {
  THEME_STORAGE_KEY,
  MAIN_BACKGROUND_STORAGE_KEY,
  resolvePersistedThemeState,
  resolvePrimaryColor,
  readStoredThemeState,
  resolveLegacyBackgroundMode,
  resolveValidatedBackgroundMode,
  resolvePersistedBackgroundGlass,
  readStoredBackgroundShell,
  applyInitialThemeAndShell,
} from '../themeBootstrap'
import {
  THEMES,
  DEFAULT_CUSTOM_COLOR,
  CUSTOM_THEME_ID,
  ADAPTIVE_THEME_ID,
} from '../../config/themes'
import {
  DEFAULT_MAIN_BACKGROUND_MODE,
  NO_COVER_BACKGROUND_ACCENT,
  NO_COVER_BACKGROUND_BASE,
  getBackgroundTone,
} from '../mainBackground'

const root = document.documentElement

function persistRaw(key: string, state: unknown, version?: number): void {
  localStorage.setItem(key, JSON.stringify(version === undefined ? { state } : { state, version }))
}

beforeEach(() => {
  localStorage.clear()
  root.classList.remove('main-bg-theme-shell', 'main-bg-glass-shell')
  delete root.dataset.mainBackgroundKind
  delete root.dataset.mainBackgroundMode
  delete root.dataset.mainBgTone
  root.style.removeProperty('--primary-color')
})

describe('主题持久化裁决（与 themeStore persist merge 同源）', () => {
  it('有效预设 id 与合法自定义色原样保留', () => {
    expect(
      resolvePersistedThemeState({ currentThemeId: 'orange', customColor: '#123456' })
    ).toEqual({ currentThemeId: 'orange', customColor: '#123456' })
  })

  it('非法自定义色回退默认自定义色', () => {
    expect(
      resolvePersistedThemeState({ currentThemeId: CUSTOM_THEME_ID, customColor: 'garbage' })
        .customColor
    ).toBe(DEFAULT_CUSTOM_COLOR)
  })

  it('未知 / 已下线的旧主题 id 回退「随专辑」，而非默认预设', () => {
    for (const legacy of ['khaki', 'grayBlue', 'oliveGreen', 'nope']) {
      expect(
        resolvePersistedThemeState({ currentThemeId: legacy, customColor: DEFAULT_CUSTOM_COLOR })
          .currentThemeId
      ).toBe(ADAPTIVE_THEME_ID)
    }
  })

  it('缺失 / 空持久化时回退随专辑 + 默认自定义色', () => {
    expect(resolvePersistedThemeState(null)).toEqual({
      currentThemeId: ADAPTIVE_THEME_ID,
      customColor: DEFAULT_CUSTOM_COLOR,
    })
    expect(resolvePersistedThemeState({})).toEqual({
      currentThemeId: ADAPTIVE_THEME_ID,
      customColor: DEFAULT_CUSTOM_COLOR,
    })
  })

  it('主色：预设走主题表、随专辑无封面色回退默认蓝、自定义非法色兜底', () => {
    expect(
      resolvePrimaryColor({ currentThemeId: 'orange', customColor: DEFAULT_CUSTOM_COLOR })
    ).toBe(THEMES.orange.primary)
    expect(
      resolvePrimaryColor({ currentThemeId: ADAPTIVE_THEME_ID, customColor: DEFAULT_CUSTOM_COLOR })
    ).toBe(THEMES.blue.primary)
    expect(resolvePrimaryColor({ currentThemeId: CUSTOM_THEME_ID, customColor: 'garbage' })).toBe(
      DEFAULT_CUSTOM_COLOR
    )
  })

  it('readStoredThemeState：空存储 / 坏 JSON / 未知旧 id 均裁决一致', () => {
    expect(readStoredThemeState()).toEqual({
      currentThemeId: ADAPTIVE_THEME_ID,
      customColor: DEFAULT_CUSTOM_COLOR,
    })
    localStorage.setItem(THEME_STORAGE_KEY, '{not-json')
    expect(readStoredThemeState().currentThemeId).toBe(ADAPTIVE_THEME_ID)

    persistRaw(THEME_STORAGE_KEY, { currentThemeId: 'khaki', customColor: '#8b5cf6' })
    expect(readStoredThemeState().currentThemeId).toBe(ADAPTIVE_THEME_ID)

    persistRaw(THEME_STORAGE_KEY, { currentThemeId: 'neonGreen', customColor: '#112233' })
    expect(readStoredThemeState()).toEqual({
      currentThemeId: 'neonGreen',
      customColor: '#112233',
    })
  })

  it('与 themeStore persist merge 结果一致：未知旧 id / 坏色均回退到随专辑 + 默认自定义色', () => {
    const merge = useThemeStore.persist.getOptions().merge
    expect(merge).toBeTruthy()
    const current = useThemeStore.getState()
    const merged = merge!({ currentThemeId: 'khaki', customColor: 'bad' }, current)
    const expected = resolvePersistedThemeState({ currentThemeId: 'khaki', customColor: 'bad' })
    expect(merged.currentThemeId).toBe(expected.currentThemeId)
    expect(merged.customColor).toBe(expected.customColor)
    // adaptiveColor 保留运行时值，不被持久化覆盖
    expect(merged.adaptiveColor).toBe(current.adaptiveColor)
  })
})

describe('背景壳层持久化裁决（与 backgroundStore persist migrate/merge 同源）', () => {
  it('档位校验：有效档位保留，未知值回退默认渐变 1', () => {
    expect(resolveValidatedBackgroundMode('gradient-2')).toBe('gradient-2')
    expect(resolveValidatedBackgroundMode('plane-1')).toBe('plane-1')
    expect(resolveValidatedBackgroundMode('unknown')).toBe(DEFAULT_MAIN_BACKGROUND_MODE)
  })

  it('旧档位迁移：default/渐变/模糊收拢到新 6 档', () => {
    expect(resolveLegacyBackgroundMode('default')).toBe('plane-1')
    expect(resolveLegacyBackgroundMode('gradient-3')).toBe('gradient-2')
    expect(resolveLegacyBackgroundMode('blur-3')).toBe('blur-2')
    expect(resolveLegacyBackgroundMode(undefined)).toBe(DEFAULT_MAIN_BACKGROUND_MODE)
  })

  it('玻璃开关：显式布尔优先；旧版本旧渐变自动玻璃；新版本未存走 fallback', () => {
    expect(resolvePersistedBackgroundGlass({ glass: true }, 2, false)).toBe(true)
    expect(resolvePersistedBackgroundGlass({ mode: 'gradient-2' }, 2, false)).toBe(true)
    expect(resolvePersistedBackgroundGlass({ mode: 'blur-1' }, 2, false)).toBe(false)
    expect(resolvePersistedBackgroundGlass({ mode: 'unknown' }, 4, false)).toBe(false)
    expect(resolvePersistedBackgroundGlass({ mode: 'plane-1' }, 4, true)).toBe(true)
  })

  it('readStoredBackgroundShell：旧版本迁移 + 新版本校验 + 坏 JSON / 未知值回退', () => {
    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'gradient-2' }, 2)
    expect(readStoredBackgroundShell()).toEqual({ mode: 'gradient-2', glass: true })

    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'plane-1', glass: false }, 4)
    expect(readStoredBackgroundShell()).toEqual({ mode: 'plane-1', glass: false })

    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'nope', glass: true }, 4)
    expect(readStoredBackgroundShell()).toEqual({
      mode: DEFAULT_MAIN_BACKGROUND_MODE,
      glass: true,
    })

    localStorage.setItem(MAIN_BACKGROUND_STORAGE_KEY, '{bad')
    expect(readStoredBackgroundShell()).toEqual({
      mode: DEFAULT_MAIN_BACKGROUND_MODE,
      glass: false,
    })
  })

  it('与 backgroundStore persist merge 结果一致：未知档位回退默认，玻璃保留当前值', () => {
    const merge = useBackgroundStore.persist.getOptions().merge
    expect(merge).toBeTruthy()
    const current = useBackgroundStore.getState()
    const merged = merge!({ mode: 'nope', glass: undefined }, current)
    expect(merged.mode).toBe(DEFAULT_MAIN_BACKGROUND_MODE)
    expect(merged.glass).toBe(current.glass)
    expect(merged.logoFollowTheme).toBe(current.logoFollowTheme)
  })
})

describe('渲染前引导 applyInitialThemeAndShell', () => {
  it('主界面：React 挂载前写入 --primary-color 与背景壳层 class/dataset', () => {
    persistRaw(THEME_STORAGE_KEY, { currentThemeId: 'orange', customColor: '#123456' })
    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'gradient-1', glass: true }, 4)

    applyInitialThemeAndShell(root)

    expect(root.style.getPropertyValue('--primary-color')).toBe(THEMES.orange.primary)
    expect(root.classList.contains('main-bg-theme-shell')).toBe(true)
    expect(root.classList.contains('main-bg-glass-shell')).toBe(true)
    expect(root.dataset.mainBackgroundKind).toBe('gradient')
    expect(root.dataset.mainBackgroundMode).toBe('gradient-1')
    expect(root.dataset.mainBgTone).toBe(
      getBackgroundTone({
        mode: 'gradient-1',
        base: NO_COVER_BACKGROUND_BASE,
        accent: NO_COVER_BACKGROUND_ACCENT,
      })
    )
  })

  it('平面主题不挂主题壳层类，也不写 mainBgTone', () => {
    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'plane-2', glass: false }, 4)
    applyInitialThemeAndShell(root)
    expect(root.classList.contains('main-bg-theme-shell')).toBe(false)
    expect(root.classList.contains('main-bg-glass-shell')).toBe(false)
    expect(root.dataset.mainBackgroundKind).toBe('plane')
    expect(root.dataset.mainBackgroundMode).toBe('plane-2')
    expect(root.dataset.mainBgTone).toBeUndefined()
  })

  it('applyShell=false（miniPopup）：只写主色，不写背景壳层', () => {
    persistRaw(THEME_STORAGE_KEY, { currentThemeId: 'neonGreen', customColor: '#112233' })
    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'gradient-1', glass: true }, 4)
    applyInitialThemeAndShell(root, { applyShell: false })
    expect(root.style.getPropertyValue('--primary-color')).toBe(THEMES.neonGreen.primary)
    expect(root.classList.contains('main-bg-theme-shell')).toBe(false)
    expect(root.dataset.mainBackgroundMode).toBeUndefined()
  })

  it('无任何持久化时：主色与背景壳层按默认态就位', () => {
    applyInitialThemeAndShell(root)
    expect(root.style.getPropertyValue('--primary-color')).toBe(THEMES.blue.primary)
    expect(root.dataset.mainBackgroundMode).toBe(DEFAULT_MAIN_BACKGROUND_MODE)
    expect(root.dataset.mainBackgroundKind).toBe('gradient')
  })
})
