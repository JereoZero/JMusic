import { useCoverStore, type AlbumColors } from '../stores/coverStore'
import { NULL_COLORS } from '../utils/coverColors'

/**
 * 全局共享的“上一首已解析封面色”：
 * 切歌且新取色尚未完成（path 已切换但 colorsPath 仍为 null）时，任何组件（包括该窗口内
 * 新挂载的歌词页 / 弹窗 / 设置页）都拿同一份上一首配色，避免各自 ref 丢失导致闪默认色。
 */
let retainedDisplayColors: AlbumColors = NULL_COLORS

function syncRetainedDisplayColors(state: {
  path: string | null
  colorsPath: string | null
  colors: AlbumColors
}) {
  if (state.path === null) {
    retainedDisplayColors = NULL_COLORS
    return
  }
  if (state.colorsPath !== null) {
    retainedDisplayColors = state.colors
  }
}

const unsubscribeCoverStore = useCoverStore.subscribe((state) => {
  syncRetainedDisplayColors(state)
})
syncRetainedDisplayColors(useCoverStore.getState())

if ((import.meta as unknown as { hot?: { dispose: (cb: () => void) => void } }).hot) {
  ;(import.meta as unknown as { hot: { dispose: (cb: () => void) => void } }).hot.dispose(() => {
    unsubscribeCoverStore()
  })
}

/**
 * 视觉层使用的封面色：切歌且新取色尚未完成（path 已切换但 colorsPath 仍为 null）时，
 * 保留上一首已经解析完成的颜色，避免主背景 / 主题明暗档闪回默认蓝；
 * 新歌取色完成（包括确认无封面）或没有当前歌曲后，立即使用本次解析结果 / 默认值。
 */
export function useDisplayCoverColors(): AlbumColors {
  const path = useCoverStore((s) => s.path)
  const colorsPath = useCoverStore((s) => s.colorsPath)
  const colors = useCoverStore((s) => s.colors)

  if (path === null) return NULL_COLORS
  if (colorsPath !== null) return colors
  return retainedDisplayColors
}
