import { getCurrentWebview } from '@tauri-apps/api/webview'
import { UI_SCALE_CONFIG, migrateLegacyUiScale, type UiScale } from '../stores/uiStore'
import { readStorageString } from './storage'

/**
 * UI 缩放首帧引导。
 *
 * 之前缩放只在 React 挂载后的 `useAppLifecycle` effect 中通过 `Webview.setZoom` 异步应用：
 * 非默认缩放的窗口会先按 1.0× 绘制一帧再跳变。这里把持久化状态裁决成纯函数，
 * `main.tsx` 启动时先发出 `setZoom`（S5-21 起与 React 挂载并行，由启动壳遮住过渡帧）；
 * 同档位在途请求会复用同一个 Promise，避免 `useAppLifecycle` 首次 effect 重复下发 IPC。
 */

export const UI_SCALE_STORAGE_KEY = 'ui-scale-storage'
export const UI_SCALE_STORAGE_VERSION = 3
export const DEFAULT_UI_SCALE: UiScale = 'medium'

export interface PersistedUiScaleState {
  scale: UiScale
}

/** 单测 / 极端异常恢复用：清空已记住的已应用档位 */
let lastAppliedScale: UiScale | null = null

/** 在途的 setZoom 请求：同档位非强制调用复用同一 Promise，避免首帧引导与生命周期 effect 重复 IPC */
let pendingScale: { scale: UiScale; promise: Promise<boolean> } | null = null

/** 与 uiStore persist migrate 同源的裁决：旧版 5 档映射到新版 9 档，非法 / 缺失回退标准 */
export function resolvePersistedUiScale(
  persisted: unknown,
  version: number
): PersistedUiScaleState {
  const state = (persisted ?? {}) as { scale?: unknown }
  const scale =
    version < 2
      ? migrateLegacyUiScale(state.scale)
      : migrateLegacyUiScale(state.scale ?? DEFAULT_UI_SCALE)
  return { scale }
}

/** 从 localStorage 读取并裁决 UI 缩放；坏 JSON / 缺失 / 非法值回退标准档 */
export function readStoredUiScale(): UiScale {
  const raw = readStorageString('local', UI_SCALE_STORAGE_KEY)
  if (!raw) return DEFAULT_UI_SCALE
  let parsed: { state?: unknown; version?: number } | null
  try {
    parsed = JSON.parse(raw)
  } catch {
    return DEFAULT_UI_SCALE
  }
  if (!parsed || typeof parsed !== 'object') return DEFAULT_UI_SCALE
  const version = typeof parsed.version === 'number' ? parsed.version : 0
  return resolvePersistedUiScale(parsed.state ?? parsed, version).scale
}

export function getUiScaleZoom(scale: UiScale): number {
  return (UI_SCALE_CONFIG[scale] ?? UI_SCALE_CONFIG[DEFAULT_UI_SCALE]).zoom
}

/**
 * 把指定缩放档位应用到当前 webview。
 * 同一档位已成功应用时跳过；需要强制重试（例如上次失败）时始终会重新下发。
 */
export async function applyUiScale(
  scale: UiScale,
  options?: { force?: boolean }
): Promise<boolean> {
  if (!options?.force) {
    if (lastAppliedScale === scale) return true
    if (pendingScale?.scale === scale) return pendingScale.promise
  }
  const zoom = getUiScaleZoom(scale)
  let resolveTask!: (applied: boolean) => void
  const promise = new Promise<boolean>((resolve) => {
    resolveTask = resolve
  })
  const entry = { scale, promise }
  pendingScale = entry
  try {
    // 保留同步调用 setZoom 的时序（首帧引导期望立刻发出 IPC），异常同样落到 catch
    const zoomResult = getCurrentWebview().setZoom(zoom)
    void Promise.resolve(zoomResult).then(
      () => {
        lastAppliedScale = scale
        if (pendingScale === entry) pendingScale = null
        resolveTask(true)
      },
      (error) => {
        if (lastAppliedScale === scale) lastAppliedScale = null
        console.error('Failed to apply UI scale:', error)
        if (pendingScale === entry) pendingScale = null
        resolveTask(false)
      }
    )
  } catch (error) {
    if (lastAppliedScale === scale) lastAppliedScale = null
    console.error('Failed to apply UI scale:', error)
    if (pendingScale === entry) pendingScale = null
    resolveTask(false)
  }
  return promise
}

/**
 * 首帧引导：读取持久化档位并立即尝试应用。
 * 标准档（zoom=1）是 webview 默认值，无需等待 IPC；非默认档返回在途 Promise，
 * 由启动壳（startupShell）决定何时露出界面，避免以 1.0× 露出首帧。应用失败不阻塞启动，
 * 后续生命周期 effect 仍会重试。
 */
export async function applyInitialUiScale(): Promise<void> {
  const scale = readStoredUiScale()
  if (scale === DEFAULT_UI_SCALE) {
    lastAppliedScale = DEFAULT_UI_SCALE
    return
  }
  await applyUiScale(scale, { force: true })
}

/** 仅供测试重置模块状态 */
export function __resetUiScaleBootstrapForTests(): void {
  lastAppliedScale = null
  pendingScale = null
}
