import { markStartupPhase } from './startupMetrics'

/**
 * 首帧启动壳（index.html 中的 #startup-splash）与 React / UI 缩放的交接控制（S5-21）。
 *
 * - Windows：WebView2 在 JS/CSS 执行前先绘制静态启动壳（深色品牌底，避免整窗纯白）；
 * - 所有平台：React 立即挂载（不再等非默认 UI 缩放的 setZoom IPC），缩放与 React 首帧并行；
 *   等 React 已挂载且缩放落定后再移除启动壳并露出界面，避免缩放到位的首帧跳变；
 * - 独立 mini 弹窗（?miniPopup=1）必须立即移除启动壳，保证透明圆角背景不被遮挡。
 */
let hasScaleTask = false
let scaleSettled = false
let interactive = false
let revealed = false
let revealTimer: number | null = null
const SPLASH_FADE_MS = 200

export function setStartupScaleTask(task: Promise<unknown>): void {
  hasScaleTask = true
  scaleSettled = false
  const settle = () => {
    scaleSettled = true
    markStartupPhase('scale-ready')
    maybeRevealApp()
  }
  void task.then(settle, settle)
}

/** React 已提交首帧并开始挂载副作用时调用（由 App 入口 effect 触发） */
export function notifyAppInteractive(): void {
  if (interactive) return
  interactive = true
  markStartupPhase('app-interactive')
  if (!hasScaleTask) scaleSettled = true
  maybeRevealApp()
}

function clearRevealTimer(): void {
  if (revealTimer != null && typeof window !== 'undefined') {
    window.clearTimeout(revealTimer)
  }
  revealTimer = null
}

function maybeRevealApp(): void {
  if (revealed || !interactive || !scaleSettled) return
  revealed = true
  if (typeof document === 'undefined') {
    markStartupPhase('splash-revealed')
    return
  }
  document.documentElement.classList.remove('startup-booting')
  const splash = document.getElementById('startup-splash')
  if (!splash) {
    markStartupPhase('splash-revealed')
    return
  }
  const finish = () => {
    if (splash.isConnected) splash.remove()
    markStartupPhase('splash-revealed')
  }
  const reduceMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true
  if (typeof window === 'undefined' || reduceMotion) {
    finish()
    return
  }
  splash.classList.add('startup-splash--leaving')
  revealTimer = window.setTimeout(() => {
    revealTimer = null
    finish()
  }, SPLASH_FADE_MS)
}

/** 独立 mini 弹窗入口调用：立即移除启动壳与启动期背景，避免透明窗口出现深色遮罩 */
export function hideStartupSplashForMiniPopup(): void {
  revealed = true
  clearRevealTimer()
  if (typeof document === 'undefined') return
  document.documentElement.classList.remove('startup-booting')
  document.getElementById('startup-splash')?.remove()
}

/** 仅供单测重置模块状态 */
export function __resetStartupShellForTests(): void {
  clearRevealTimer()
  hasScaleTask = false
  scaleSettled = false
  interactive = false
  revealed = false
}
