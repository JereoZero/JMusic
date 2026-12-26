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
  it('首次使用默认主题为渐变 1，玻璃默认关闭，Logo 跟随主题默认开启，平面主题小开关默认关闭，macOS 原生材质与原生 Mini 默认开启', () => {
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
      'native-mini': true,
    })
    const nativeOption = HIDDEN_FEATURE_OPTIONS.find((option) => option.id === 'native-material')
    expect(nativeOption?.macOSOnly).toBe(true)
    const nativeMiniOption = HIDDEN_FEATURE_OPTIONS.find((option) => option.id === 'native-mini')
    expect(nativeMiniOption).toBeTruthy()
    // 双端都显示（Windows 禁用并标注），因此不能标记 macOSOnly
    expect(nativeMiniOption?.macOSOnly).toBeUndefined()
    expect(nativeMiniOption?.label).toBe('macOS 原生 Mini 播放器（SwiftUI）')
  })

  it('旧版持久化迁移：保留当前主题映射，并按旧渐变是否自动带玻璃保留观感', async () => {
    const migrate = useBackgroundStore.persist.getOptions().migrate
    expect(migrate).toBeTruthy()
    const run = async (state: unknown, version: number) => await migrate!(state, version)

    const migratedDefaults = {
      logoFollowTheme: true,
      hiddenFeatures: {
        'plane-1': false,
        'plane-2': false,
        'native-material': true,
        'native-mini': true,
      },
    }
    expect(await run({ mode: 'default' }, 2)).toEqual({
      mode: 'plane-1',
      glass: false,
      ...migratedDefaults,
    })
    expect(await run({ mode: 'gradient-2' }, 2)).toEqual({
      mode: 'gradient-2',
      glass: true,
      ...migratedDefaults,
    })
    expect(await run({ mode: 'gradient-3' }, 2)).toEqual({
      mode: 'gradient-2',
      glass: true,
      ...migratedDefaults,
    })
    expect(await run({ mode: 'blur-1' }, 2)).toEqual({
      mode: 'blur-1',
      glass: false,
      ...migratedDefaults,
    })
    expect(await run({ mode: 'blur-3' }, 2)).toEqual({
      mode: 'blur-2',
      glass: false,
      ...migratedDefaults,
    })
    expect(await run({ mode: 'blur-4' }, 2)).toEqual({
      mode: 'blur-2',
      glass: false,
      ...migratedDefaults,
    })
    expect(await run({ mode: 'plane-2', glass: true }, 3)).toEqual({
      mode: 'plane-2',
      glass: true,
      ...migratedDefaults,
    })
    expect(await run({ mode: 'liquid-glass', glass: false }, 4)).toEqual({
      mode: 'liquid-glass',
      glass: false,
      ...migratedDefaults,
    })
    // 已保存的 Logo 开关与隐藏功能开关迁移时保留用户选择
    expect(
      await run(
        {
          mode: 'gradient-1',
          glass: false,
          logoFollowTheme: false,
          hiddenFeatures: { 'plane-1': true, 'plane-2': false },
        },
        3
      )
    ).toEqual({
      mode: 'gradient-1',
      glass: false,
      logoFollowTheme: false,
      hiddenFeatures: {
        'plane-1': true,
        'plane-2': false,
        'native-material': true,
        'native-mini': true,
      },
    })
    // 已保存的原生材质开关迁移时保留用户关闭选择
    expect(
      await run(
        {
          mode: 'gradient-1',
          glass: false,
          hiddenFeatures: { 'native-material': false },
        },
        3
      )
    ).toEqual({
      mode: 'gradient-1',
      glass: false,
      logoFollowTheme: true,
      hiddenFeatures: {
        'plane-1': false,
        'plane-2': false,
        'native-material': false,
        'native-mini': true,
      },
    })

    // 已保存的原生 Mini 开关迁移时保留用户关闭选择
    expect(
      await run(
        {
          mode: 'gradient-1',
          glass: false,
          hiddenFeatures: { 'native-mini': false },
        },
        3
      )
    ).toEqual({
      mode: 'gradient-1',
      glass: false,
      logoFollowTheme: true,
      hiddenFeatures: {
        'plane-1': false,
        'plane-2': false,
        'native-material': true,
        'native-mini': false,
      },
    })
  })
})
