import { invokeApi } from './types'
import type { ScanFolderResult } from './types'
import type { Song } from '../../types'

export async function getSongs(): Promise<Song[]> {
  return (await invokeApi<Song[]>('get_songs')) ?? []
}

/** 获取最后播放的歌曲（restoreLastSong 后端兜底） */
export async function getLastPlayedSong(): Promise<Song | null> {
  return (await invokeApi<Song | null>('get_last_played_song')) ?? null
}

export async function scanFolder(path: string): Promise<ScanFolderResult> {
  // 扫描可能耗时较长（大音乐库 / NAS），且会与启动扫描串行排队；
  // 30 分钟超时只用于兜底，正常进度通过 scan_progress 事件反馈。
  return await invokeApi<ScanFolderResult>('scan_folder', { path }, 1_800_000)
}

export async function getSongCoverLarge(path: string): Promise<string | null> {
  return (await invokeApi<string | null>('get_song_cover_large', { path })) ?? null
}

/**
 * 获取 512px 高清封面（专辑 / 歌单网格卡片与详情头）。
 *
 * 卡片在宽窗口下会涨到 200px 以上，200px 档会被放大显示而发糊，所以单独一档。
 */
export async function getSongCoverXLarge(path: string): Promise<string | null> {
  return (await invokeApi<string | null>('get_song_cover_xlarge', { path })) ?? null
}

/**
 * 获取列表行内用的缩略图（112px）。
 *
 * 行内图标是 40 CSS px，Retina 2x 屏需要 80 物理像素；用 `getSongCoverLarge`（200px）
 * 会多传 4-8 倍数据、多解码数倍像素。列表场景请优先用 [`getSongCoversBatch`] 合并成一次 IPC。
 */
export async function getSongCover(path: string): Promise<string | null> {
  return (await invokeApi<string | null>('get_song_cover', { path })) ?? null
}

/**
 * 批量获取行内缩略图（112px）：一次 IPC 取多张，替代逐行请求。
 *
 * 后端单次上限 100（超出会被拒绝），调用方需自行分片。
 * 返回的 map 只包含后端有封面且已生成成功缩略图的路径。
 */
export async function getSongCoversBatch(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {}
  const data =
    (await invokeApi<Record<string, string | null>>('get_song_covers_batch', { paths })) ?? {}
  // 过滤掉 null（后端会对「无封面」的路径返回 null 占位）
  const result: Record<string, string> = {}
  for (const [path, cover] of Object.entries(data)) {
    if (cover) result[path] = cover
  }
  return result
}
