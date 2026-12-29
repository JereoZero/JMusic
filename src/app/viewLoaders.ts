import type { ViewType } from '../types'
import { createPreloadableView } from './preloadableView'

// 顶层视图仍然按需拆 chunk，但通过预加载包装器共享模块快照：
// 启动预热 / 侧栏预取完成后，首次进入直接同步渲染真实组件，不再触发 React.lazy 首次 suspend。
// 首屏默认渲染的 LikedView 保持静态引入，避免组件懒加载反而增加首屏开销。
const localView = createPreloadableView(() => import('../views/LocalView'), 'LocalView')
const albumsView = createPreloadableView(() => import('../views/AlbumsView'), 'AlbumsView')
const playlistsView = createPreloadableView(() => import('../views/PlaylistsView'), 'PlaylistsView')
const hiddenView = createPreloadableView(() => import('../views/HiddenView'), 'HiddenView')
const historyView = createPreloadableView(() => import('../views/HistoryView'), 'HistoryView')
const settingsView = createPreloadableView<{ onShowShortcuts?: () => void }>(
  () => import('../views/SettingsView'),
  'SettingsView'
)

export const LocalView = localView.Component
export const AlbumsView = albumsView.Component
export const PlaylistsView = playlistsView.Component
export const HiddenView = hiddenView.Component
export const HistoryView = historyView.Component
export const SettingsView = settingsView.Component

export const loadLocalView = localView.preload
export const loadAlbumsView = albumsView.preload
export const loadPlaylistsView = playlistsView.preload
export const loadHiddenView = hiddenView.preload
export const loadHistoryView = historyView.preload
export const loadSettingsView = settingsView.preload

export const loadLyricsView = () => import('../views/LyricsView')
export const loadMiniPlayerView = () => import('../views/MiniPlayerView')

// 弹层也懒加载：它们与歌词 / 设置页是 framer-motion 的全部消费者，均不在首屏关键路径。
// framer-motion 交给 Vite 自动拆成独立异步 chunk，不进入首屏 modulepreload；
// 首次打开弹层/歌词/设置时才按需加载，加载后保持挂载（AnimatePresence 的退出动画依赖组件存活）
export const loadAlertDialog = () => import('../components/AlertDialog')
export const loadPlaylistDialogs = () => import('../components/PlaylistDialogs')
export const loadArtistCoverDialog = () => import('../components/ArtistCoverDialog')
export const loadShortcutsHelp = () => import('../components/ShortcutsHelp')
export const loadCommandPalette = () => import('../components/GlobalCommandPalette')

// 侧栏导航顺序：用于决定切入动画方向（向下点从右滑入，向上点从左滑入）
export const VIEW_ENTER_ORDER: ViewType[] = [
  'liked',
  'history',
  'local',
  'albums',
  'playlists',
  'hidden',
  'settings',
]

export function resolveEnterDirection(from: ViewType, to: ViewType): 'left' | 'right' {
  const fromIndex = VIEW_ENTER_ORDER.indexOf(from)
  const toIndex = VIEW_ENTER_ORDER.indexOf(to)
  if (fromIndex < 0 || toIndex < 0) return 'right'
  return toIndex >= fromIndex ? 'right' : 'left'
}

// 按视图预加载：Sidebar 悬停 / 聚焦时只加载对应 chunk；空闲时再统一预热全部
export const VIEW_LOADERS: Partial<Record<ViewType, () => Promise<unknown>>> = {
  local: loadLocalView,
  albums: loadAlbumsView,
  playlists: loadPlaylistsView,
  hidden: loadHiddenView,
  history: loadHistoryView,
  settings: loadSettingsView,
}

// 启动后第一批优先预热 mini 与歌词页：这两个界面首次进入最容易看到转圈
export const IDLE_PRIORITY_PREFETCH_LOADERS: Array<() => Promise<unknown>> = [
  loadMiniPlayerView,
  loadLyricsView,
]

// 常用顶层视图：首批完成后尽快预热，减少首次切入专辑 / 本地 / 歌单时的 spinner
export const IDLE_COMMON_PREFETCH_LOADERS: Array<() => Promise<unknown>> = [
  loadLocalView,
  loadAlbumsView,
  loadPlaylistsView,
]

// 冷门视图 / 弹层：排在常用视图之后串行加载，避免启动期与曲库扫描、封面解码互相抢资源
export const IDLE_COLD_PREFETCH_LOADERS: Array<() => Promise<unknown>> = [
  loadHiddenView,
  loadHistoryView,
  loadSettingsView,
  loadAlertDialog,
  loadPlaylistDialogs,
  loadArtistCoverDialog,
  loadShortcutsHelp,
  loadCommandPalette,
]

// 预热调度时序（ms）：首屏 effect 挂载后立即并行请求全部视图 chunk，
// 先用上已缓存/正在加载的模块，避免启动后马上切页仍等待动态 import。
// 封面预取仍排在常用视图 chunk 之后，避免与切页/解码抢资源。
// #258 / S5-14：旧版 120/40/200ms 分段延迟会让冷启动后 0.2~0.5 秒内的切页白等 chunk。
export const WARMUP_TIMING = {
  /** 常用视图 chunk 加载完成后的延迟，再启动封面首屏预取，避免抢占切页资源（S5-09） */
  coverStartDelay: 200,
  /** 首屏封面（专辑 / 歌手 512px）每批路径数：小批并发，先回先显示 */
  coverBatchSize: 12,
  /** 首屏封面批次之间的间隔 */
  coverGapMs: 60,
  /** 首屏预热覆盖的专辑 / 歌手数：约 5 列 × 5 行，与网格首屏 + overscan 预取窗口对齐 */
  coverMaxAlbums: 24,
  coverMaxArtists: 24,
  /** 默认本地列表首屏立即预热的 112px 行内图标数 */
  coverMaxLocalPreview: 24,
  /** 首屏之后渐进预热全曲库列表 112px 封面：每批路径数（不超过后端单次上限 100） */
  coverLocalBatchSize: 100,
  /** 列表小图批次之间的间隔：小批错峰，避免与可见窗口预取/交互抢主线程与后端并行池 */
  coverLocalGapMs: 90,
  /**
   * 首屏之后后台 512px 封面预热的最大并行批次数：
   * 并发 3 批时同脚本观测到冷切本地列表首图抖动到 395.7ms、峰值 RSS 184.8MB，
   * 且滚动清晰度未获得额外收益；保持串行（每批落定后再隔一段补下一批），
   * 不与当前可见窗口的紧急预取、切页渲染争资源。
   */
  coverGridConcurrency: 1,
} as const
