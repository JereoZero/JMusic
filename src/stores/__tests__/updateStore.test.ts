import { beforeEach, describe, expect, it, vi } from 'vitest'
import { APP_CONFIG } from '../../config'
import {
  UPDATE_CACHE_KEY,
  UPDATE_CHECK_TIMEOUT_MS,
  getCachedUpdateInfo,
  resetUpdateStoreForTest,
  useUpdateStore,
} from '../updateStore'
import { RELEASES_API_URL } from '../../utils/updateChecker'

function mockFetch(releaseTag: string, tagName = releaseTag) {
  return vi.fn(async (url: string) => {
    if (url === RELEASES_API_URL) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            tag_name: releaseTag,
            html_url: `https://github.com/JereoZero/JMusic/releases/tag/${releaseTag}`,
            body: 'notes',
            published_at: '2026-12-21T00:00:00Z',
          },
        ],
      } as Response
    }
    return {
      ok: true,
      status: 200,
      json: async () => [{ name: tagName }],
    } as Response
  })
}

describe('updateStore 更新检查状态', () => {
  beforeEach(() => {
    resetUpdateStoreForTest()
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('检测到新版本并写入缓存，缓存期内不重复请求', async () => {
    const fetchMock = mockFetch('v9.9.9')
    vi.stubGlobal('fetch', fetchMock)

    const hasUpdate = await useUpdateStore.getState().checkUpdate()
    expect(hasUpdate).toBe(true)
    expect(useUpdateStore.getState().updateInfo?.latestVersion).toBe('9.9.9')
    expect(useUpdateStore.getState().updateInfo?.hasUpdate).toBe(true)
    expect(useUpdateStore.getState().error).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(localStorage.getItem(UPDATE_CACHE_KEY)).toContain('9.9.9')

    // 第二次非强制检查直接复用缓存
    const second = await useUpdateStore.getState().checkUpdate()
    expect(second).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('忽略新版本后同会话不再弹出，手动强制检查会重新显示', async () => {
    vi.stubGlobal('fetch', mockFetch('v9.9.9'))
    await useUpdateStore.getState().checkUpdate()
    useUpdateStore.getState().clearUpdateInfo()
    expect(useUpdateStore.getState().updateInfo).toBeNull()

    await useUpdateStore.getState().checkUpdate()
    expect(useUpdateStore.getState().updateInfo).toBeNull()

    await useUpdateStore.getState().checkUpdate(true)
    expect(useUpdateStore.getState().updateInfo?.latestVersion).toBe('9.9.9')
  })

  it('缓存属于旧版本应用时自动失效', () => {
    localStorage.setItem(
      UPDATE_CACHE_KEY,
      JSON.stringify({
        cachedAt: Date.now(),
        currentVersion: '0.0.1-old',
        hasUpdate: true,
        latestVersion: '9.9.9',
      })
    )
    expect(getCachedUpdateInfo()).toBeNull()
  })

  it('当前版本比线上新时不提示更新', async () => {
    vi.stubGlobal('fetch', mockFetch('v0.0.1'))
    const hasUpdate = await useUpdateStore.getState().checkUpdate()
    expect(hasUpdate).toBe(false)
    expect(useUpdateStore.getState().updateInfo?.hasUpdate).toBe(false)
    expect(useUpdateStore.getState().updateInfo?.currentVersion).toBe(APP_CONFIG.version)
  })

  it('网络请求长时间挂起时会超时结束检查并给出提示', async () => {
    vi.useFakeTimers()
    try {
      const pendingFetch = vi.fn((_url: string, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted')
            err.name = 'AbortError'
            reject(err)
          })
        })
      })
      vi.stubGlobal('fetch', pendingFetch)

      const promise = useUpdateStore.getState().checkUpdate(true)
      expect(useUpdateStore.getState().isChecking).toBe(true)

      await vi.advanceTimersByTimeAsync(UPDATE_CHECK_TIMEOUT_MS)
      const result = await promise
      expect(result).toBe(false)
      expect(useUpdateStore.getState().isChecking).toBe(false)
      expect(useUpdateStore.getState().error).toContain('超时')
    } finally {
      vi.useRealTimers()
    }
  })

  it('请求失败时记录错误且不污染 updateInfo', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) }) as Response)
    )
    const hasUpdate = await useUpdateStore.getState().checkUpdate()
    expect(hasUpdate).toBe(false)
    expect(useUpdateStore.getState().updateInfo).toBeNull()
    expect(useUpdateStore.getState().error).toContain('403')
  })
})
