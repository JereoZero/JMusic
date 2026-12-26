import { invokeApi, invokeWriteApi } from './types'
import type { AppLog, PlayHistory, LyricSource } from './types'

// 日志
export async function getLogs(level?: string, limit?: number): Promise<AppLog[]> {
  return (await invokeApi<AppLog[]>('get_logs', { level, limit })) ?? []
}

export async function clearLogs(): Promise<number> {
  return (await invokeWriteApi<number>('clear_logs')) ?? 0
}

export async function getLogsAsText(): Promise<string> {
  return (await invokeApi<string>('get_logs_as_text')) ?? ''
}

/** 前端主动上报日志（写内存 + 持久化文件） */
export async function logFrontend(level: string, message: string, detail?: string): Promise<void> {
  await invokeWriteApi<void>('log_frontend', { level, message, detail })
}

/** 读取持久化日志末尾若干行（含上一轮轮转备份），默认 500 行 */
export async function getPersistentLogs(limit = 500): Promise<string> {
  return (await invokeApi<string>('get_persistent_logs', { limit })) ?? ''
}

/** 持久化日志文件路径（未启用时为空字符串） */
export async function getLogFilePath(): Promise<string> {
  return (await invokeApi<string>('get_log_file_path')) ?? ''
}

/** 导出诊断信息（日志 + 失败操作 + 崩溃报告）到桌面，返回文件路径 */
export async function exportDiagnostics(operationLogs: string[]): Promise<string> {
  return (await invokeWriteApi<string>('export_diagnostics', { operationLogs }, 20_000)) ?? ''
}

// 播放历史
export async function addPlayHistory(
  path: string,
  duration: number,
  completed: boolean
): Promise<void> {
  await invokeWriteApi<void>('add_play_history', { path, duration, completed })
}

export async function getPlayHistory(limit?: number): Promise<PlayHistory[]> {
  return (await invokeApi<PlayHistory[]>('get_play_history', { limit })) ?? []
}

export async function clearPlayHistory(): Promise<void> {
  await invokeWriteApi<void>('clear_play_history')
}

/** 一次性获取每首歌最近播放时间（path -> UNIX 毫秒） */
export async function getPlayLastPlayed(): Promise<Record<string, number>> {
  return (await invokeApi<Record<string, number>>('get_play_last_played')) ?? {}
}

/** 一次性获取所有歌曲的播放次数（path -> count） */
export async function getPlayCounts(): Promise<Record<string, number>> {
  return (await invokeApi<Record<string, number>>('get_play_counts')) ?? {}
}

// 歌词
export async function getLyrics(path: string): Promise<LyricSource | null> {
  return (await invokeApi<LyricSource | null>('get_lyrics', { path })) ?? null
}

/** 将歌曲歌词时间轴偏移写入主音乐文件夹资料目录的 `.offset.json` 侧车；0 表示删除侧车 */
export async function setLyricOffset(path: string, offsetMs: number): Promise<void> {
  await invokeWriteApi<void>('set_lyric_offset', { path, offsetMs })
}

/**
 * 同步曲库歌词偏移（资料目录侧车为权威源）。
 * `allowImport = true` 仅用于首次迁移：把旧 localStorage 偏移补写入缺失的侧车。
 */
export async function syncLyricOffsets(
  localOffsets: Record<string, number>,
  allowImport: boolean
): Promise<Record<string, number>> {
  return (
    (await invokeWriteApi<Record<string, number>>('sync_lyric_offsets', {
      localOffsets,
      allowImport,
    })) ?? {}
  )
}
