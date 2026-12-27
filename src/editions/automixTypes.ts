import type { AutoMixMode } from '../config/automix'

export interface AutoMixSettingsCardProps {
  primaryColor: string
  disabled?: boolean
}

export interface AutoMixRuntimeState {
  gaplessEnabled: boolean
  automixMode?: AutoMixMode
}

export interface AutoMixAdvancedEventConfig {
  eventName: string
  logLabel: string
}
