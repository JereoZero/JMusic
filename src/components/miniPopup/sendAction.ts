import { emitTo } from '@tauri-apps/api/event'
import { MINI_POPUP_ACTION_EVENT, type MiniPopupAction } from '../../utils/miniPopupProtocol'

/** 交给主窗口执行的 Toast 文案由主窗口拥有；弹窗只负责选择并回传动作，随后隐藏自身等待下次右键 */
export async function sendAction(action: MiniPopupAction): Promise<void> {
  await emitTo('main', MINI_POPUP_ACTION_EVENT, action).catch((err) => {
    console.error('[mini-popup] 发送动作失败:', err)
  })
}
