import type { AutoMixMode } from '../config/automix'

export interface AutoMixSettingsCardProps {
  primaryColor: string
  automixMode: AutoMixMode
  disabled?: boolean
  onChange: (mode: AutoMixMode) => void
}
