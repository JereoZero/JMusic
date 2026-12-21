/**
 * App 与 Agent 控制层之间的界面桥。
 *
 * 只暴露白名单所需的界面动作与界面状态，不暴露任意 setState / 路由跳转 / DOM 操作。
 */
export interface AgentUiSnapshot {
  lyricsOpen: boolean
  mini: boolean
  miniLyricsOpen: boolean
  currentView: string
}

/** Agent 可进入的界面：基础浏览视图 + 专辑视图下的「专辑 / 歌手」浏览方式 */
export type AgentViewTarget = 'liked' | 'history' | 'local' | 'albums' | 'artists' | 'playlists'

export interface AgentUiHandlers {
  openLyrics: () => void
  closeLyrics: () => void
  setLyricsStyle: (style: 1 | 2 | 3) => void
  openMiniLyrics: () => void
  closeMiniLyrics: () => void
  enterMini: () => void
  exitMini: () => void
  /** 切换到基础界面（点击侧栏同款效果）；albums / artists 会进入专辑视图并切到对应浏览方式 */
  openView: (view: AgentViewTarget) => void
  /** 进入专辑 / 歌手详情并停留在该界面（由 App 切到专辑视图，AlbumsView 消费请求） */
  openArtist: (artistKey: string) => void
  openAlbum: (albumKey: string) => void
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
