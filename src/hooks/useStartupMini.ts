import { useEffect, useRef, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { invokeRaw } from '../api/core'
import { restoreStartupMiniPlayer } from '../utils/startupMiniPlayer'
import { reportFrontendLog } from '../utils/diagnostics'
import { isMacOS } from '../utils/platform'
import type { MiniPhase } from './useMiniTransition'

type StartupLaunchMode = 'pending' | 'mini' | 'main'

/** 启动模式查询超时：超时后不能把隐藏主窗口留成不可见 */
const STARTUP_MODE_TIMEOUT_MS = 3000
/** 原生 Mini 能力检测超时：原生模块异常时回退可见主界面 */
const STARTUP_NATIVE_TIMEOUT_MS = 3000

async function showStartupWindow(reason: string): Promise<void> {
  try {
    const win = getCurrentWindow()
    await win.show()
    await win.setFocus()
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    reportFrontendLog('WARN', `启动窗口显示兜底失败: ${reason}`, message)
    console.warn(`[startup-mini] 窗口显示兜底失败（${reason}）:`, err)
  }
}

interface StartupMiniOptions {
  nativeMiniChecked: boolean
  nativeMiniModeActive: boolean
  miniActive: boolean
  miniPhase: MiniPhase
  miniReady: boolean
  handleToggleMini: () => void
}

/**
 * macOS 冷启动即 Mini 的启动编排：
 * - 启动方式由 Rust `get_startup_interface_mode` 明确返回，浏览器 / 测试环境不触发；
 * - macOS 窗口配置以隐藏方式创建，先恢复当前歌曲，等原生 Mini 能力检查完成后再进入 Mini；
 * - 默认走现有 SwiftUI 原生 Mini（显示前恢复上次保存位置，不先居中闪现）；
 * - 原生不可用 / 开关关闭 / 运行期显示失败时回退 React Mini，等尺寸与位置就绪后再 show 窗口；
 * - 启动模式或能力查询异常时显示主窗口兜底，避免应用完全不可见。
 */
export function useStartupMini({
  nativeMiniChecked,
  nativeMiniModeActive,
  miniActive,
  miniPhase,
  miniReady,
  handleToggleMini,
}: StartupMiniOptions): void {
  const [launchMode, setLaunchMode] = useState<StartupLaunchMode>(() =>
    isMacOS ? 'pending' : 'main'
  )
  const enteredRef = useRef(false)
  const startupSessionRef = useRef(false)
  const reactWindowShownRef = useRef(false)
  const handleToggleRef = useRef(handleToggleMini)
  handleToggleRef.current = handleToggleMini

  // 只在 Tauri 后端明确标记为 Mini 冷启动时触发；浏览器冒烟 / 单测默认走主界面。
  useEffect(() => {
    if (!isMacOS) return
    let settled = false
    const timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      setLaunchMode('main')
      reportFrontendLog('WARN', '查询启动首屏模式超时，显示主窗口兜底')
      void showStartupWindow('查询启动首屏模式超时')
    }, STARTUP_MODE_TIMEOUT_MS)

    void invokeRaw<string>('get_startup_interface_mode')
      .then(async (mode) => {
        if (settled) return
        let shouldEnterMini = mode === 'mini'
        // 仅窗口仍保持启动隐藏态时才自动进入 Mini；主界面已可见时（例如开发期页面重载）
        // 不再强制切回 Mini，避免打断当前正在使用的界面。
        if (shouldEnterMini) {
          try {
            if (await getCurrentWindow().isVisible()) shouldEnterMini = false
          } catch {
            // 查询可见性失败时维持启动配置语义（新配置窗口默认隐藏）
          }
        }
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        setLaunchMode(shouldEnterMini ? 'mini' : 'main')
      })
      .catch((err) => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        const message = err instanceof Error ? err.message : String(err)
        reportFrontendLog('WARN', '查询启动首屏模式失败，显示主窗口兜底', message)
        console.warn('[startup-mini] 查询启动首屏模式失败，显示主窗口兜底:', err)
        setLaunchMode('main')
        void showStartupWindow('查询启动首屏模式失败')
      })

    return () => {
      settled = true
      window.clearTimeout(timer)
    }
  }, [])

  // 等原生 Mini 能力检测完成再进入，避免在检测结果出来前锁死 React Mini 路径。
  useEffect(() => {
    if (launchMode !== 'mini' || !nativeMiniChecked || enteredRef.current) return
    enteredRef.current = true
    startupSessionRef.current = true
    restoreStartupMiniPlayer()
    handleToggleRef.current()
  }, [launchMode, nativeMiniChecked])

  // 能力检测长时间无结果：放弃自动 Mini，显示主窗口兜底，避免隐藏窗口永久不可见。
  useEffect(() => {
    if (launchMode !== 'mini' || nativeMiniChecked || enteredRef.current) return
    const timer = window.setTimeout(() => {
      if (enteredRef.current) return
      reportFrontendLog('WARN', '等待原生 Mini 能力检测超时，显示主窗口兜底')
      setLaunchMode('main')
      void showStartupWindow('等待原生 Mini 能力检测超时')
    }, STARTUP_NATIVE_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [launchMode, nativeMiniChecked])

  // React Mini 回退路径：窗口以隐藏方式创建，必须等尺寸与保存位置都落定后再 show。
  useEffect(() => {
    if (!startupSessionRef.current) return
    if (!miniActive) {
      startupSessionRef.current = false
      return
    }
    if (nativeMiniModeActive || reactWindowShownRef.current) return
    if (miniPhase !== 'mini' || !miniReady) return
    reactWindowShownRef.current = true
    void showStartupWindow('显示启动 Mini 窗口')
  }, [miniActive, miniPhase, miniReady, nativeMiniModeActive])
}
