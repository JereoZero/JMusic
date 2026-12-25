import { reportFrontendLog } from './diagnostics'

/**
 * 冷启动前端阶段耗时采集（S5-21）。
 *
 * 时间基准为 WebView 导航时间原点 `performance.timeOrigin`（`performance.now()`），
 * 用于量化「WebView 导航 → JS 执行 → 主题/缩放就绪 → React 首帧可交互 → 关键数据/播放恢复」。
 * Rust 创窗到 WebView 导航起点之间的耗时需由 Rust 侧打点后对照，前端无法直接观测。
 *
 * 全部阶段就绪后只向持久化日志上报一次（INFO `[启动耗时]`），不额外弹 toast；
 * 未安装 Tauri 桥接（单测/普通浏览器）时由 reportFrontendLog 静默忽略。
 */
export type StartupPhase =
  | 'script-start'
  | 'theme-applied'
  | 'scale-start'
  | 'scale-ready'
  | 'render-called'
  | 'app-interactive'
  | 'splash-revealed'
  | 'critical-data-ready'
  | 'playback-restored'

const PHASE_ORDER: StartupPhase[] = [
  'script-start',
  'theme-applied',
  'scale-start',
  'scale-ready',
  'render-called',
  'app-interactive',
  'splash-revealed',
  'critical-data-ready',
  'playback-restored',
]

const PHASE_LABELS: Record<StartupPhase, string> = {
  'script-start': '脚本开始',
  'theme-applied': '主题首帧',
  'scale-start': '缩放应用开始',
  'scale-ready': '缩放就绪',
  'render-called': 'React渲染调用',
  'app-interactive': 'React首帧可交互',
  'splash-revealed': '启动壳退场',
  'critical-data-ready': '关键数据就绪',
  'playback-restored': '播放恢复完成',
}

const phases = new Map<StartupPhase, number>()
let firstPaintMs: number | null = null
let fcpMs: number | null = null
let reported = false
let paintObserver: PerformanceObserver | null = null

function roundMs(value: number): number {
  return Math.round(value * 10) / 10
}

function readPaintEntries(): void {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return
  }
  try {
    const entries = performance.getEntriesByType('paint') as PerformanceEntry[]
    for (const entry of entries) {
      if (entry.name === 'first-paint' && firstPaintMs == null) {
        firstPaintMs = roundMs(entry.startTime)
      } else if (entry.name === 'first-contentful-paint' && fcpMs == null) {
        fcpMs = roundMs(entry.startTime)
      }
    }
  } catch {
    // 旧 WebView 不支持 paint timing 时忽略
  }
}

function ensurePaintObserver(): void {
  readPaintEntries()
  if (paintObserver || typeof PerformanceObserver === 'undefined') return
  try {
    paintObserver = new PerformanceObserver(() => {
      readPaintEntries()
      maybeReportStartupMetrics()
    })
    paintObserver.observe({ type: 'paint', buffered: true })
  } catch {
    paintObserver = null
  }
}

function formatMs(value: number | null): string {
  return value == null ? '未记录' : `${value}ms`
}

export function formatStartupMetricsDetail(metrics: Record<string, number | null> = {}): string {
  const parts = PHASE_ORDER.filter((phase) => phases.has(phase)).map(
    (phase) => `${PHASE_LABELS[phase]}=${formatMs(phases.get(phase) ?? null)}`
  )
  parts.push(`首帧=${formatMs(metrics.firstPaint ?? firstPaintMs)}`)
  parts.push(`FCP=${formatMs(metrics.fcp ?? fcpMs)}`)
  return parts.join('；')
}

/**
 * 记录一个启动阶段（同阶段只记首次）。所有关键阶段完成后触发一次汇总上报。
 * @param atMs 可传入更早的绝对时间点（如 public/startup-bootstrap.js 在模块脚本前的打点）
 */
export function markStartupPhase(phase: StartupPhase, atMs?: number): void {
  if (!phases.has(phase)) {
    const now =
      typeof atMs === 'number' ? atMs : typeof performance !== 'undefined' ? performance.now() : 0
    phases.set(phase, roundMs(now))
    try {
      performance.mark?.(`jlocal:startup:${phase}`)
    } catch {
      // 性能标记失败不影响启动
    }
  }
  ensurePaintObserver()
  maybeReportStartupMetrics()
}

function maybeReportStartupMetrics(): void {
  if (reported) return
  if (
    !phases.has('app-interactive') ||
    !phases.has('critical-data-ready') ||
    !phases.has('playback-restored')
  ) {
    return
  }
  readPaintEntries()
  reported = true
  paintObserver?.disconnect()
  paintObserver = null
  reportFrontendLog('INFO', '[启动耗时]', formatStartupMetricsDetail())
}

export interface StartupMetricsSnapshot {
  phases: Partial<Record<StartupPhase, number>>
  firstPaint: number | null
  fcp: number | null
  reported: boolean
}

export function getStartupMetricsSnapshot(): StartupMetricsSnapshot {
  return {
    phases: Object.fromEntries(phases) as Partial<Record<StartupPhase, number>>,
    firstPaint: firstPaintMs,
    fcp: fcpMs,
    reported,
  }
}

/** 仅供单测重置模块状态 */
export function __resetStartupMetricsForTests(): void {
  phases.clear()
  firstPaintMs = null
  fcpMs = null
  reported = false
  paintObserver?.disconnect()
  paintObserver = null
}
