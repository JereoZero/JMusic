import { describe, it, expect } from 'vitest'
import {
  DEFAULT_LOGO_FOLLOW_THEME,
  DEFAULT_MAIN_BACKGROUND_GLASS,
  HIDDEN_FEATURE_OPTIONS,
  MAIN_BACKGROUND_STORAGE_VERSION,
  useBackgroundStore,
} from '../backgroundStore'
import { DEFAULT_MAIN_BACKGROUND_MODE } from '../../utils/mainBackground'

describe('backgroundStore', () => {
  it('首次使用默认主题为渐变 1，玻璃默认关闭，Logo 跟随主题默认开启，平面主题小开关默认关闭，macOS 原生材质默认开启', () => {
    expect(MAIN_BACKGROUND_STORAGE_VERSION).toBe(4)
    expect(DEFAULT_MAIN_BACKGROUND_MODE).toBe('gradient-1')
    expect(DEFAULT_MAIN_BACKGROUND_GLASS).toBe(false)
    expect(useBackgroundStore.getInitialState().mode).toBe('gradient-1')
    expect(useBackgroundStore.getInitialState().glass).toBe(false)
    expect(DEFAULT_LOGO_FOLLOW_THEME).toBe(true)
    expect(useBackgroundStore.getInitialState().logoFollowTheme).toBe(true)
    expect(useBackgroundStore.getInitialState().hiddenFeatures).toEqual({
      'plane-1': false,
      'plane-2': false,
      'native-material': true,
    })
    const nativeOption = HIDDEN_FEATURE_OPTIONS.find((option) => option.id === 'native-material')
    expect(nativeOption?.macOSOnly).toBe(true)
  })

  it('当前格式字段校验：有效值保留，未知档位回退默认，旧版本 migrate 已移除', () => {
    const options = useBackgroundStore.persist.getOptions()
    expect(options.migrate).toBeUndefined()
    const merge = options.merge
    expect(merge).toBeTruthy()
    const current = useBackgroundStore.getState()

    const merged = merge!(
      {
        mode: 'plane-2',
        glass: true,
        logoFollowTheme: false,
        hiddenFeatures: { 'native-material': false },
      },
      current
    )
    expect(merged.mode).toBe('plane-2')
    expect(merged.glass).toBe(true)
    expect(merged.logoFollowTheme).toBe(false)
    expect(merged.hiddenFeatures).toEqual({
      'plane-1': false,
      'plane-2': false,
      'native-material': false,
    })

    const invalid = merge!({ mode: 'default', glass: 'bad' }, current)
    expect(invalid.mode).toBe(DEFAULT_MAIN_BACKGROUND_MODE)
    expect(invalid.glass).toBe(current.glass)
  })
})
