/**
 * 标准版占位：Agent 设置页只在 Pro 构建中启用。
 * Vite 的 @agent-settings 别名在标准构建中解析到本文件，因此 Agent 设置页与 Skill 文案不会进入标准包体。
 */
export default function AgentSettings(_: { primaryColor: string }) {
  return null
}
