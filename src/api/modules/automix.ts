import { invokeWriteApi } from './types'
import type { AutoMixMode } from '../../config/automix'

/** 设置 AutoMix 档位（仅 Pro 构建导入该模块并注册对应命令）。 */
export async function setAutoMixMode(mode: AutoMixMode): Promise<void> {
  await invokeWriteApi<void>('set_automix_mode', { mode })
}
