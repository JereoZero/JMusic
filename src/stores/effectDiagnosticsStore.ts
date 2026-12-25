import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  DEFAULT_EFFECT_DIAGNOSTICS,
  EFFECT_DIAGNOSTIC_IDS,
  normalizeEffectDiagnostics,
  type EffectDiagnosticId,
  type EffectDiagnosticsState,
} from '../utils/effectDiagnostics'

export const EFFECT_DIAGNOSTICS_STORAGE_KEY = 'effect-diagnostics-storage'
export const EFFECT_DIAGNOSTICS_STORAGE_VERSION = 1

interface EffectDiagnosticsStoreState {
  /** 五类诊断效果的开关；默认全部开启（见 DEFAULT_EFFECT_DIAGNOSTICS） */
  effects: EffectDiagnosticsState
  setEffect: (id: EffectDiagnosticId, enabled: boolean) => void
  /** 一键关闭全部诊断效果（逐项降级，用于定位整体开销） */
  disableAll: () => void
  /** 恢复全部效果为开启（回到默认正式体验） */
  enableAll: () => void
}

function allEffects(enabled: boolean): EffectDiagnosticsState {
  return Object.fromEntries(
    EFFECT_DIAGNOSTIC_IDS.map((id) => [id, enabled])
  ) as EffectDiagnosticsState
}

export const useEffectDiagnosticsStore = create<EffectDiagnosticsStoreState>()(
  persist(
    (set) => ({
      effects: { ...DEFAULT_EFFECT_DIAGNOSTICS },
      setEffect: (id, enabled) =>
        set((state) => ({ effects: { ...state.effects, [id]: enabled } })),
      disableAll: () => set({ effects: allEffects(false) }),
      enableAll: () => set({ effects: { ...DEFAULT_EFFECT_DIAGNOSTICS } }),
    }),
    {
      name: EFFECT_DIAGNOSTICS_STORAGE_KEY,
      version: EFFECT_DIAGNOSTICS_STORAGE_VERSION,
      partialize: (state) => ({ effects: state.effects }),
      migrate: (persisted) => ({
        effects: normalizeEffectDiagnostics(
          (persisted as { effects?: unknown } | undefined)?.effects
        ),
      }),
      merge: (persisted, current) => ({
        ...current,
        effects: normalizeEffectDiagnostics(
          (persisted as { effects?: unknown } | undefined)?.effects
        ),
      }),
    }
  )
)
