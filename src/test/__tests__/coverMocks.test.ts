import { describe, expect, it, vi } from 'vitest'
import { createMockCoverApi, resetCoverTestState } from '../coverMocks'
import { useCoverStore } from '../../stores/coverStore'

describe('coverMocks 共享封面 API mock', () => {
  it('提供接口契约要求的全部方法及默认空结果', async () => {
    const api = createMockCoverApi()
    expect(Object.keys(api).sort()).toEqual(
      [
        'getArtistAvatar',
        'getArtistCovers',
        'getSongCover',
        'getSongCoverAtSize',
        'getSongCoverLarge',
        'getSongCoverRail',
        'getSongCoverXLarge',
        'getSongCoversBatch',
        'getSongCoversBatchAtSize',
        'setArtistCover',
      ].sort()
    )
    await expect(api.getSongCover('/a.mp3')).resolves.toBeNull()
    await expect(api.getSongCoverAtSize('/a.mp3', 'small')).resolves.toBeNull()
    await expect(api.getSongCoversBatch(['/a.mp3'])).resolves.toEqual({})
    await expect(api.getSongCoversBatchAtSize(['/a.mp3'], 'small')).resolves.toEqual({})
    await expect(api.getArtistAvatar('歌手')).resolves.toBeNull()
    await expect(api.getArtistCovers()).resolves.toEqual({})
    await expect(api.setArtistCover('歌手', null)).resolves.toBeUndefined()
  })

  it('overrides 浅合并且优先于默认实现，不吞掉失败', async () => {
    const error = new Error('cover backend down')
    const rejected = vi.fn<(...args: unknown[]) => Promise<unknown>>().mockRejectedValue(error)
    const api = createMockCoverApi({ getSongCover: rejected })
    await expect(api.getSongCover('/a.mp3')).rejects.toBe(error)
    expect(rejected).toHaveBeenCalledWith('/a.mp3')
  })

  it('resetCoverTestState 通过生产清理入口归零 coverStore', async () => {
    useCoverStore.setState({ path: '/old.mp3', cover: 'old-cover' })
    await resetCoverTestState()
    expect(useCoverStore.getState().path).toBeNull()
    expect(useCoverStore.getState().cover).toBeNull()
  })
})
