import { describe, it, expect, vi, beforeEach } from 'vitest'
import api from '../../api'
import {
  describeLyricSource,
  getCachedLyricSource,
  loadLyricSource,
  prefetchLyrics,
  subscribeLyricsRefresh,
  getLyricsRefreshRevision,
  refreshLyricsCache,
  resetLyricsCacheForTests,
} from '../lyricsCache'
import type { LyricSource } from '../../api/modules/types'

vi.mock('../../api', () => ({
  default: { getLyrics: vi.fn() },
}))

const getLyrics = vi.mocked(api.getLyrics)

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function source(content: string): LyricSource {
  return { type: 'embedded', content }
}

describe('lyricsCache', () => {
  beforeEach(() => {
    resetLyricsCacheForTests()
    vi.clearAllMocks()
  })

  it('命中缓存后不再重复请求 IPC', async () => {
    getLyrics.mockResolvedValue(source('[00:01]第一句'))

    await loadLyricSource('p1')
    expect(getLyrics).toHaveBeenCalledTimes(1)
    expect(getCachedLyricSource('p1')?.content).toBe('[00:01]第一句')

    const second = await loadLyricSource('p1')
    expect(getLyrics).toHaveBeenCalledTimes(1)
    expect(second?.content).toBe('[00:01]第一句')
  })

  it('未命中时 getCachedLyricSource 返回 undefined', () => {
    expect(getCachedLyricSource('missing')).toBeUndefined()
  })

  it('空内容与 null 归一为 null 且不写入负缓存', async () => {
    getLyrics.mockResolvedValueOnce(source('')).mockResolvedValueOnce(null)

    const empty = await loadLyricSource('empty')
    const none = await loadLyricSource('none')

    expect(empty).toBeNull()
    expect(none).toBeNull()
    expect(getCachedLyricSource('empty')).toBeUndefined()
    expect(getCachedLyricSource('none')).toBeUndefined()
  })

  it('无歌词后外部新增歌词，无需刷新即可重新读到', async () => {
    getLyrics.mockResolvedValueOnce(null).mockResolvedValueOnce(source('[00:01]后来新增的歌词'))

    expect(await loadLyricSource('late')).toBeNull()
    expect(getCachedLyricSource('late')).toBeUndefined()

    const fresh = await loadLyricSource('late')
    expect(getLyrics).toHaveBeenCalledTimes(2)
    expect(fresh?.content).toBe('[00:01]后来新增的歌词')
    expect(getCachedLyricSource('late')?.content).toBe('[00:01]后来新增的歌词')
  })

  it('歌词来源标签区分 JlocalData 权威源、同目录外挂与内嵌歌词', () => {
    expect(
      describeLyricSource({
        type: 'external',
        origin: 'library',
        source_path: '/music/JlocalData/lyrics/a.lrc',
      })
    ).toBe('资料目录歌词（JlocalData，/music/JlocalData/lyrics/a.lrc）')
    expect(
      describeLyricSource({
        type: 'external',
        origin: 'sidecar',
        source_path: '/music/a.lrc',
      })
    ).toBe('同目录外挂歌词（/music/a.lrc）')
    expect(describeLyricSource({ type: 'embedded', origin: 'embedded' })).toBe('内嵌歌词')
    expect(describeLyricSource({ type: 'external', origin: null })).toBe('外挂歌词')
  })

  it('仅有 notice 的超限提示对象不会被归一为 null', async () => {
    const noticeSource: LyricSource = {
      type: 'none',
      content: '',
      notice: '同目录外挂歌词超过 1 MB 上限（1048577 字节），已跳过',
    }
    getLyrics.mockResolvedValueOnce(noticeSource)

    const loaded = await loadLyricSource('oversized')

    expect(loaded).toEqual(noticeSource)
    expect(getCachedLyricSource('oversized')).toEqual(noticeSource)
  })

  it('同一路径并发请求只发起一次 IPC（inflight 去重）', async () => {
    const hold = deferred<LyricSource | null>()
    getLyrics.mockReturnValue(hold.promise)

    const first = loadLyricSource('dup')
    const second = loadLyricSource('dup')
    expect(getLyrics).toHaveBeenCalledTimes(1)

    hold.resolve(source('[00:02]并发'))
    const [a, b] = await Promise.all([first, second])
    expect(a?.content).toBe('[00:02]并发')
    expect(b?.content).toBe('[00:02]并发')
  })

  it('LRU 上限 100：超出时淘汰最旧条目', async () => {
    const paths = Array.from({ length: 101 }, (_, i) => `p${i}`)
    getLyrics.mockImplementation((path: string) => Promise.resolve(source(`content-${path}`)))
    await Promise.all(paths.map((p) => loadLyricSource(p)))

    expect(getCachedLyricSource('p0')).toBeUndefined()
    expect(getCachedLyricSource('p100')?.content).toBe('content-p100')
    expect(getCachedLyricSource('p50')?.content).toBe('content-p50')
  })

  it('refresh 清空缓存、revision 递增并通知监听器', async () => {
    getLyrics.mockResolvedValue(source('刷新前'))
    await loadLyricSource('r1')
    const before = getLyricsRefreshRevision()
    const listener = vi.fn()
    const unsubscribe = subscribeLyricsRefresh(listener)

    refreshLyricsCache()

    expect(getCachedLyricSource('r1')).toBeUndefined()
    expect(getLyricsRefreshRevision()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('刷新后旧在途成功不写回缓存，也不误删新请求的 inflight', async () => {
    // 旧代际请求（刷新前发起）
    const old = deferred<LyricSource | null>()
    getLyrics.mockReturnValue(old.promise)
    const pOld = loadLyricSource('x')

    // 整体刷新：清缓存、递增代际
    refreshLyricsCache()

    // 刷新后新建同路径请求
    const fresh = deferred<LyricSource | null>()
    getLyrics.mockReturnValue(fresh.promise)
    const pNew = loadLyricSource('x')
    // 新代际内的并发调用应复用新请求，不应再发起 IPC
    const pThird = loadLyricSource('x')

    // 旧代际请求落定：旧歌词不得写回缓存
    old.resolve(source('旧歌词'))
    await pOld
    expect(getCachedLyricSource('x')).toBeUndefined()
    expect(getLyrics).toHaveBeenCalledTimes(2)

    // 新代际请求正常落定并写入新歌词
    fresh.resolve(source('新歌词'))
    const [a, b] = await Promise.all([pNew, pThird])
    expect(a?.content).toBe('新歌词')
    expect(b?.content).toBe('新歌词')
    expect(getCachedLyricSource('x')?.content).toBe('新歌词')
  })

  it('刷新后新发起的请求能正常加载并缓存', async () => {
    refreshLyricsCache()
    getLyrics.mockResolvedValue(source('刷新后'))
    await loadLyricSource('after')
    expect(getCachedLyricSource('after')?.content).toBe('刷新后')
  })

  it('prefetch：忽略空路径，成功写入缓存，失败不抛出', async () => {
    prefetchLyrics(undefined)
    expect(getLyrics).not.toHaveBeenCalled()

    getLyrics.mockResolvedValue(source('预热'))
    prefetchLyrics('warm')
    await Promise.resolve()
    await expect(loadLyricSource('warm')).resolves.not.toBeNull()

    resetLyricsCacheForTests()
    getLyrics.mockRejectedValue(new Error('读取失败'))
    expect(() => prefetchLyrics('warm-fail')).not.toThrow()
    await Promise.resolve()
    expect(getCachedLyricSource('warm-fail')).toBeUndefined()
  })

  it('resetLyricsCacheForTests 清空缓存与 revision，后续请求正常', async () => {
    getLyrics.mockResolvedValue(source('残留'))
    await loadLyricSource('stale')
    refreshLyricsCache()
    expect(getLyricsRefreshRevision()).toBeGreaterThan(0)

    resetLyricsCacheForTests()
    expect(getCachedLyricSource('stale')).toBeUndefined()
    expect(getLyricsRefreshRevision()).toBe(0)

    getLyrics.mockResolvedValue(source('重置后'))
    await loadLyricSource('reset-ok')
    expect(getCachedLyricSource('reset-ok')?.content).toBe('重置后')
  })

  it('取消订阅后不再收到刷新通知', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeLyricsRefresh(listener)
    unsubscribe()
    refreshLyricsCache()
    expect(listener).not.toHaveBeenCalled()
  })
})
