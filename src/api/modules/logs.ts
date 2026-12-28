import { invokeApi, invokeWriteApi } from './types'
import type { PlayHistory, LyricSource } from './types'

// 日志
/** 前端主动上报日志（写内存 + 持久化文件） */
export async function logFrontend(level: string, message: string, detail?: string): Promise<void> {
  await invokeWriteApi<void>('log_frontend', { level, message, detail })
}

/** 获取完整诊断文本（系统内存日志 + 持久化日志 + 操作日志 + 最近崩溃报告），供复制到剪贴板 */
export async function getDiagnosticsReport(operationLogs: string[]): Promise<string> {
  return (await invokeApi<string>('get_diagnostics_report', { operationLogs })) ?? ''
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
