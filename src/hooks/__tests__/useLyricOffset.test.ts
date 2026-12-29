import { describe, it, expect, vi, beforeEach } from 'vitest'

describe('useLyricOffset 单曲歌词偏移', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  it('每首歌独立记忆偏移，互不影响', async () => {
    const mod = await import('../useLyricOffset')
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(0)
    expect(mod.getLyricOffsetMs('/music/b.mp3')).toBe(0)

    mod.setLyricOffsetMs('/music/a.mp3', -500)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(-500)
    expect(mod.getLyricOffsetMs('/music/b.mp3')).toBe(0)

    mod.setLyricOffsetMs('/music/b.mp3', 1000)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(-500)
    expect(mod.getLyricOffsetMs('/music/b.mp3')).toBe(1000)

    mod.setLyricOffsetMs('/music/a.mp3', 0)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(0)
    expect(mod.getLyricOffsetMs('/music/b.mp3')).toBe(1000)
  })

  it('按 1 毫秒精度归一化并限制在 ±5 秒', async () => {
    const mod = await import('../useLyricOffset')
    mod.setLyricOffsetMs('/music/a.mp3', 999999)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(5000)
    mod.setLyricOffsetMs('/music/a.mp3', -999999)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(-5000)
    mod.setLyricOffsetMs('/music/a.mp3', 300)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(300)
    mod.setLyricOffsetMs('/music/a.mp3', 524)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(524)
    mod.setLyricOffsetMs('/music/a.mp3', 50)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(50)
    mod.setLyricOffsetMs('/music/a.mp3', -50)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(-50)
    mod.setLyricOffsetMs('/music/a.mp3', 1)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(1)
    mod.setLyricOffsetMs('/music/a.mp3', -1)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(-1)
    mod.setLyricOffsetMs('/music/a.mp3', 12.6)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(13)
  })

  it('格式化偏移值：正常 / 0.5s / 50ms / 1ms 均可读且裁掉多余尾零', async () => {
    const mod = await import('../useLyricOffset')
    expect(mod.formatLyricOffset(0)).toBe('正常')
    expect(mod.formatLyricOffset(500)).toBe('+0.5s')
    expect(mod.formatLyricOffset(-500)).toBe('-0.5s')
    expect(mod.formatLyricOffset(50)).toBe('+0.05s')
    expect(mod.formatLyricOffset(-50)).toBe('-0.05s')
    expect(mod.formatLyricOffset(1)).toBe('+0.001s')
    expect(mod.formatLyricOffset(-1)).toBe('-0.001s')
    expect(mod.formatLyricOffset(5000)).toBe('+5s')
    expect(mod.formatLyricOffset(550)).toBe('+0.55s')
    expect(mod.LYRIC_OFFSET_STEP_OPTIONS_MS).toEqual([500, 50, 1])
  })

  it('localStorage 缓存限制为最近 200 首，内存保留全部有效偏移', async () => {
    const mod = await import('../useLyricOffset')
    for (let i = 0; i < mod.MAX_LYRIC_OFFSET_ENTRIES + 5; i++) {
      mod.setLyricOffsetMs(`/music/song-${i}.mp3`, 500)
    }
    // 内存不再淘汰旧歌曲，避免侧车同步超过 200 条时丢失偏移
    expect(mod.getLyricOffsetMs('/music/song-0.mp3')).toBe(500)
    expect(mod.getLyricOffsetMs('/music/song-4.mp3')).toBe(500)
    expect(mod.getLyricOffsetMs('/music/song-5.mp3')).toBe(500)
    expect(mod.getLyricOffsetMs(`/music/song-${mod.MAX_LYRIC_OFFSET_ENTRIES + 4}.mp3`)).toBe(500)
    const stored = JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')
    expect(Object.keys(stored)).toHaveLength(mod.MAX_LYRIC_OFFSET_ENTRIES)
    expect(stored['/music/song-0.mp3']).toBeUndefined()
    expect(stored[`/music/song-${mod.MAX_LYRIC_OFFSET_ENTRIES + 4}.mp3`]).toBe(500)
  })

  it('按当前曲库清理不存在的歌曲偏移并持久化', async () => {
    const mod = await import('../useLyricOffset')
    mod.setLyricOffsetMs('/music/a.mp3', -500)
    mod.setLyricOffsetMs('/music/b.mp3', 1000)
    mod.setLyricOffsetMs('/music/c.mp3', 1500)

    const removed = mod.pruneLyricOffsets(new Set(['/music/b.mp3']))
    expect(removed).toBe(2)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(0)
    expect(mod.getLyricOffsetMs('/music/b.mp3')).toBe(1000)
    expect(mod.getLyricOffsetMs('/music/c.mp3')).toBe(0)
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({
      '/music/b.mp3': 1000,
    })

    // 曲库为空时跳过清理，避免启动首帧或加载失败误清全部记录
    expect(mod.pruneLyricOffsetsForLibrary([])).toBe(0)
    expect(mod.pruneLyricOffsetsForLibrary([{ path: '/music/b.mp3' }])).toBe(0)
    expect(mod.getLyricOffsetMs('/music/b.mp3')).toBe(1000)
  })

  it('歌曲路径重定位后偏移迁移到新路径并删除旧记录', async () => {
    const mod = await import('../useLyricOffset')
    mod.setLyricOffsetMs('/music/old.mp3', 1000)
    mod.setLyricOffsetMs('/music/other.mp3', -500)

    const migrated = mod.migrateLyricOffsets([
      { old_path: '/music/old.mp3', new_path: '/music/new.mp3' },
      { old_path: '/music/unchanged.mp3', new_path: '/music/should-not-exist.mp3' },
    ])
    expect(migrated).toBe(1)
    expect(mod.getLyricOffsetMs('/music/old.mp3')).toBe(0)
    expect(mod.getLyricOffsetMs('/music/new.mp3')).toBe(1000)
    expect(mod.getLyricOffsetMs('/music/other.mp3')).toBe(-500)
    expect(mod.getLyricOffsetMs('/music/should-not-exist.mp3')).toBe(0)
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({
      '/music/other.mp3': -500,
      '/music/new.mp3': 1000,
    })
  })

  it('路径迁移忽略无效映射并保留未涉及歌曲，重复迁移不重复计数', async () => {
    const mod = await import('../useLyricOffset')
    mod.setLyricOffsetMs('/music/a.mp3', 500)
    mod.setLyricOffsetMs('/music/b.mp3', -1000)

    expect(mod.migrateLyricOffsets([])).toBe(0)
    expect(
      mod.migrateLyricOffsets([
        { old_path: '', new_path: '/music/x.mp3' },
        { old_path: '/music/a.mp3', new_path: '' },
        { old_path: '/music/a.mp3', new_path: '/music/a.mp3' },
        { old_path: '/music/missing.mp3', new_path: '/music/y.mp3' },
      ])
    ).toBe(0)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(500)

    expect(
      mod.migrateLyricOffsets([{ old_path: '/music/a.mp3', new_path: '/music/new-a.mp3' }])
    ).toBe(1)
    expect(mod.getLyricOffsetMs('/music/new-a.mp3')).toBe(500)
    expect(mod.getLyricOffsetMs('/music/b.mp3')).toBe(-1000)
    expect(
      mod.migrateLyricOffsets([{ old_path: '/music/a.mp3', new_path: '/music/new-a.mp3' }])
    ).toBe(0)
  })
})

describe('旧格式不再迁移', () => {
  it('旧版全局偏移存储不再影响当前单曲偏移', async () => {
    localStorage.setItem('jlocal:lyrics-offset-ms', '-500')
    const mod = await import('../useLyricOffset')
    expect(mod.getLyricOffsetMs('/music/current.mp3')).toBe(0)
    expect(mod.getLyricOffsetMs('/music/other.mp3')).toBe(0)
  })
})
