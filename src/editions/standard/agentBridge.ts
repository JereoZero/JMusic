/**
 * 标准版占位：Agent 控制桥接只在 Pro 构建中启用。
 * Vite 的 @agent-bridge 别名在标准构建中解析到本文件，因此 Agent 控制器、界面桥
 * 与监听代码不会进入标准包体。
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
