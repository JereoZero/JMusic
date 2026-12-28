import { normalizeAutoMixMode, type AutoMixMode } from '../../config/automix'
import type { AutoMixAdvancedEventConfig, AutoMixRuntimeState } from '../automixTypes'

export const AUTOMIX_ADVANCED_EVENT: AutoMixAdvancedEventConfig | null = {
  eventName: 'automix_advanced',
  logLabel: 'AutoMix 过渡切歌',
}

export function isAutoMixActive(state: AutoMixRuntimeState): boolean {
  return state.automixMode !== undefined && state.automixMode !== 'off'
}

export function getNextPrepareLeadSeconds(state: AutoMixRuntimeState): number {
  return isAutoMixActive(state) ? 20 : 4
}

export function shouldPrepareNextForPlayback(state: AutoMixRuntimeState): boolean {
  return state.gaplessEnabled || isAutoMixActive(state)
}

export function normalizeAutomixModeFromSettings(settings: unknown): AutoMixMode {
  const raw = (settings as { automix_mode?: unknown } | null | undefined)?.automix_mode
  return normalizeAutoMixMode(raw)
}
