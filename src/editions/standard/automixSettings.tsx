import type { AutoMixSettingsCardProps } from '../automixTypes'

/**
 * 标准版占位：AutoMix 只随 Pro 构建提供。
 * Vite 的 @automix-settings 别名在标准构建中解析到本文件，AutoMix 界面与文案不会进入标准包体。
 */
export default function AutoMixSettingsCard(_: AutoMixSettingsCardProps) {
  return null
}
