/** AutoMix 自动混音过渡档位；仅 Pro 构建提供入口，标准版固定为 off。
 *
 * 档位按“过渡家族 + 细分档位”组织，存储仍是单个字符串（兼容旧值：
 * smooth=smooth 1-1、beat=beat 2-1、filter=filter 3-1）：
 * - 柔滑：smooth（1-1 标准）、smooth_short（1-2 短叠）、smooth_natural（1-3 自然）、smooth_long（1-4 长融）
 * - 节拍：beat（2-1 贴拍）、beat_quick（2-2 快接）、beat_phrase（2-3 乐句长混）、beat_phrase_quick（2-4 乐句快接）
 * - 滤波：filter（3-1 标准）、filter_fast（3-2 快切）、filter_light（3-3 轻量长扫）
 * - 切点：cut_beat（4-1 直切）、cut_sweep（4-2 短扫切）
 */
export type AutoMixMode =
  | 'off'
  | 'smooth'
  | 'smooth_short'
  | 'smooth_natural'
  | 'smooth_long'
  | 'beat'
  | 'beat_quick'
  | 'beat_phrase'
  | 'beat_phrase_quick'
  | 'filter'
  | 'filter_fast'
  | 'filter_light'
  | 'cut_beat'
  | 'cut_sweep'

export type AutoMixFamily = 'smooth' | 'beat' | 'filter' | 'cut'

export const AUTOMIX_OFF: AutoMixMode = 'off'

const ENABLED_MODES: readonly AutoMixMode[] = [
  'smooth',
  'smooth_short',
  'smooth_natural',
  'smooth_long',
  'beat',
  'beat_quick',
  'beat_phrase',
  'beat_phrase_quick',
  'filter',
  'filter_fast',
  'filter_light',
  'cut_beat',
  'cut_sweep',
]

export const AUTOMIX_FAMILY_BY_MODE: Record<Exclude<AutoMixMode, 'off'>, AutoMixFamily> = {
  smooth: 'smooth',
  smooth_short: 'smooth',
  smooth_natural: 'smooth',
  smooth_long: 'smooth',
  beat: 'beat',
  beat_quick: 'beat',
  beat_phrase: 'beat',
  beat_phrase_quick: 'beat',
  filter: 'filter',
  filter_fast: 'filter',
  filter_light: 'filter',
  cut_beat: 'cut',
  cut_sweep: 'cut',
}

export function isAutoMixMode(value: unknown): value is AutoMixMode {
  return value === 'off' || ENABLED_MODES.includes(value as AutoMixMode)
}

export function normalizeAutoMixMode(value: unknown): AutoMixMode {
  return isAutoMixMode(value) ? value : AUTOMIX_OFF
}
