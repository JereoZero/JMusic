import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles/index.css'
import { applyPlatformClass } from './utils/platform'
import { applyPerformanceClass } from './utils/performance'
import { installGlobalErrorReporting } from './utils/diagnostics'
import { initDomTranslation } from './i18n/domTranslator'
import { applyInitialThemeAndShell } from './utils/themeBootstrap'
import { applyInitialUiScale } from './utils/uiScaleBootstrap'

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
applyInitialThemeAndShell(document.documentElement, { applyShell: !isMiniPopup })

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found in DOM')

if (isMiniPopup) {
  // 透明弹窗：背景交给 MiniPopupView 内部带圆角与阴影的浮层面板，
  // html / body 必须保持透明，避免圆角外出现一整块方形底色
  document.documentElement.style.background = 'transparent'
  document.body.style.background = 'transparent'
  document.documentElement.style.overflow = 'hidden'
  document.body.style.overflow = 'hidden'
  void import('./components/MiniPopupView').then(({ default: MiniPopupView }) => {
    ReactDOM.createRoot(root).render(<MiniPopupView />)
  })
} else {
  // 非默认 UI 缩放要在首帧绘制前应用，否则会先按 1.0× 绘制再跳变；
  // 等待 setZoom 落定（失败不阻塞）后再挂载 React。
  void (async () => {
    await applyInitialUiScale()
    ReactDOM.createRoot(root).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    )
  })()
}
