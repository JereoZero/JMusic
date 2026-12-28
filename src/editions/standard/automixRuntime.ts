import type { AutoMixAdvancedEventConfig, AutoMixRuntimeState } from '../automixTypes'
import type { AutoMixMode } from '../../config/automix'

/** 标准版占位：不注册 AutoMix 事件，也不提前预解码或分析下一首。 */
export const AUTOMIX_ADVANCED_EVENT: AutoMixAdvancedEventConfig | null = null

export function isAutoMixActive(_state: AutoMixRuntimeState): boolean {
  return false
}

export function getNextPrepareLeadSeconds(_state: AutoMixRuntimeState): number {
  return 4
}

export function shouldPrepareNextForPlayback(state: AutoMixRuntimeState): boolean {
  return state.gaplessEnabled
}

export function normalizeAutomixModeFromSettings(_settings: unknown): AutoMixMode {
  return 'off'
}
