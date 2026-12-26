import { useEffect } from 'react'
import { invokeRaw } from '../api/core'
import { isMacOS } from '../utils/platform'
import {
  buildNativeGlassSnapshot,
  collectNativeGlassItemInputs,
} from '../utils/nativeGlass'

/**
 * 同步 macOS 原生按钮玻璃高光/描边覆盖层：
 * - 仅在 macOS + 「液态玻璃质感」开关开启 + 正常主界面时运行；
 * - 逐帧采样固定控件几何，仅在变化时把快照发给 Rust/SwiftUI；
 * - 关闭、卸载或命令失败时隐藏原生覆盖层并保留纯 CSS 外观。
 */
export default function NativeGlassOverlaySync({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    if (!isMacOS) return

    let cancelled = false
    let rafId: number | null = null
    let lastPayload = ''
    let stopped = false

    const hide = () => {
      void invokeRaw<boolean>('native_glass_hide').catch(() => {})
    }

    if (!enabled) {
      hide()
      return
    }

    const tick = () => {
      if (cancelled || stopped) return
      const snapshot = buildNativeGlassSnapshot(
        collectNativeGlassItemInputs(document),
        window.innerWidth,
        window.innerHeight
      )
      const payload = JSON.stringify(snapshot)
      if (payload !== lastPayload) {
        lastPayload = payload
        void invokeRaw<boolean>('native_glass_update', { snapshot })
          .then((ok) => {
            if (!ok) stopped = true
          })
          .catch((err) => {
            stopped = true
            console.warn(
              '[native-glass] 同步 macOS 原生玻璃覆盖层失败，保留 CSS 外观',
              err
            )
          })
      }
      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)

    return () => {
      cancelled = true
      if (rafId !== null) cancelAnimationFrame(rafId)
      hide()
    }
  }, [enabled])

  return null
}