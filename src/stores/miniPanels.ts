import { useMiniLyricsStore } from './miniLyricsStore'
import { useMiniQueueStore } from './miniQueueStore'

/**
 * mini 底部两个浮层（歌词 / 正在播放列表）的互斥切换与生命周期：
 * 同一时间只展示一个面板，打开其中一个时收起另一个并记住新选择。
 */
export function toggleMiniLyricsPanel(): void {
  const next = !useMiniLyricsStore.getState().open
  useMiniLyricsStore.getState().setOpen(next)
  if (next) useMiniQueueStore.getState().setOpen(false)
}

export function toggleMiniQueuePanel(): void {
  const next = !useMiniQueueStore.getState().open
  useMiniQueueStore.getState().setOpen(next)
  if (next) useMiniLyricsStore.getState().setOpen(false)
}

/** mini 右键菜单「正在播放」：直接打开播放队列，并收起歌词浮层 */
export function openMiniQueuePanel(): void {
  useMiniQueueStore.getState().setOpen(true)
  useMiniLyricsStore.getState().setOpen(false)
}

/** 进入 mini：歌词恢复上次记住的开关；正在播放列表不跨会话记忆，每次进入默认收起 */
export function restoreMiniPanels(): void {
  useMiniLyricsStore.getState().restore()
  useMiniQueueStore.getState().restore()
}

/** 退出 mini：收起两个面板；歌词保留用户记忆，播放列表下次进入仍默认收起 */
export function suspendMiniPanels(): void {
  useMiniLyricsStore.getState().suspend()
  useMiniQueueStore.getState().suspend()
}
