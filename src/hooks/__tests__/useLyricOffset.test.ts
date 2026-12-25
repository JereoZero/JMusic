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

  it('按 0.5 秒步进并限制在 ±5 秒', async () => {
    const mod = await import('../useLyricOffset')
    mod.setLyricOffsetMs('/music/a.mp3', 999999)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(5000)
    mod.setLyricOffsetMs('/music/a.mp3', -999999)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(-5000)
    mod.setLyricOffsetMs('/music/a.mp3', 300)
    expect(mod.getLyricOffsetMs('/music/a.mp3')).toBe(500)
  })

  it('偏移表限制为最近 200 首，超出后淘汰最久未写入的记录', async () => {
    const mod = await import('../useLyricOffset')
    for (let i = 0; i < mod.MAX_LYRIC_OFFSET_ENTRIES + 5; i++) {
      mod.setLyricOffsetMs(`/music/song-${i}.mp3`, 500)
    }
    expect(mod.getLyricOffsetMs('/music/song-0.mp3')).toBe(0)
    expect(mod.getLyricOffsetMs('/music/song-4.mp3')).toBe(0)
    expect(mod.getLyricOffsetMs('/music/song-5.mp3')).toBe(500)
    expect(mod.getLyricOffsetMs(`/music/song-${mod.MAX_LYRIC_OFFSET_ENTRIES + 4}.mp3`)).toBe(500)
    const stored = JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')
    expect(Object.keys(stored)).toHaveLength(mod.MAX_LYRIC_OFFSET_ENTRIES)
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

  it('旧版全局偏移只迁移给首次访问的歌曲，后续其他歌曲保持 0', async () => {
    localStorage.setItem('jlocal:lyrics-offset-ms', '-500')
    const mod = await import('../useLyricOffset')
    expect(mod.getLyricOffsetMs('/music/current.mp3')).toBe(-500)
    expect(mod.getLyricOffsetMs('/music/other.mp3')).toBe(0)
    expect(localStorage.getItem('jlocal:lyrics-offset-ms')).toBeNull()
    expect(JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')).toEqual({
      '/music/current.mp3': -500,
    })
  })
})
