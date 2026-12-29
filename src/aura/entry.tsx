import ReactDOM from 'react-dom/client'
import 'sonner/dist/styles.css'
import '../styles/index.css'
import { applyPlatformClass } from '../utils/platform'
import { applyPerformanceClass } from '../utils/performance'
import { installGlobalErrorReporting } from '../utils/diagnostics'
import { initDomTranslation } from '../i18n/domTranslator'
import { applyInitialThemeAndShell } from '../utils/themeBootstrap'
import { hideStartupSplashForMiniPopup } from '../utils/startupShell'
import { markStartupPhase } from '../utils/startupMetrics'
import { mountAuraEntry } from './mountAuraEntry'

/**
 * Aura (Beta) 独立启动入口：由 vite --mode aura 把 index.html / startup-mini.html 的脚本
 * 指向本文件，不再经过 src/main.tsx 或 src/startupMini.tsx，避免把标准主界面与启动 Mini
 * 入口依赖带进 Aura 包。
 */
const earlyStartupAt = (window as Window & { __jlocalStartupT0?: number }).__jlocalStartupT0
markStartupPhase('script-start', typeof earlyStartupAt === 'number' ? earlyStartupAt : undefined)

applyPlatformClass()
applyPerformanceClass()
installGlobalErrorReporting()
initDomTranslation()
applyInitialThemeAndShell(document.documentElement, { applyShell: false })
markStartupPhase('theme-applied')

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found in DOM')
markStartupPhase('render-called')

// Windows Mini 右键菜单 / 歌单选择器仍运行在独立的小弹窗里（?miniPopup=1）；
// Aura 构建的 index.html 已指向本入口，所以这里需要接管弹窗分支。
const isMiniPopup = new URLSearchParams(window.location.search).has('miniPopup')
if (isMiniPopup) {
  hideStartupSplashForMiniPopup()
  document.documentElement.style.background = 'transparent'
  document.body.style.background = 'transparent'
  document.documentElement.style.overflow = 'hidden'
  document.body.style.overflow = 'hidden'
  void import('../components/MiniPopupView').then(({ default: MiniPopupView }) => {
    ReactDOM.createRoot(root).render(<MiniPopupView />)
  })
} else {
  mountAuraEntry(root)
}
