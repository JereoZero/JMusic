import type { BrowseMode } from '../types'

/** 全局返回 / 前进请求事件：当前视图若有详情页可 preventDefault 消费 */
export const NAV_BACK_EVENT = 'jlocal:nav-back'
export const NAV_FORWARD_EVENT = 'jlocal:nav-forward'
/** 再次点击已激活的「专辑 / 歌手」侧栏项：回到根列表并滚动到顶部 */
export const BROWSE_RESET_ROOT_EVENT = 'jlocal:browse-reset-root'
/** 详情页跨专辑 / 歌手关联打开后，返回时请求视图历史后退 */
export const VIEW_HISTORY_BACK_EVENT = 'jlocal:view-history-back'

export interface BrowseResetRootDetail {
  mode: BrowseMode
}

export function requestNavigateBack(): boolean {
  const event = new CustomEvent(NAV_BACK_EVENT, { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

export function requestNavigateForward(): boolean {
  const event = new CustomEvent(NAV_FORWARD_EVENT, { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

export function requestBrowseResetRoot(mode: BrowseMode): void {
  window.dispatchEvent(
    new CustomEvent<BrowseResetRootDetail>(BROWSE_RESET_ROOT_EVENT, { detail: { mode } })
  )
}

/** 请求沿顶层视图历史后退一步；有监听方消费时返回 true */
export function requestViewHistoryBack(): boolean {
  const event = new CustomEvent(VIEW_HISTORY_BACK_EVENT, { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}
