import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import 'sonner/dist/styles.css'
import './styles/index.css'
import { applyPlatformClass } from './utils/platform'
import { applyPerformanceClass } from './utils/performance'
import { installGlobalErrorReporting } from './utils/diagnostics'
import { initDomTranslation } from './i18n/domTranslator'
import { applyInitialThemeAndShell } from './utils/themeBootstrap'
import { applyInitialUiScale } from './utils/uiScaleBootstrap'
import { markStartupPhase } from './utils/startupMetrics'
import { hideStartupSplashForMiniPopup, setStartupScaleTask } from './utils/startupShell'
import { IS_AURA_EDITION } from './config/edition'

// 起点优先用 public/startup-bootstrap.js 在模块脚本求值前的打点（含模块加载/求值耗时）
const earlyStartupAt = (window as Window & { __jlocalStartupT0?: number }).__jlocalStartupT0
markStartupPhase('script-start', typeof earlyStartupAt === 'number' ? earlyStartupAt : undefined)

// 在首帧渲染前挂平台 class（Windows 字体 / 滚动条 / mini 模式背景适配）与低性能设备降载 class
applyPlatformClass()
applyPerformanceClass()
// 全局 error / unhandledrejection 上报到持久化日志，方便本机排查崩溃
installGlobalErrorReporting()
// 英文模式：在首帧前挂 DOM 翻译观察器，并随语言切换实时恢复/翻译
initDomTranslation()

// Windows mini 的右键菜单 / 歌单选择器运行在独立的小弹窗里（?miniPopup=1）：
// 只加载弹窗组件，不初始化主界面、播放器与庞大的 App 依赖。
const isMiniPopup = new URLSearchParams(window.location.search).has('miniPopup')

// 渲染前同步从 localStorage 裁决主题与背景，在 React 挂载前把 --primary-color 与
// 背景壳层 class/dataset 写到 <html>，消除首帧主题/背景闪烁（FOUC）。
// 解析规则与 themeStore / backgroundStore 的 persist merge/migrate 完全同源。
// miniPopup 为透明弹窗：只写主色，背景壳层交给 MiniPopupView 自管。
applyInitialThemeAndShell(document.documentElement, {
  applyShell: !isMiniPopup && !IS_AURA_EDITION,
})
markStartupPhase('theme-applied')

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found in DOM')

if (IS_AURA_EDITION) {
  // Aura Beta（macOS 主入口）：按需加载独立引导与根组件，不进入完整 App 主界面
  markStartupPhase('render-called')
  void import('./aura/mountAuraEntry').then(({ mountAuraEntry }) => {
    mountAuraEntry(root)
  })
} else if (isMiniPopup) {
  // 透明弹窗：先移除首帧启动壳/深色兜底，背景交给 MiniPopupView 内部带圆角与阴影的浮层面板，
  // html / body 必须保持透明，避免圆角外出现一整块方形底色
  hideStartupSplashForMiniPopup()
  document.documentElement.style.background = 'transparent'
  document.body.style.background = 'transparent'
  document.documentElement.style.overflow = 'hidden'
  document.body.style.overflow = 'hidden'
  void import('./components/MiniPopupView').then(({ default: MiniPopupView }) => {
    ReactDOM.createRoot(root).render(<MiniPopupView />)
  })
} else {
  // S5-21：UI 缩放与 React 首帧并行——缩放 IPC 不再阻塞 React 挂载/初始数据请求；
  // Windows 启动壳（index.html）盖在上层，等 React 首帧已提交且缩放到目标档位后再退场，
  // 既缩短可交互等待，又不会先按 1.0× 露出一帧再跳变。
  markStartupPhase('scale-start')
  const scaleTask = applyInitialUiScale()
  setStartupScaleTask(scaleTask)
  markStartupPhase('render-called')
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  )
}
