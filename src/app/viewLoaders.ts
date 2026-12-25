import type { ViewType } from '../types'

// 仅在实际切到对应视图/进入歌词页时才加载：
// LyricsView 依赖 lrc-file-parser，SettingsView 体积较大，都无需进首屏关键路径。
// 首屏默认渲染的 LikedView 保持静态引入，避免组件懒加载反而增加首屏开销。
export const loadLocalView = () => import('../views/LocalView')
export const loadAlbumsView = () => import('../views/AlbumsView')
export const loadPlaylistsView = () => import('../views/PlaylistsView')
export const loadHiddenView = () => import('../views/HiddenView')
export const loadHistoryView = () => import('../views/HistoryView')
export const loadSettingsView = () => import('../views/SettingsView')
export const loadLyricsView = () => import('../views/LyricsView')
export const loadMiniPlayerView = () => import('../views/MiniPlayerView')

// 弹层也懒加载：它们是 framer-motion 在首屏的唯一静态消费者，
// 拆出后 motion-vendor（gzip 41.6KB）不再进首屏。首次打开才加载，
// 加载后保持挂载（AnimatePresence 的退出动画依赖组件存活）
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

// 预热调度时序（ms）：首屏后尽快并行加载各视图 chunk，封面预取排在其后。
// #258：旧版 800ms 延迟 + 串行 gap 会让启动后立即切页仍等待 chunk，出现加载态/卡顿。
export const WARMUP_TIMING = {
  /** 首批（mini / 歌词 chunk）启动延迟 */
  priorityStartDelay: 120,
  /** 常用视图在首批完成后并行预热的启动延迟 */
  commonStartDelay: 40,
  /** 冷门视图 / 弹层在首批完成后并行预热的启动延迟 */
  coldStartDelay: 200,
  /** 常用视图 chunk 加载完成后的延迟，再启动封面首屏预取，避免抢占切页资源（S5-09） */
  coverStartDelay: 700,
  /** 封面首屏预取：每批路径数 */
  coverBatchSize: 15,
  /** 封面批次之间的间隔 */
  coverGapMs: 250,
  /** 封面预取最多预取的专辑 / 歌手代表曲目数 */
  coverMaxAlbums: 40,
  coverMaxArtists: 20,
} as const
