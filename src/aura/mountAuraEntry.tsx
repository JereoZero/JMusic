import ReactDOM from 'react-dom/client'
import AuraRoot from './AuraRoot'
import { usePlayerStore } from '../stores/playerStore'
import { initCoverStore } from '../stores/coverStore'
import { suspendMiniPanels } from '../stores/miniPanels'
import { hideStartupSplashForMiniPopup } from '../utils/startupShell'
import { applyInitialUiScale } from '../utils/uiScaleBootstrap'
import {
  restoreStartupMiniFromBackend,
  restoreStartupMiniPlayer,
  scheduleStartupMiniQueueHydration,
} from '../utils/startupMiniPlayer'
import * as api from '../api/modules'

/**
 * Aura Beta 的主入口（macOS 走 index.html）：在 React 挂载前完成与 Windows startup-mini 同口径的
 * 启动引导（透明窗口、恢复上次歌曲/封面、播放器事件、UI 缩放），然后直接挂 AuraRoot。
 */
export function mountAuraEntry(root: HTMLElement): void {
  hideStartupSplashForMiniPopup()
  suspendMiniPanels()

  const docEl = document.documentElement
  docEl.classList.add('mini-mode')
  docEl.style.background = 'transparent'
  document.body.style.background = 'transparent'
  docEl.style.overflow = 'hidden'
  document.body.style.overflow = 'hidden'

  const initialSong = restoreStartupMiniPlayer()
  initCoverStore()
  usePlayerStore.getState().initEventListeners()
  usePlayerStore.getState().initMediaSession()
  void usePlayerStore.getState().refreshPlaybackSettings()
  void api.setVolume(usePlayerStore.getState().volume).catch(() => {})
  if (!initialSong) {
    void restoreStartupMiniFromBackend()
  }
  void applyInitialUiScale()

  ReactDOM.createRoot(root).render(<AuraRoot />)
  scheduleStartupMiniQueueHydration()
}
