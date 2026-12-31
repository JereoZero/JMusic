import { vi } from 'vitest'

/**
 * 共享封面 API 默认 mock（只用于非封面失败路径测试）。
 *
 * 默认返回「无封面」空结果，避免测试渲染列表/网格时走到真实 Tauri IPC
 * 产生 `Failed to prefetch song covers` 噪音。封面缓存、失败回退和错误日志
 * 断言必须继续使用测试文件自己的显式 mock，不得用这里的默认 mock 吞错。
 */
type CoverApiMock = ReturnType<typeof vi.fn<(...args: unknown[]) => unknown>>

export interface MockCoverApi {
  getSongCover: CoverApiMock
  getSongCoverLarge: CoverApiMock
  getSongCoverRail: CoverApiMock
  getSongCoverXLarge: CoverApiMock
  getSongCoverAtSize: CoverApiMock
  getSongCoversBatchAtSize: CoverApiMock
  getSongCoversBatch: CoverApiMock
  getArtistAvatar: CoverApiMock
  getArtistCovers: CoverApiMock
  setArtistCover: CoverApiMock
}

export function createMockCoverApi(overrides: Partial<MockCoverApi> = {}): MockCoverApi {
  return {
    getSongCover: vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue(null),
    getSongCoverLarge: vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue(null),
    getSongCoverRail: vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue(null),
    getSongCoverXLarge: vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue(null),
    getSongCoverAtSize: vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue(null),
    getSongCoversBatchAtSize: vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue({}),
    getSongCoversBatch: vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue({}),
    getArtistAvatar: vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue(null),
    getArtistCovers: vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue({}),
    setArtistCover: vi.fn<(...args: unknown[]) => unknown>().mockResolvedValue(undefined),
    ...overrides,
  }
}

/** 在保留真实 API 其余方法的前提下，只替换封面相关方法。 */
export function withMockCoverApi<T extends { default: object }>(
  apiModule: T
): Omit<T, 'default'> & { default: T['default'] & MockCoverApi } {
  return {
    ...apiModule,
    default: { ...apiModule.default, ...createMockCoverApi() },
  }
}

/**
 * 清理封面相关测试状态：coverStore（含 songCoverCache LRU/预取队列/代际）
 * 与 artistAvatarCache。动态 import 避免在 `vi.mock('../../api')` 工厂里
 * 引入被 mock 模块的循环依赖。
 */
export async function resetCoverTestState(): Promise<void> {
  const [{ clearCoverStoreCache }, { clearArtistAvatarCache }] = await Promise.all([
    import('../stores/coverStore'),
    import('../utils/artistAvatarCache'),
  ])
  clearCoverStoreCache()
  clearArtistAvatarCache()
}
