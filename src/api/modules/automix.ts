import { invokeApi, invokeWriteApi } from './types'
import type { AutoMixMode } from '../../config/automix'

/** 制作人模式候选歌曲（playCount 来自播放次数真源）。 */
export interface ProducerCandidate {
  path: string
  playCount: number
}

/** 制作人模式选曲结果；path 为 null 仅表示候选为空。 */
export interface ProducerPick {
  path: string | null
  reason: string
  tier: string
  bpmA: number | null
  bpmB: number | null
  mismatch: number | null
  candidateCount: number
  analyzedCount: number
}

/** 设置 AutoMix 档位（仅 Pro 构建导入该模块并注册对应命令）。 */
export async function setAutoMixMode(mode: AutoMixMode): Promise<void> {
  await invokeWriteApi<void>('set_automix_mode', { mode })
}

/** 设置制作人模式开关（仅 Pro 构建注册命令；入口/图标 UI 后续接入）。 */
export async function setProducerMode(enabled: boolean): Promise<void> {
  await invokeWriteApi<void>('set_producer_mode', { enabled })
}

/**
 * 制作人模式随机热播选曲：以当前曲 BPM 为锚点筛选候选并按热度加权随机。
 * 首次补分析少量候选可能需要数秒，因此放宽读超时。
 */
export async function pickProducerNextTrack(
  currentPath: string,
  candidates: ProducerCandidate[]
): Promise<ProducerPick> {
  return invokeApi<ProducerPick>(
    'pick_producer_next_track',
    { currentPath, candidates },
    { timeoutMs: 60_000, mode: 'read' }
  )
}
