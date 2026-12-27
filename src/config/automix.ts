/** AutoMix 自动混音过渡档位；仅 Pro 构建提供入口，标准版固定为 off。 */
export type AutoMixMode = 'off' | 'smooth' | 'beat' | 'filter'

export const AUTOMIX_OFF: AutoMixMode = 'off'

export function normalizeAutoMixMode(value: unknown): AutoMixMode {
  return value === 'smooth' || value === 'beat' || value === 'filter' ? value : AUTOMIX_OFF
}
