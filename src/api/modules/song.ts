import { invokeApi, invokeWriteApi } from './types'
import type { ScanFolderResult, RefreshSummary, SongFileInfo, DropImportResult } from './types'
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
  return await invokeWriteApi<ScanFolderResult>('scan_folder', { path }, 1_800_000)
}

/**
 * 按路径子集强制刷新歌曲元数据 / 封面 / 歌词统计（各界面内「刷新」使用）。
 * 不扫描整个文件夹，也不新增/删除曲库记录。
 */
export async function refreshSongsMetadata(paths: string[]): Promise<RefreshSummary> {
  if (paths.length === 0) {
    return {
      requested: 0,
      refreshed: 0,
      failed: 0,
      covers: 0,
      lyrics: 0,
      external_covers_changed: false,
      artist_avatars_changed: false,
    }
  }
  return await invokeWriteApi<RefreshSummary>('refresh_songs_metadata', { paths }, 600_000)
}

/** 取消正在进行的扫描（协作式取消，scan_folder 会以「Scan cancelled」结束） */
export async function cancelScan(): Promise<void> {
  await invokeWriteApi<void>('cancel_scan')
}

/**
 * 封面尺寸档位（与后端 `thumbnail.rs` 的 THUMBNAIL_*_SIZE 常量一一对应）。
 *
 * 前端 hook / 组件只引用档位名，不直接传像素值，避免档位尺寸在前后端各自漂移。
 */
export type SongCoverSize = 'small' | 'large' | 'rail' | 'xlarge'

const COVER_SIZE_PX: Record<SongCoverSize, number> = {
  small: 112,
  large: 200,
  rail: 256,
  xlarge: 512,
}

/**
 * 通用按尺寸取封面入口：后端单命令 `get_song_cover_at_size`，只接受已知档位。
 * 旧的四档命令（`get_song_cover*`）仍保留为薄包装，外部调用方契约不变。
 */
export async function getSongCoverAtSize(
  path: string,
  size: SongCoverSize
): Promise<string | null> {
  return (
    (await invokeApi<string | null>('get_song_cover_at_size', {
      path,
      size: COVER_SIZE_PX[size],
    })) ?? null
  )
}

export async function getSongCoverLarge(path: string): Promise<string | null> {
  return (await invokeApi<string | null>('get_song_cover_large', { path })) ?? null
}

/**
 * 获取 256px 二级菜单封面（专辑 / 歌手 / 歌单左侧封面栏）。
 *
 * 封面栏在 52-110 CSS px 间逐帧放大，Retina 最大 220 物理像素：256px 档全区间轻微超采样，
 * 避免 512px 档被 4-5 倍缩小后在不同尺寸下的采样软硬跳变。
 */
export async function getSongCoverRail(path: string): Promise<string | null> {
  return (await invokeApi<string | null>('get_song_cover_rail', { path })) ?? null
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

/**
 * 批量按指定尺寸获取封面：一次 IPC 生成/读取多张，供专辑/歌手网格预取窗口使用。
 *
 * 后端单次上限 100，这里按 100 分片；返回只包含成功生成的路径。
 */
export async function getSongCoversBatchAtSize(
  paths: string[],
  size: SongCoverSize,
  options?: { includeFallback?: boolean; background?: boolean }
): Promise<Record<string, string>> {
  if (paths.length === 0) return {}
  const result: Record<string, string> = {}
  for (let i = 0; i < paths.length; i += 100) {
    const chunk = paths.slice(i, i + 100)
    const args: {
      paths: string[]
      size: number
      includeFallback?: boolean
      background?: boolean
    } = {
      paths: chunk,
      size: COVER_SIZE_PX[size],
    }
    // 只在前台后台预热需要时显式开启，普通快速预取保持不触发磁盘 fallback 的轻量路径
    if (options?.includeFallback) args.includeFallback = true
    // 后台全库预热透传后台标记：后端会把它限制在小线程池里，不得阻塞当前可见窗口/卡片。
    if (options?.background) args.background = true
    const data =
      (await invokeApi<Record<string, string | null>>('get_song_covers_batch_at_size', args)) ?? {}
    for (const [path, cover] of Object.entries(data)) {
      if (cover) result[path] = cover
    }
  }
  return result
}

/**
 * 获取歌手头像（300×300 JPEG base64）。
 * 后端按歌手名匹配网易云音乐公开歌手图并缓存到本地；未匹配 / 离线时返回 null。
 */
export async function getArtistAvatar(artist: string): Promise<string | null> {
  return (await invokeApi<string | null>('get_artist_avatar', { artist })) ?? null
}

/** 获取全部自定义歌手头像封面映射：artist_key（小写）→ 选用的歌曲路径 */
export async function getArtistCovers(): Promise<Record<string, string>> {
  return (await invokeApi<Record<string, string>>('get_artist_covers')) ?? {}
}

/** 设置 / 重置歌手头像封面：传该歌手的一首歌曲路径；传 null 恢复默认头像 */
export async function setArtistCover(artistKey: string, songPath: string | null): Promise<void> {
  await invokeWriteApi<void>('set_artist_cover', { artistKey, songPath })
}

// ==================== 歌曲文件工具 / 拖入导入 ====================

/** 读取歌曲文件大小、格式、码率、采样率等属性 */
export async function getSongFileInfo(path: string): Promise<SongFileInfo> {
  return await invokeApi<SongFileInfo>('get_song_file_info', { path })
}

/** 在访达 / 资源管理器中选中并显示歌曲文件 */
export async function revealSongInFolder(path: string): Promise<void> {
  await invokeWriteApi<void>('reveal_song_in_folder', { path })
}

/**
 * 导入拖入窗口的文件 / 文件夹：
 * 位于主目录之外的歌曲会自动把歌曲所在目录添加为副文件夹后扫描。
 */
export async function importDroppedPaths(paths: string[]): Promise<DropImportResult> {
  return await invokeWriteApi<DropImportResult>('import_dropped_paths', { paths }, 1_800_000)
}
