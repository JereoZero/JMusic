import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles/index.css'
import { applyPlatformClass } from './utils/platform'
import { installGlobalErrorReporting } from './utils/diagnostics'
import {
  THEMES,
  DEFAULT_THEME_ID,
  DEFAULT_CUSTOM_COLOR,
  CUSTOM_THEME_ID,
  isThemeId,
  normalizeHex,
} from './config/themes'

// 在首帧渲染前挂平台 class（Windows 字体 / 滚动条 / mini 模式背景适配）
applyPlatformClass()
// 全局 error / unhandledrejection 上报到持久化日志，方便本机排查崩溃
installGlobalErrorReporting()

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
    document.documentElement.style.setProperty('--primary-color', primary)
  } catch {
    // 解析失败时使用 :root 默认值，无需处理
  }
})()

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found in DOM')

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
