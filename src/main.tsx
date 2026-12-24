import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles/index.css'
import { applyPlatformClass } from './utils/platform'
import { applyPerformanceClass } from './utils/performance'
import { installGlobalErrorReporting } from './utils/diagnostics'
import { initDomTranslation } from './i18n/domTranslator'
import {
  THEMES,
  DEFAULT_THEME_ID,
  DEFAULT_CUSTOM_COLOR,
  CUSTOM_THEME_ID,
  isThemeId,
  normalizeHex,
  ensureReadableAccent,
} from './config/themes'

// 在首帧渲染前挂平台 class（Windows 字体 / 滚动条 / mini 模式背景适配）与低性能设备降载 class
applyPlatformClass()
applyPerformanceClass()
// 全局 error / unhandledrejection 上报到持久化日志，方便本机排查崩溃
installGlobalErrorReporting()
// 英文模式：在首帧前挂 DOM 翻译观察器，并随语言切换实时恢复/翻译
initDomTranslation()

// 同步从 localStorage 读取主题，在 React 渲染前设置 CSS 变量，消除首帧主题闪烁（FOUC）
;(function applyInitialTheme() {
  try {
    const raw = localStorage.getItem('theme-storage')
    if (!raw) return
    const parsed = JSON.parse(raw)
    const themeId = parsed?.state?.currentThemeId
    let primary: string = THEMES[DEFAULT_THEME_ID].primary
    if (themeId === CUSTOM_THEME_ID) {
      primary = normalizeHex(parsed?.state?.customColor) ?? DEFAULT_CUSTOM_COLOR
    } else if (isThemeId(themeId)) {
      primary = THEMES[themeId].primary
    }
    document.documentElement.style.setProperty('--primary-color', ensureReadableAccent(primary))
  } catch {
    // 解析失败时使用 :root 默认值，无需处理
  }
})()

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found in DOM')

// Windows mini 的右键菜单 / 歌单选择器运行在独立的小弹窗里（?miniPopup=1）：
// 只加载弹窗组件，不初始化主界面、播放器与庞大的 App 依赖。
if (new URLSearchParams(window.location.search).has('miniPopup')) {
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
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  )
}
