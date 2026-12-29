import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../types', () => ({ invokeApi: vi.fn(), invokeWriteApi: vi.fn() }))

import { invokeApi, invokeWriteApi } from '../types'
import {
  getArtistAvatar,
  getSongCoversBatch,
  getSongCoversBatchAtSize,
  getSongCoverRail,
  getSongCoverXLarge,
  scanFolder,
} from '../song'
import type { ScanSummary } from '../../../types/generated/ScanSummary'

const invokeApiMock = vi.mocked(invokeApi)
const invokeWriteApiMock = vi.mocked(invokeWriteApi)

describe('song API', () => {
  beforeEach(() => {
    invokeApiMock.mockReset()
    invokeWriteApiMock.mockReset()
  })

  it('getSongCoverRail 走 256px 二级菜单命令', async () => {
    invokeApiMock.mockResolvedValueOnce('cover-rail' as never)

    await expect(getSongCoverRail('/music/a.flac')).resolves.toBe('cover-rail')
    expect(invokeApiMock).toHaveBeenCalledWith('get_song_cover_rail', { path: '/music/a.flac' })
  })

  it('getSongCoverXLarge 走 512px 高清命令', async () => {
    invokeApiMock.mockResolvedValueOnce('cover-xlarge' as never)

    await expect(getSongCoverXLarge('/music/a.flac')).resolves.toBe('cover-xlarge')
    expect(invokeApiMock).toHaveBeenCalledWith('get_song_cover_xlarge', { path: '/music/a.flac' })
  })

  it('getArtistAvatar 走歌手头像命令并返回 null 占位', async () => {
    invokeApiMock.mockResolvedValueOnce('avatar-b64' as never)
    await expect(getArtistAvatar('周杰伦')).resolves.toBe('avatar-b64')
    expect(invokeApiMock).toHaveBeenCalledWith('get_artist_avatar', { artist: '周杰伦' })

    invokeApiMock.mockResolvedValueOnce(null as never)
    await expect(getArtistAvatar('未知歌手')).resolves.toBeNull()
  })

  it('scanFolder 返回扫描统计并使用长超时', async () => {
    const summary: ScanSummary = {
      normal: 3,
      encrypted: 1,
      skipped: 5,
      metadata_errors: 0,
      saved: 4,
      save_failed: 0,
      covers: 3,
      lyrics: 2,
      artist_avatars_changed: false,
      changed_cover_paths: ['/music/changed.flac'],
    }
    invokeWriteApiMock.mockResolvedValueOnce(summary as never)

    await expect(scanFolder('/music')).resolves.toEqual(summary)
    expect(invokeWriteApiMock).toHaveBeenCalledWith('scan_folder', { path: '/music' }, 1_800_000)
  })

  it('getSongCoversBatch 过滤后端返回的 null 占位', async () => {
    invokeApiMock.mockResolvedValueOnce({ '/a.mp3': 'cover-a', '/b.mp3': null } as never)

    await expect(getSongCoversBatch(['/a.mp3', '/b.mp3'])).resolves.toEqual({
      '/a.mp3': 'cover-a',
    })
  })

  it('getSongCoversBatchAtSize 按尺寸映射像素值并过滤 null 占位', async () => {
    invokeApiMock.mockResolvedValueOnce({ '/a.mp3': 'cover-a', '/b.mp3': null } as never)

    await expect(getSongCoversBatchAtSize(['/a.mp3', '/b.mp3'], 'xlarge')).resolves.toEqual({
      '/a.mp3': 'cover-a',
    })
    expect(invokeApiMock).toHaveBeenCalledWith('get_song_covers_batch_at_size', {
      paths: ['/a.mp3', '/b.mp3'],
      size: 512,
    })
  })

  it('getSongCoversBatchAtSize 默认不触发 fallback，后台预热透传 includeFallback 与 background 优先级标记', async () => {
    invokeApiMock.mockResolvedValueOnce({ '/a.mp3': 'cover-a' } as never)

    await expect(
      getSongCoversBatchAtSize(['/a.mp3'], 'xlarge', { includeFallback: true, background: true })
    ).resolves.toEqual({ '/a.mp3': 'cover-a' })
    expect(invokeApiMock).toHaveBeenCalledWith('get_song_covers_batch_at_size', {
      paths: ['/a.mp3'],
      size: 512,
      includeFallback: true,
      background: true,
    })

    invokeApiMock.mockResolvedValueOnce({ '/b.mp3': 'cover-b' } as never)
    await expect(
      getSongCoversBatchAtSize(['/b.mp3'], 'large', { background: true })
    ).resolves.toEqual({ '/b.mp3': 'cover-b' })
    expect(invokeApiMock).toHaveBeenLastCalledWith('get_song_covers_batch_at_size', {
      paths: ['/b.mp3'],
      size: 200,
      background: true,
    })
  })

  it('getSongCoversBatch 空输入不发 IPC', async () => {
    await expect(getSongCoversBatch([])).resolves.toEqual({})
    expect(invokeApiMock).not.toHaveBeenCalled()
  })
})
