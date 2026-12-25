import { describe, expect, it } from 'vitest'
import {
  EFFECT_DIAGNOSTICS_STORAGE_KEY,
  EFFECT_DIAGNOSTICS_STORAGE_VERSION,
  useEffectDiagnosticsStore,
} from '../effectDiagnosticsStore'
import {
  DEFAULT_EFFECT_DIAGNOSTICS,
  EFFECT_DIAGNOSTIC_IDS,
  type EffectDiagnosticsState,
} from '../../utils/effectDiagnostics'

describe('effectDiagnosticsStore 初始状态', () => {
  it('默认五类效果全部开启，存储键与版本号固定', () => {
    expect(EFFECT_DIAGNOSTICS_STORAGE_KEY).toBe('effect-diagnostics-storage')
    expect(EFFECT_DIAGNOSTICS_STORAGE_VERSION).toBe(1)
    expect(useEffectDiagnosticsStore.getInitialState().effects).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)
  })
})

describe('effectDiagnosticsStore 开关操作', () => {
  it('setEffect 逐项切换，不影响其他效果', () => {
    useEffectDiagnosticsStore.setState({ effects: { ...DEFAULT_EFFECT_DIAGNOSTICS } })
    const store = useEffectDiagnosticsStore.getState()

    store.setEffect('backdropGlass', false)
    let effects = useEffectDiagnosticsStore.getState().effects
    expect(effects.backdropGlass).toBe(false)
    expect(effects.coverBlur).toBe(true)

    store.setEffect('hoverGlass', false)
    effects = useEffectDiagnosticsStore.getState().effects
    expect(effects.hoverGlass).toBe(false)
    expect(effects.backdropGlass).toBe(false)
    expect(effects.animation).toBe(true)
  })

  it('disableAll 一键关闭全部，enableAll 恢复全部开启', () => {
    useEffectDiagnosticsStore.setState({ effects: { ...DEFAULT_EFFECT_DIAGNOSTICS } })
    const store = useEffectDiagnosticsStore.getState()

    store.disableAll()
    let effects = useEffectDiagnosticsStore.getState().effects
    for (const id of EFFECT_DIAGNOSTIC_IDS) expect(effects[id]).toBe(false)

    store.enableAll()
    effects = useEffectDiagnosticsStore.getState().effects
    expect(effects).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)
  })
})

describe('effectDiagnosticsStore 持久化', () => {
  it('只持久化 effects 字段', () => {
    useEffectDiagnosticsStore.setState({ effects: { ...DEFAULT_EFFECT_DIAGNOSTICS } })
    const partialize = useEffectDiagnosticsStore.persist.getOptions().partialize as (
      state: ReturnType<typeof useEffectDiagnosticsStore.getState>
    ) => Record<string, unknown>
    const persisted = partialize(useEffectDiagnosticsStore.getState())
    expect(persisted).toEqual({ effects: DEFAULT_EFFECT_DIAGNOSTICS })
    expect(Object.keys(persisted)).toEqual(['effects'])
  })

  it('merge / migrate 对脏数据回退默认全开，保留合法布尔值', () => {
    const merge = useEffectDiagnosticsStore.persist.getOptions().merge as unknown as (
      persisted: unknown,
      current: EffectDiagnosticsState
    ) => { effects: EffectDiagnosticsState }
    const current = { ...DEFAULT_EFFECT_DIAGNOSTICS }

    const mergedClean = merge({ effects: { backdropGlass: false } }, current)
    expect(mergedClean.effects.backdropGlass).toBe(false)
    expect(mergedClean.effects.animation).toBe(true)

    const mergedCorrupt = merge({ effects: 'bogus' }, current)
    expect(mergedCorrupt.effects).toEqual(DEFAULT_EFFECT_DIAGNOSTICS)

    const migrate = useEffectDiagnosticsStore.persist.getOptions().migrate as unknown as (
      persisted: unknown,
      version: number
    ) => { effects: EffectDiagnosticsState }
    const migrated = migrate({ effects: { hoverGlass: false } }, 0)
    expect(migrated.effects.hoverGlass).toBe(false)
    expect(migrated.effects.coverBlur).toBe(true)
  })
})
