/** 全局返回 / 前进请求事件：当前视图若有详情页可 preventDefault 消费 */
export const NAV_BACK_EVENT = 'jlocal:nav-back'
export const NAV_FORWARD_EVENT = 'jlocal:nav-forward'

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
