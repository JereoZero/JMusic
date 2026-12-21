import { useAlbumSurfaceTheme } from '../hooks/useAlbumSurfaceTheme'

/**
 * 仅负责把专辑色表面变量同步到 :root 的无渲染组件。
 * 单独拆出来避免平滑过渡期间每帧重渲染 AppContent。
 */
export default function AlbumSurfaceThemeSync() {
  useAlbumSurfaceTheme()
  return null
}
