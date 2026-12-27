/**
 * App 与 Agent 控制层之间的界面桥。
 *
 * 只暴露白名单所需的界面动作与界面状态，不暴露任意 setState / 路由跳转 / DOM 操作。
 */
import type { ImmersiveLyricsStyleNumber } from '../utils/lyricsStyle'
export interface AgentUiSnapshot {
  lyricsOpen: boolean
  mini: boolean
  miniLyricsOpen: boolean
  miniQueueOpen: boolean
  currentView: string
  sidebarCollapsed: boolean
  queuePanelOpen: boolean
}

/** Agent 可进入的界面：侧栏全部视图 + 专辑视图下的「专辑 / 歌手」浏览方式 */
export type AgentViewTarget =
  'liked' | 'history' | 'local' | 'albums' | 'artists' | 'playlists' | 'hidden' | 'settings'

export interface AgentUiHandlers {
  openLyrics: () => void
  closeLyrics: () => void
  setLyricsStyle: (style: ImmersiveLyricsStyleNumber) => void
  openMiniLyrics: () => void
  closeMiniLyrics: () => void
  /** 打开 mini 正在播放列表（会收起 mini 歌词，打开队列时互斥） */
  openMiniQueue: () => void
  closeMiniQueue: () => void
  enterMini: () => void
  exitMini: () => void
  /** 切换到基础界面（点击侧栏同款效果）；albums / artists 会进入专辑视图并切到对应浏览方式 */
  openView: (view: AgentViewTarget) => void
  /** 进入专辑 / 歌手详情并停留在该界面（由 App 切到专辑视图，AlbumsView 消费请求） */
  openArtist: (artistKey: string) => void
  openAlbum: (albumKey: string) => void
  /** 进入歌单详情并停留在该界面（由 App 切到歌单视图，PlaylistsView 消费请求） */
  openPlaylist: (playlistId: string) => void
  /** 收起 / 展开左侧栏（与侧栏底部按钮同款状态） */
  setSidebarCollapsed: (collapsed: boolean) => void
  /** 打开 / 关闭播放队列面板（只控制面板显隐，不修改队列内容） */
  setQueuePanelOpen: (open: boolean) => void
  /** 触发当前视图的「正在播放」定位 */
  locateCurrent: () => void
  getUiState: () => AgentUiSnapshot
}

let handlers: AgentUiHandlers | null = null

export function registerAgentUiHandlers(next: AgentUiHandlers): () => void {
  handlers = next
  return () => {
    if (handlers === next) handlers = null
  }
}

export function getAgentUiHandlers(): AgentUiHandlers | null {
  return handlers
}
