import { useRef } from 'react'
import { useCoverStore, type AlbumColors } from '../stores/coverStore'
import { NULL_COLORS } from '../utils/coverColors'

/**
 * 视觉层使用的封面色：切歌且新取色尚未完成（path 已切换但 colorsPath 仍为 null）时，
 * 保留上一首已经解析完成的颜色，避免主背景 / 主题明暗档闪回默认蓝；
 * 新歌取色完成（包括确认无封面）或没有当前歌曲后，立即使用本次解析结果 / 默认值。
 */
export function useDisplayCoverColors(): AlbumColors {
  const path = useCoverStore((s) => s.path)
  const colorsPath = useCoverStore((s) => s.colorsPath)
  const colors = useCoverStore((s) => s.colors)
  const retainedRef = useRef<AlbumColors>(NULL_COLORS)

  if (path === null) {
    retainedRef.current = NULL_COLORS
    return NULL_COLORS
  }
  if (colorsPath !== null) {
    retainedRef.current = colors
    return colors
  }
  return retainedRef.current
}
