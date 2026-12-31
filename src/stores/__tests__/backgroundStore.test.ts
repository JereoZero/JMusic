import { describe, it, expect } from 'vitest'
import { IS_PRO_EDITION } from '../../config/edition'
import {
  DEFAULT_LOGO_FOLLOW_THEME,
  DEFAULT_MAIN_BACKGROUND_GLASS,
  HIDDEN_FEATURE_OPTIONS,
  MAIN_BACKGROUND_STORAGE_VERSION,
  useBackgroundStore,
} from '../backgroundStore'
import { DEFAULT_MAIN_BACKGROUND_MODE } from '../../utils/mainBackground'

describe('backgroundStore', () => {
  it('首次使用默认主题为「渐变」，玻璃默认关闭，Logo 跟随主题默认开启，平面主题小开关默认关闭，macOS 原生材质与原生 Mini 默认开启', () => {
    expect(MAIN_BACKGROUND_STORAGE_VERSION).toBe(5)
    expect(DEFAULT_MAIN_BACKGROUND_MODE).toBe('gradient')
    expect(DEFAULT_MAIN_BACKGROUND_GLASS).toBe(false)
    expect(useBackgroundStore.getInitialState().mode).toBe('gradient')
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

  it('v4 → v5 migrate：旧档位迁移到保留后的主题，标准 / Aura 强制关闭液态玻璃', async () => {
    const options = useBackgroundStore.persist.getOptions()
    const migrate = options.migrate
    expect(migrate).toBeTypeOf('function')

    const migrated = (await migrate!(
      {
        mode: 'blur-1',
        glass: true,
        logoFollowTheme: false,
        hiddenFeatures: { 'native-material': false, 'native-mini': false },
      },
      4
    )) as {
      mode: string
      glass: boolean
      logoFollowTheme: boolean
      hiddenFeatures: Record<string, boolean>
    }
    expect(migrated.mode).toBe('blur')
    expect(migrated.glass).toBe(IS_PRO_EDITION)
    expect(migrated.logoFollowTheme).toBe(false)
    expect(migrated.hiddenFeatures).toEqual({
      'plane-1': false,
      'plane-2': false,
      'native-material': false,
      'native-mini': false,
    })

    const fromGlass = (await migrate!(
      { mode: 'liquid-glass', glass: true, logoFollowTheme: true },
      4
    )) as { mode: string; glass: boolean }
    expect(fromGlass.mode).toBe(IS_PRO_EDITION ? 'liquid-glass' : 'gradient')
    expect(fromGlass.glass).toBe(IS_PRO_EDITION)

    // 更早的版本（< v4）整份回退默认，不保留不可识别旧档位
    const older = (await migrate!({ mode: 'blur-2', glass: true, logoFollowTheme: false }, 2)) as {
      mode: string
      glass: boolean
      logoFollowTheme: boolean
    }
    expect(older.mode).toBe('gradient')
    expect(older.glass).toBe(false)
    expect(older.logoFollowTheme).toBe(true)
  })

  it('当前格式 merge：保留有效值，旧档位迁移，未知档位回退默认，标准 / Aura 不激活液态玻璃', () => {
    const options = useBackgroundStore.persist.getOptions()
    const merge = options.merge
    expect(merge).toBeTruthy()
    const current = useBackgroundStore.getState()

    const merged = merge!(
      {
        mode: 'plane-2',
        glass: true,
        logoFollowTheme: false,
        hiddenFeatures: { 'native-material': false, 'native-mini': false },
      },
      current
    )
    expect(merged.mode).toBe('plane-2')
    expect(merged.glass).toBe(IS_PRO_EDITION)
    expect(merged.logoFollowTheme).toBe(false)
    expect(merged.hiddenFeatures).toEqual({
      'plane-1': false,
      'plane-2': false,
      'native-material': false,
      'native-mini': false,
    })

    expect(merge!({ mode: 'gradient-2' }, current).mode).toBe('gradient')
    expect(merge!({ mode: 'blur-2' }, current).mode).toBe('blur')
    expect(merge!({ mode: 'blur-1' }, current).mode).toBe('blur')
    expect(merge!({ mode: 'blur' }, current).mode).toBe('blur')
    expect(merge!({ mode: 'liquid-glass', glass: true }, current)).toMatchObject({
      mode: IS_PRO_EDITION ? 'liquid-glass' : 'gradient',
      glass: IS_PRO_EDITION,
    })

    const invalid = merge!({ mode: 'default', glass: 'bad' }, current)
    expect(invalid.mode).toBe(DEFAULT_MAIN_BACKGROUND_MODE)
    expect(invalid.glass).toBe(current.glass)
  })

  it('setGlass：仅 Pro 版允许开启，标准版 / Aura 调用保持关闭', () => {
    const initialGlass = useBackgroundStore.getState().glass
    useBackgroundStore.getState().setGlass(true)
    expect(useBackgroundStore.getState().glass).toBe(IS_PRO_EDITION ? true : initialGlass)
    useBackgroundStore.getState().setGlass(initialGlass)
    expect(useBackgroundStore.getState().glass).toBe(initialGlass)
  })
})
