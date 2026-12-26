import { useCallback, useEffect, useState } from 'react'

/**
 * 原生材质激活控制（S2-13）：Rust 安装失败时把 effective active 置 false，
 * 让 App 完整回退 CSS 背景/根遮罩（不再跳过 MainBackground），并避免同一配置下反复重试。
 * 当请求条件关闭后再次开启（例如切换主题或重新打开「macOS 原生材质」子开关）允许重新尝试。
 */
export function useNativeMaterialControl(requested: boolean) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!requested) setFailed(false)
  }, [requested])
  const handleFailure = useCallback(() => setFailed(true), [])
  return { active: requested && !failed, handleFailure }
}
