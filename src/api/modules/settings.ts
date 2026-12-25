import { invokeApi, invokeWriteApi } from './types'
import type { CoverCacheStats } from './types'

export async function setSetting(key: string, value: string): Promise<void> {
  await invokeWriteApi<void>('set_setting', { key, value })
}

export async function selectFolder(): Promise<string | null> {
  return await invokeApi<string | null>('select_folder')
}

/** 多选文件夹（设置页「添加副文件夹」）；取消时返回空数组 */
export async function selectFolders(): Promise<string[]> {
  const result = await invokeApi<string[] | null>('select_folders')
  return Array.isArray(result) ? result : []
}

export async function getPrimaryMusicFolder(): Promise<string> {
  return await invokeApi<string>('get_primary_music_folder')
}

export async function addSecondaryFolder(targetPath: string): Promise<string> {
  return await invokeWriteApi<string>('add_secondary_folder', { targetPath })
}

export async function removeSecondaryFolder(linkName: string): Promise<void> {
  await invokeWriteApi<void>('remove_secondary_folder', { linkName })
}

export async function getSecondaryFolders(): Promise<Array<{ name: string; target: string }>> {
  const data = (await invokeApi<Array<[string, string]>>('get_secondary_folders')) ?? []
  return data.map(([name, target]) => ({ name, target }))
}

/** 封面原图磁盘缓存占用（文件数 / 总字节） */
export async function getCoverCacheStats(): Promise<CoverCacheStats> {
  return await invokeApi<CoverCacheStats>('get_cover_cache_stats')
}
