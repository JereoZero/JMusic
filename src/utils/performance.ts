/**
 * 轻量设备探测：仅依赖浏览器标准 / Chromium 常见字段，用于在低性能笔记本上
 * 自动给背景模糊与毛玻璃降载，而不是偷偷降低卡片封面清晰度。
 */
export interface DevicePerformanceProfile {
  lowPerformance: boolean
  cores: number | null
  memoryGb: number | null
  reducedTransparency: boolean
}

let cachedProfile: DevicePerformanceProfile | null = null

export function getDevicePerformanceProfile(): DevicePerformanceProfile {
  if (cachedProfile) return cachedProfile
  if (typeof navigator === 'undefined') {
    cachedProfile = {
      lowPerformance: false,
      cores: null,
      memoryGb: null,
      reducedTransparency: false,
    }
    return cachedProfile
  }
  const nav = navigator as Navigator & { deviceMemory?: number }
  const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null
  const memoryGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null
  // WebKit 没有 deviceMemory；macOS 的「降低透明度」等系统辅助功能可直接作为降载信号
  const reducedTransparency =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-transparency: reduce)')?.matches === true
  // 4 核及以下、4GB 及以下内存，或系统明确要求降低透明度的设备视为低性能设备
  const lowPerformance =
    (cores != null && cores > 0 && cores <= 4) ||
    (memoryGb != null && memoryGb <= 4) ||
    reducedTransparency
  cachedProfile = { lowPerformance, cores, memoryGb, reducedTransparency }
  return cachedProfile
}

export function isLowPerformanceDevice(): boolean {
  return getDevicePerformanceProfile().lowPerformance
}

/** 首帧前挂到 <html> 上，CSS 可据此降低背景模糊 / 毛玻璃开销 */
export function applyPerformanceClass(): void {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('low-performance', isLowPerformanceDevice())
}

/** 测试用：清空探测缓存，便于模拟不同硬件 */
export function resetPerformanceProfileCache(): void {
  cachedProfile = null
}
