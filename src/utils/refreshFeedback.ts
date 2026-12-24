import type { RefreshSummary } from '../api/modules/types'

export type Language = 'zh' | 'en'

/** 界面刷新反馈所使用的范围标签（与 libraryStore 导出的 RefreshScopeLabels 结构一致） */
export interface RefreshScopeLabels {
  zh: string
  en: string
}

/** 右下角 toast 反馈内容；duration 沿用调用方既有时长，由 store 传给 toast.success */
export interface RefreshFeedback {
  title: string
  description: string
  duration: number
}

const PART_SEPARATOR = ' · '

const joinParts = (parts: string[]): string => parts.join(PART_SEPARATOR)

/** 全库刷新反馈（libraryStore.refreshAll）：新增 / 更新单复数、封面 / 歌词 / 曲库总数拼接 */
export function buildRefreshAllFeedback(input: {
  addedCount: number
  updatedCount: number
  covers: number
  lyrics: number
  totalCount: number
  lang: Language
}): RefreshFeedback {
  const { addedCount, updatedCount, covers, lyrics, totalCount, lang } = input
  const parts: string[] = []

  if (lang === 'en') {
    if (addedCount > 0) parts.push(`Added ${addedCount} song${addedCount === 1 ? '' : 's'}`)
    if (updatedCount > 0) parts.push(`Updated ${updatedCount} song${updatedCount === 1 ? '' : 's'}`)
    if (addedCount === 0 && updatedCount === 0) parts.push('No new or updated songs')
    parts.push(
      `${covers} cover${covers === 1 ? '' : 's'}`,
      `${lyrics} lyric set${lyrics === 1 ? '' : 's'}`,
      `${totalCount} songs in library`
    )
    return {
      title: 'Local library refreshed',
      description: joinParts(parts),
      duration: 6000,
    }
  }

  if (addedCount > 0) parts.push(`新增 ${addedCount} 首歌曲`)
  if (updatedCount > 0) parts.push(`更新 ${updatedCount} 首歌曲`)
  if (addedCount === 0 && updatedCount === 0) parts.push('未发现新增或更新')
  parts.push(`封面 ${covers} 张`, `歌词 ${lyrics} 份`, `曲库共 ${totalCount} 首`)
  return {
    title: '已刷新本地曲库',
    description: joinParts(parts),
    duration: 6000,
  }
}

/** 空列表刷新反馈（libraryStore.refreshSongPaths：当前视图没有可刷新的歌曲） */
export function buildRefreshEmptyFeedback(
  labels: RefreshScopeLabels,
  lang: Language
): RefreshFeedback {
  if (lang === 'en') {
    return {
      title: `Refreshed ${labels.en}`,
      description: 'No songs to refresh in this view',
      duration: 4000,
    }
  }
  return {
    title: `已刷新${labels.zh}`,
    description: '当前列表没有可刷新的歌曲',
    duration: 4000,
  }
}

/** 按路径子集刷新反馈（libraryStore.refreshSongPaths）：刷新数量 / 封面 / 歌词 / 失败项拼接 */
export function buildRefreshSongPathsFeedback(
  summary: RefreshSummary,
  labels: RefreshScopeLabels,
  lang: Language
): RefreshFeedback {
  const { refreshed, failed, covers, lyrics } = summary

  if (lang === 'en') {
    const parts = [
      `Refreshed ${refreshed} song${refreshed === 1 ? '' : 's'}`,
      `${covers} cover${covers === 1 ? '' : 's'}`,
      `${lyrics} lyric set${lyrics === 1 ? '' : 's'}`,
    ]
    if (failed > 0) parts.push(`${failed} failed`)
    return {
      title: `Refreshed ${labels.en}`,
      description: joinParts(parts),
      duration: 6000,
    }
  }

  const parts = [`刷新 ${refreshed} 首歌曲`, `封面 ${covers} 张`, `歌词 ${lyrics} 份`]
  if (failed > 0) parts.push(`${failed} 首失败`)
  return {
    title: `已刷新${labels.zh}`,
    description: joinParts(parts),
    duration: 6000,
  }
}

/** 刷新操作日志摘要行（写入操作日志，不进 toast） */
export function buildRefreshLogSummary(
  labels: RefreshScopeLabels,
  summary: RefreshSummary
): string {
  return `${labels.zh}：刷新 ${summary.refreshed} 首，封面 ${summary.covers}，歌词 ${summary.lyrics}`
}
