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

/** 进入 mini：恢复上次记住的歌词 / 正在播放列表开关 */
export function restoreMiniPanels(): void {
  useMiniLyricsStore.getState().restore()
  useMiniQueueStore.getState().restore()
  // 历史/异常数据里两个开关同时为 true 时只保留正在播放列表，避免两个浮层叠在一起
  if (useMiniLyricsStore.getState().open && useMiniQueueStore.getState().open) {
    useMiniLyricsStore.getState().suspend()
  }
}

/** 退出 mini：收起两个面板，但保留用户记忆供下次进入恢复 */
export function suspendMiniPanels(): void {
  useMiniLyricsStore.getState().suspend()
  useMiniQueueStore.getState().suspend()
}
