import { describe, it, expect, beforeEach } from 'vitest'
import {
  useThemeStore,
  selectPrimaryColor,
  getPrimaryColor,
  resolvePrimaryColor,
} from '../themeStore'
import {
  THEMES,
  DEFAULT_THEME_ID,
  DEFAULT_CUSTOM_COLOR,
  CUSTOM_THEME_ID,
  ADAPTIVE_THEME_ID,
  ensureReadableAccent,
  whiteContrastRatio,
  MIN_WHITE_ACCENT_CONTRAST,
} from '../../config/themes'

// 模块加载完成时的初始选择：默认应为「随专辑」
const INITIAL_SELECTION = useThemeStore.getState().currentThemeId

describe('themeStore', () => {
  beforeEach(() => {
    useThemeStore.setState({
      currentThemeId: DEFAULT_THEME_ID,
      customColor: DEFAULT_CUSTOM_COLOR,
      adaptiveColor: null,
    })
  })

  describe('预设主题', () => {
    it('默认选中「随专辑」，没有封面时主色回退蓝色', () => {
      // 模块级初始值（beforeEach 之前读取，避免被测试自身的 setState 覆盖）
      expect(INITIAL_SELECTION).toBe(ADAPTIVE_THEME_ID)
      expect(
        resolvePrimaryColor({
          currentThemeId: INITIAL_SELECTION,
          customColor: DEFAULT_CUSTOM_COLOR,
        })
      ).toBe(THEMES.blue.primary)
    })

    it('setTheme 切换到指定预设', () => {
      useThemeStore.getState().setTheme('neonGreen')
      expect(useThemeStore.getState().currentThemeId).toBe('neonGreen')
      expect(getPrimaryColor()).toBe(THEMES.neonGreen.primary)
    })

    it('切回预设后自定义色仍然保留', () => {
      useThemeStore.getState().setCustomColor('#123456')
      useThemeStore.getState().setTheme('orange')
      expect(getPrimaryColor()).toBe(THEMES.orange.primary)
      expect(useThemeStore.getState().customColor).toBe('#123456')
    })
  })

  describe('白字可读性保护', () => {
    it('已移除亮度档位，预设色保持原色不被额外压暗', () => {
      expect('themeBrightness' in useThemeStore.getState()).toBe(false)
      expect(getPrimaryColor()).toBe(THEMES.blue.primary)
      useThemeStore.getState().setTheme('orange')
      expect(getPrimaryColor()).toBe(THEMES.orange.primary)
      useThemeStore.getState().setTheme('neonGreen')
      expect(getPrimaryColor()).toBe(THEMES.neonGreen.primary)
    })

    it('过亮的自定义色只在实际应用时压暗，原始色号仍保留供展示', () => {
      useThemeStore.getState().setCustomColor('#ffff00')
      expect(useThemeStore.getState().customColor).toBe('#ffff00')
      const applied = getPrimaryColor()
      expect(applied).not.toBe('#ffff00')
      expect(applied).toBe(ensureReadableAccent('#ffff00'))
      expect(whiteContrastRatio(applied)).toBeGreaterThanOrEqual(MIN_WHITE_ACCENT_CONTRAST)
    })

    it('过亮的随专辑色同样自动压暗到可读基线', () => {
      useThemeStore.getState().setTheme('adaptive')
      useThemeStore.getState().setAdaptiveColor('#00ffff')
      const applied = getPrimaryColor()
      expect(applied).not.toBe('#00ffff')
      expect(whiteContrastRatio(applied)).toBeGreaterThanOrEqual(MIN_WHITE_ACCENT_CONTRAST)
    })

    it('偏暗且正常的自定义色原样应用', () => {
      useThemeStore.getState().setCustomColor('#123456')
      expect(getPrimaryColor()).toBe('#123456')
    })
  })

  describe('自定义色', () => {
    it('setCustomColor 立即应用并切到 custom', () => {
      useThemeStore.getState().setCustomColor('#ff0055')
      expect(useThemeStore.getState().currentThemeId).toBe(CUSTOM_THEME_ID)
      expect(getPrimaryColor()).toBe('#ff0055')
    })

    it('接受非 #RRGGBB 写法并归一化', () => {
      useThemeStore.getState().setCustomColor('rgb(255, 0, 85)')
      expect(useThemeStore.getState().customColor).toBe('#ff0055')
    })

    it('非法颜色被忽略，状态不变', () => {
      useThemeStore.getState().setTheme('orange')
      useThemeStore.getState().setCustomColor('这不是颜色')
      expect(useThemeStore.getState().currentThemeId).toBe('orange')
      expect(useThemeStore.getState().customColor).toBe(DEFAULT_CUSTOM_COLOR)
    })

    it('custom 但 customColor 非法时兜底为默认自定义色', () => {
      expect(resolvePrimaryColor({ currentThemeId: CUSTOM_THEME_ID, customColor: 'garbage' })).toBe(
        DEFAULT_CUSTOM_COLOR
      )
    })
  })

  describe('随专辑变色', () => {
    it('选中 adaptive 后主色取封面色', () => {
      useThemeStore.getState().setTheme('adaptive')
      useThemeStore.getState().setAdaptiveColor('#ff3d81')
      expect(getPrimaryColor()).toBe('#ff3d81')
    })

    it('没有封面（adaptiveColor 为 null）时回退默认蓝色', () => {
      useThemeStore.getState().setTheme('adaptive')
      useThemeStore.getState().setAdaptiveColor(null)
      expect(getPrimaryColor()).toBe(THEMES[DEFAULT_THEME_ID].primary)
    })

    it('非法封面色也回退默认蓝色', () => {
      expect(
        resolvePrimaryColor({
          currentThemeId: 'adaptive',
          customColor: DEFAULT_CUSTOM_COLOR,
          adaptiveColor: 'garbage',
        })
      ).toBe(THEMES[DEFAULT_THEME_ID].primary)
    })

    it('未选中 adaptive 时封面色不影响主色', () => {
      useThemeStore.getState().setTheme('orange')
      useThemeStore.getState().setAdaptiveColor('#ff3d81')
      expect(getPrimaryColor()).toBe(THEMES.orange.primary)
    })

    it('setAdaptiveColor 归一化颜色写法', () => {
      useThemeStore.getState().setAdaptiveColor('rgb(255, 61, 129)')
      expect(useThemeStore.getState().adaptiveColor).toBe('#ff3d81')
    })
  })

  describe('旧持久化数据兜底', () => {
    it('已下线的预设 id（卡其色 / 雾霾蓝 / 橄榄绿）回落到默认蓝色', () => {
      for (const legacy of ['khaki', 'grayBlue', 'oliveGreen']) {
        expect(
          resolvePrimaryColor({
            currentThemeId: legacy as never,
            customColor: DEFAULT_CUSTOM_COLOR,
          })
        ).toBe(THEMES[DEFAULT_THEME_ID].primary)
      }
    })

    it('完全未知的 id 也回落到默认蓝色', () => {
      expect(
        resolvePrimaryColor({ currentThemeId: 'nope' as never, customColor: DEFAULT_CUSTOM_COLOR })
      ).toBe(THEMES[DEFAULT_THEME_ID].primary)
    })
  })
})
