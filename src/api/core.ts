/**
 * 前端 IPC 原始调用入口。
 *
 * 全应用所有 `@tauri-apps/api/core` 的 `invoke` 都应经由此处或 `invokeApi` 进入，
 * 方便统一管理传输层；业务读写封装仍在 `api/modules/*`。
 */
import { invoke } from '@tauri-apps/api/core'

/** 直接调用 Tauri 命令，不做 ApiResponse 解包与默认超时（供底层/系统命令与测试使用） */
export function invokeRaw<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  // 保持与直接调用 invoke(cmd) 一致：无参数时不额外传 undefined 第二参数
  return args === undefined ? invoke<T>(cmd) : invoke<T>(cmd, args)
}
