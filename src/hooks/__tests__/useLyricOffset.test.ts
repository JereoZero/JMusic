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
