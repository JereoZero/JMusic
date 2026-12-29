/**
 * 临时停用：Agent 界面桥接暂不挂载，真实实现保留在 src/hooks/useAgentBridge.ts。
 * 恢复步骤见 src/config/agentFeature.ts。
 */
import type { ImmersiveLyricsStyle } from '../../utils/lyricsStyle'

export interface AgentLyricsStyleRequest {
  style: ImmersiveLyricsStyle
  seq: number
}

export function useAgentBridge(_options: unknown): {
  agentLyricsRequest: AgentLyricsStyleRequest | null
} {
  return { agentLyricsRequest: null }
}
