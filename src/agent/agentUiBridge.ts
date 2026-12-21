/**
 * App 与 Agent 控制层之间的界面桥。
 *
 * 只暴露白名单所需的界面动作与界面状态，不暴露任意 setState / 路由跳转 / DOM 操作。
 */
export interface AgentUiSnapshot {
  lyricsOpen: boolean
  mini: boolean
  miniLyricsOpen: boolean
}

export interface AgentUiHandlers {
  openLyrics: () => void
  closeLyrics: () => void
  setLyricsStyle: (style: 1 | 2 | 3) => void
  openMiniLyrics: () => void
  closeMiniLyrics: () => void
  enterMini: () => void
  exitMini: () => void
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
