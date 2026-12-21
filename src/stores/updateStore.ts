import { create } from 'zustand'
import { APP_CONFIG } from '../config'
import { fetchLatestUpdate, type UpdateInfo } from '../utils/updateChecker'

/** localStorage 缓存：5 分钟内复用，避免频繁请求 GitHub API 触发 60 次/小时限流 */
export const UPDATE_CACHE_KEY = 'jlocal-update-check'
export const UPDATE_CACHE_TTL = 5 * 60 * 1000
/** 单次检查更新的最长等待时间：网络挂起时主动中止，避免 isChecking 永久为 true */
export const UPDATE_CHECK_TIMEOUT_MS = 12_000

interface CachedUpdateInfo extends UpdateInfo {
  cachedAt: number
}

export function getCachedUpdateInfo(now: number = Date.now()): UpdateInfo | null {
  try {
    const raw = localStorage.getItem(UPDATE_CACHE_KEY)
    if (!raw) return null
    const cached = JSON.parse(raw) as Partial<CachedUpdateInfo>
    if (!cached || typeof cached.cachedAt !== 'number') return null
    if (now - cached.cachedAt > UPDATE_CACHE_TTL) return null
    if (cached.currentVersion !== APP_CONFIG.version) return null
    if (typeof cached.latestVersion !== 'string' || !cached.latestVersion) return null
    if (typeof cached.hasUpdate !== 'boolean') return null
    // 兼容 0.15.1 之前缓存缺少 source/isPrerelease 字段的情况
    return {
      hasUpdate: cached.hasUpdate,
      latestVersion: cached.latestVersion,
      currentVersion: cached.currentVersion,
      releaseUrl: cached.releaseUrl || APP_CONFIG.releasesUrl,
      releaseNotes: typeof cached.releaseNotes === 'string' ? cached.releaseNotes : '',
      publishedAt: typeof cached.publishedAt === 'string' ? cached.publishedAt : '',
      source: cached.source === 'tag' ? 'tag' : 'release',
      isPrerelease: Boolean(cached.isPrerelease),
    }
  } catch {
    return null
  }
}

export function setCachedUpdateInfo(info: UpdateInfo, now: number = Date.now()): void {
  try {
    const cached: CachedUpdateInfo = { ...info, cachedAt: now }
    localStorage.setItem(UPDATE_CACHE_KEY, JSON.stringify(cached))
  } catch {
    // localStorage 不可用时静默忽略
  }
}

interface UpdateState {
  updateInfo: UpdateInfo | null
  isChecking: boolean
  error: string | null
  /** 用户在本会话内点过「忽略」的版本；手动重新检查会清除 */
  dismissedVersion: string | null
  checkUpdate: (force?: boolean) => Promise<boolean>
  clearUpdateInfo: () => void
}

// 模块级保存当前请求控制器：新请求会取消上一个，避免竞态
let activeController: AbortController | null = null

export const useUpdateStore = create<UpdateState>((set, get) => ({
  updateInfo: null,
  isChecking: false,
  error: null,
  dismissedVersion: null,

  checkUpdate: async (force = false) => {
    if (!force) {
      const cached = getCachedUpdateInfo()
      if (cached) {
        if (get().dismissedVersion === cached.latestVersion) {
          set({ updateInfo: null, error: null })
          return false
        }
        set({ updateInfo: cached, error: null })
        return cached.hasUpdate
      }
      // 已有自动检查在进行中时不重复发起（例如 App 与设置页同时挂载）
      if (get().isChecking) return false
    }

    activeController?.abort()
    const controller = new AbortController()
    activeController = controller

    set({ isChecking: true, error: null, dismissedVersion: force ? null : get().dismissedVersion })

    let timedOut = false
    const timeoutId = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, UPDATE_CHECK_TIMEOUT_MS)

    try {
      const info = await fetchLatestUpdate(APP_CONFIG.version, fetch, controller.signal)
      setCachedUpdateInfo(info)
      if (!force && get().dismissedVersion === info.latestVersion) {
        set({ updateInfo: null })
        return false
      }
      set({ updateInfo: info })
      return info.hasUpdate
    } catch (err) {
      if (timedOut) {
        if (activeController === controller) {
          set({ error: '检查更新超时，请检查网络后重试' })
        }
        return false
      }
      if (err instanceof Error && err.name === 'AbortError') return false
      const message = err instanceof Error ? err.message : '检查更新失败'
      if (activeController === controller) {
        set({ error: message })
      }
      return false
    } finally {
      clearTimeout(timeoutId)
      if (activeController === controller) {
        activeController = null
        set({ isChecking: false })
      }
    }
  },

  clearUpdateInfo: () => {
    const version = get().updateInfo?.latestVersion ?? null
    set({ updateInfo: null, error: null, dismissedVersion: version })
  },
}))

/** 测试用：重置全局更新状态与缓存 */
export function resetUpdateStoreForTest(): void {
  activeController?.abort()
  activeController = null
  useUpdateStore.setState({
    updateInfo: null,
    isChecking: false,
    error: null,
    dismissedVersion: null,
  })
}
