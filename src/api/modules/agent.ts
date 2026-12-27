import { invokeApi, invokeWriteApi } from './types'

// 本机 Agent 白名单控制（仅 Pro 构建注册对应 Tauri 命令）。
// 独立模块：不从 api/modules 的索引 barrel 导出，避免标准版打包进 Agent API。

export interface AgentControlStatus {
  enabled: boolean
  protocol_version: number
}

export interface AgentCliInfo {
  /** 随应用分发的 jlocal-cli 完整绝对路径 */
  path: string
  /** 是否已可通过 PATH 调用（或已注册到用户 PATH） */
  in_path: boolean
  /** Unix 为符号链接路径；Windows 为写入用户 PATH 的目录 */
  path_entry: string | null
}

export async function getAgentControlStatus(): Promise<AgentControlStatus> {
  return invokeApi<AgentControlStatus>('get_agent_control_status')
}

export async function getAgentCliInfo(): Promise<AgentCliInfo> {
  return invokeApi<AgentCliInfo>('get_agent_cli_info')
}

export async function setAgentControlEnabled(enabled: boolean): Promise<void> {
  await invokeWriteApi<void>('set_agent_control_enabled', { enabled })
}

export async function agentControlReady(): Promise<void> {
  await invokeWriteApi<void>('agent_control_ready')
}

export async function agentControlRespond(requestId: string, response: unknown): Promise<void> {
  await invokeWriteApi<void>('agent_control_respond', { requestId, response })
}
