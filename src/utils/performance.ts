import {
  prefersReducedTransparencyNow,
  subscribeReducedTransparencyChange,
} from './accessibilityPreferences'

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

interface HardwareProfile {
  cores: number | null
  memoryGb: number | null
}

let cachedHardware: HardwareProfile | null = null
let stopPerformanceClassSync: (() => void) | null = null

function getHardwareProfile(): HardwareProfile {
  if (cachedHardware) return cachedHardware
  if (typeof navigator === 'undefined') {
    cachedHardware = { cores: null, memoryGb: null }
    return cachedHardware
  }
  const nav = navigator as Navigator & { deviceMemory?: number }
  cachedHardware = {
    cores: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    memoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
  }
  return cachedHardware
}

export function getDevicePerformanceProfile(): DevicePerformanceProfile {
  const { cores, memoryGb } = getHardwareProfile()
  // 降低透明度不缓存：系统设置可在运行中切换，每次按实时媒体查询计算
  const reducedTransparency = prefersReducedTransparencyNow()
  // 仅把真正低配的设备视为低性能：≤2 核（或 4GB 及以下内存），或系统明确要求降低透明度。
  // 注意：macOS WKWebView 在部分 Apple Silicon 机器上把 navigator.hardwareConcurrency
  // 上报为 4（实测 6 核本机返回 4）；若按 <=4 判定会导致 Mac 单端被降级，
  // 关闭播放键 hover 缩放与「正在播放」弹性定位，而 Windows 正常，形成平台分叉。
  const lowPerformance =
    (cores != null && cores > 0 && cores <= 2) ||
    (memoryGb != null && memoryGb <= 4) ||
    reducedTransparency
  return { lowPerformance, cores, memoryGb, reducedTransparency }
}

export function isLowPerformanceDevice(): boolean {
  return getDevicePerformanceProfile().lowPerformance
}

/**
 * 首帧前挂到 <html> 上，CSS 可据此降低背景模糊 / 毛玻璃开销；
 * 同时监听系统「降低透明度」变化，运行中切换时同步更新根 class。
 */
export function applyPerformanceClass(): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const sync = () => {
    if (document.documentElement === root) {
      root.classList.toggle('low-performance', isLowPerformanceDevice())
    }
  }
  sync()
  // 重入时先清理旧监听，避免重复挂载或多份入口叠加监听
  stopPerformanceClassSync?.()
  stopPerformanceClassSync = subscribeReducedTransparencyChange(() => sync())
}

/** 测试用：清空探测缓存并移除根 class 监听 */
export function resetPerformanceProfileCache(): void {
  cachedHardware = null
  stopPerformanceClassSync?.()
  stopPerformanceClassSync = null
}
