import { describe, it, expect, beforeEach } from 'vitest'
import { IS_PRO_EDITION } from '../../config/edition'
import { useThemeStore } from '../../stores/themeStore'
import { useBackgroundStore } from '../../stores/backgroundStore'
import {
  THEME_STORAGE_KEY,
  MAIN_BACKGROUND_STORAGE_KEY,
  resolvePersistedThemeState,
  resolvePrimaryColor,
  readStoredThemeState,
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

  it('未知主题 id 回退「随专辑」，而非默认预设', () => {
    for (const unknown of ['khaki', 'grayBlue', 'oliveGreen', 'nope']) {
      expect(
        resolvePersistedThemeState({ currentThemeId: unknown, customColor: DEFAULT_CUSTOM_COLOR })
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
  it('档位校验：新 id 与平面保留；旧 id 迁移到保留后的「渐变」或「模糊」；标准/Aura 的 liquid-glass 回退「渐变」', () => {
    for (const mode of ['plane-1', 'plane-2', 'gradient', 'blur']) {
      expect(resolveValidatedBackgroundMode(mode)).toBe(mode)
    }
    expect(resolveValidatedBackgroundMode('gradient-1')).toBe('gradient')
    expect(resolveValidatedBackgroundMode('gradient-2')).toBe('gradient')
    expect(resolveValidatedBackgroundMode('blur-1')).toBe('blur')
    expect(resolveValidatedBackgroundMode('blur-2')).toBe('blur')
    expect(resolveValidatedBackgroundMode('liquid-glass')).toBe(
      IS_PRO_EDITION ? 'liquid-glass' : DEFAULT_MAIN_BACKGROUND_MODE
    )
    expect(resolveValidatedBackgroundMode('unknown')).toBe(DEFAULT_MAIN_BACKGROUND_MODE)
    expect(resolveValidatedBackgroundMode('default')).toBe(DEFAULT_MAIN_BACKGROUND_MODE)
  })

  it('玻璃开关：仅 Pro 版保留，标准版 / Aura 无论旧值如何均强制关闭', () => {
    expect(resolvePersistedBackgroundGlass({ glass: true }, false)).toBe(IS_PRO_EDITION)
    expect(resolvePersistedBackgroundGlass({ glass: false }, true)).toBe(false)
    expect(resolvePersistedBackgroundGlass({ mode: 'unknown' }, false)).toBe(false)
    expect(resolvePersistedBackgroundGlass({ mode: 'plane-1' }, true)).toBe(IS_PRO_EDITION)
  })

  it('readStoredBackgroundShell：支持 v5 新值与 v4 旧值迁移，坏 JSON / 更早版本 / 未知值回退默认', () => {
    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'gradient-2' }, 2)
    expect(readStoredBackgroundShell()).toEqual({
      mode: DEFAULT_MAIN_BACKGROUND_MODE,
      glass: false,
    })

    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'plane-1', glass: false }, 4)
    expect(readStoredBackgroundShell()).toEqual({ mode: 'plane-1', glass: false })

    for (const [legacy, expected] of [
      ['gradient-1', 'gradient'],
      ['gradient-2', 'gradient'],
      ['blur-1', 'blur'],
      ['blur-2', 'blur'],
    ] as const) {
      persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: legacy, glass: true }, 4)
      expect(readStoredBackgroundShell()).toEqual({
        mode: expected,
        glass: IS_PRO_EDITION,
      })
    }

    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'liquid-glass', glass: true }, 4)
    expect(readStoredBackgroundShell()).toEqual({
      mode: IS_PRO_EDITION ? 'liquid-glass' : 'gradient',
      glass: IS_PRO_EDITION,
    })

    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'blur', glass: true }, 5)
    expect(readStoredBackgroundShell()).toEqual({ mode: 'blur', glass: IS_PRO_EDITION })

    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'nope', glass: true }, 4)
    expect(readStoredBackgroundShell()).toEqual({
      mode: DEFAULT_MAIN_BACKGROUND_MODE,
      glass: IS_PRO_EDITION,
    })

    localStorage.setItem(MAIN_BACKGROUND_STORAGE_KEY, '{bad')
    expect(readStoredBackgroundShell()).toEqual({
      mode: DEFAULT_MAIN_BACKGROUND_MODE,
      glass: false,
    })
  })

  it('与 backgroundStore persist merge 结果一致：旧档位迁移、标准/Aura 不激活液态玻璃，玻璃保留当前值', () => {
    const merge = useBackgroundStore.persist.getOptions().merge
    expect(merge).toBeTruthy()
    const current = useBackgroundStore.getState()

    for (const [legacy, expected] of [
      ['gradient-1', 'gradient'],
      ['gradient-2', 'gradient'],
      ['blur-1', 'blur'],
      ['blur-2', 'blur'],
    ] as const) {
      const merged = merge!({ mode: legacy, glass: true }, current)
      expect(merged.mode).toBe(expected)
      expect(merged.glass).toBe(IS_PRO_EDITION)
    }

    const glass = merge!({ mode: 'liquid-glass', glass: true }, current)
    expect(glass.mode).toBe(IS_PRO_EDITION ? 'liquid-glass' : 'gradient')
    expect(glass.glass).toBe(IS_PRO_EDITION)

    const unknown = merge!({ mode: 'nope', glass: undefined }, current)
    expect(unknown.mode).toBe(DEFAULT_MAIN_BACKGROUND_MODE)
    expect(unknown.glass).toBe(current.glass)
    expect(unknown.logoFollowTheme).toBe(current.logoFollowTheme)
  })
})

describe('渲染前引导 applyInitialThemeAndShell', () => {
  it('主界面（v4 旧值）：React 挂载前迁移到保留后的「渐变」，标准/Aura 不挂玻璃壳层 class', () => {
    persistRaw(THEME_STORAGE_KEY, { currentThemeId: 'orange', customColor: '#123456' })
    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'gradient-2', glass: true }, 4)

    applyInitialThemeAndShell(root)

    expect(root.style.getPropertyValue('--primary-color')).toBe(THEMES.orange.primary)
    expect(root.classList.contains('main-bg-theme-shell')).toBe(true)
    expect(root.classList.contains('main-bg-glass-shell')).toBe(IS_PRO_EDITION)
    expect(root.dataset.mainBackgroundKind).toBe('gradient')
    expect(root.dataset.mainBackgroundMode).toBe('gradient')
    expect(root.dataset.mainBgTone).toBe(
      getBackgroundTone({
        mode: 'gradient',
        base: NO_COVER_BACKGROUND_BASE,
        accent: NO_COVER_BACKGROUND_ACCENT,
      })
    )
  })

  it('旧 v4 liquid-glass：Pro 保留主题与玻璃壳，标准/Aura 渲染前回退「渐变」且不激活玻璃壳', () => {
    persistRaw(MAIN_BACKGROUND_STORAGE_KEY, { mode: 'liquid-glass', glass: true }, 4)
    applyInitialThemeAndShell(root)
    expect(root.dataset.mainBackgroundMode).toBe(IS_PRO_EDITION ? 'liquid-glass' : 'gradient')
    expect(root.dataset.mainBackgroundKind).toBe(IS_PRO_EDITION ? 'glass' : 'gradient')
    expect(root.classList.contains('main-bg-glass-shell')).toBe(IS_PRO_EDITION)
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
