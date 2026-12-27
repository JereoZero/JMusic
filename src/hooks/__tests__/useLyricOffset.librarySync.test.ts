import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const setLyricOffsetMock = vi.fn()
const syncLyricOffsetsMock = vi.fn()

vi.mock('../../api', () => ({
  default: {
    setLyricOffset: (...args: unknown[]) => setLyricOffsetMock(...args),
    syncLyricOffsets: (...args: unknown[]) => syncLyricOffsetsMock(...args),
  },
}))

async function settle() {
  await Promise.resolve()
  await Promise.resolve()
}

async function loadModuleWithStoredOffsets(offsets?: Record<string, number>) {
  if (offsets) {
    localStorage.setItem('jlocal:lyrics-offset-by-song', JSON.stringify(offsets))
  }
  vi.resetModules()
  return import('../useLyricOffset')
}

describe('useLyricOffset 资料目录侧车同步', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
    setLyricOffsetMock.mockReset()
    syncLyricOffsetsMock.mockReset()
    setLyricOffsetMock.mockResolvedValue(undefined)
    syncLyricOffsetsMock.mockResolvedValue({})
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: {},
      configurable: true,
      writable: true,
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__')
  })

  it('首次同步把旧缓存逐曲写入侧车，之后侧车为唯一真源', async () => {
    const songA = '/music/a.mp3'
    const songB = '/music/b.mp3'
    const mod = await loadModuleWithStoredOffsets({ [songA]: 500 })

    await mod.syncLyricOffsetsWithLibrary([{ path: songA }, { path: songB }])
    expect(syncLyricOffsetsMock).toHaveBeenLastCalledWith({}, false)
    expect(setLyricOffsetMock).toHaveBeenCalledTimes(1)
    expect(setLyricOffsetMock).toHaveBeenCalledWith(songA, 500)
    expect(mod.getLyricOffsetMs(songA)).toBe(500)
    expect(mod.getLyricOffsetMs(songB)).toBe(0)
    expect(localStorage.getItem('jlocal:lyrics-offset-library-sync-v1')).toBe('1')

    // 外部工具删除侧车后：后续同步 allowImport=false，不应把旧本地缓存写回/复活
    syncLyricOffsetsMock.mockResolvedValueOnce({})
    await mod.syncLyricOffsetsWithLibrary([{ path: songA }, { path: songB }])
    expect(syncLyricOffsetsMock).toHaveBeenLastCalledWith({}, false)
    expect(setLyricOffsetMock).toHaveBeenCalledTimes(1)
    expect(mod.getLyricOffsetMs(songA)).toBe(0)
    expect(mod.getLyricOffsetMs(songB)).toBe(0)
  })

  it('首次迁移写入失败时保留本地偏移，下次同步重试成功后完成迁移', async () => {
    const songA = '/music/a.mp3'
    const mod = await loadModuleWithStoredOffsets({ [songA]: 1000 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    setLyricOffsetMock.mockRejectedValueOnce(new Error('read-only'))

    await mod.syncLyricOffsetsWithLibrary([{ path: songA }])
    expect(setLyricOffsetMock).toHaveBeenCalledWith(songA, 1000)
    expect(mod.getLyricOffsetMs(songA)).toBe(1000)
    expect(localStorage.getItem('jlocal:lyrics-offset-library-sync-v1')).toBeNull()

    syncLyricOffsetsMock.mockResolvedValueOnce({})
    await mod.syncLyricOffsetsWithLibrary([{ path: songA }])
    expect(setLyricOffsetMock).toHaveBeenCalledTimes(2)
    expect(setLyricOffsetMock).toHaveBeenLastCalledWith(songA, 1000)
    expect(mod.getLyricOffsetMs(songA)).toBe(1000)
    expect(localStorage.getItem('jlocal:lyrics-offset-library-sync-v1')).toBe('1')
    warn.mockRestore()
  })

  it('同步读取失败时不清理本地偏移，也不提前写迁移完成标记', async () => {
    const songA = '/music/a.mp3'
    const mod = await loadModuleWithStoredOffsets({ [songA]: 500 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    syncLyricOffsetsMock.mockRejectedValueOnce(new Error('disk error'))

    await mod.syncLyricOffsetsWithLibrary([{ path: songA }])
    expect(mod.getLyricOffsetMs(songA)).toBe(500)
    expect(localStorage.getItem('jlocal:lyrics-offset-library-sync-v1')).toBeNull()
    expect(setLyricOffsetMock).not.toHaveBeenCalled()

    syncLyricOffsetsMock.mockResolvedValueOnce({})
    await mod.syncLyricOffsetsWithLibrary([{ path: songA }])
    expect(setLyricOffsetMock).toHaveBeenCalledWith(songA, 500)
    expect(localStorage.getItem('jlocal:lyrics-offset-library-sync-v1')).toBe('1')
    warn.mockRestore()
  })

  it('侧车超过 200 条偏移时同步后内存全部保留，不被本地缓存上限截断', async () => {
    const songs = Array.from({ length: 250 }, (_, i) => ({ path: `/music/song-${i}.mp3` }))
    const libraryOffsets = Object.fromEntries(songs.map((song) => [song.path, 500]))
    syncLyricOffsetsMock.mockResolvedValueOnce(libraryOffsets)
    const mod = await loadModuleWithStoredOffsets()

    await mod.syncLyricOffsetsWithLibrary(songs)

    expect(mod.getLyricOffsetMs('/music/song-0.mp3')).toBe(500)
    expect(mod.getLyricOffsetMs('/music/song-124.mp3')).toBe(500)
    expect(mod.getLyricOffsetMs('/music/song-249.mp3')).toBe(500)
    const stored = JSON.parse(localStorage.getItem('jlocal:lyrics-offset-by-song') || '{}')
    expect(Object.keys(stored)).toHaveLength(mod.MAX_LYRIC_OFFSET_ENTRIES)
  })

  it('同步请求期间用户修改偏移时，不被旧侧车响应回退，并保持侧车为新值', async () => {
    const songA = '/music/a.mp3'
    const mod = await loadModuleWithStoredOffsets({ [songA]: 500 })

    await mod.syncLyricOffsetsWithLibrary([{ path: songA }])
    setLyricOffsetMock.mockClear()

    let resolveRead: ((map: Record<string, number>) => void) | undefined
    syncLyricOffsetsMock.mockImplementationOnce(
      () =>
        new Promise<Record<string, number>>((resolve) => {
          resolveRead = resolve
        })
    )
    const pending = mod.syncLyricOffsetsWithLibrary([{ path: songA }])
    await settle()
    mod.setLyricOffsetMs(songA, 1000)
    await settle()
    resolveRead?.({ [songA]: 500 })
    await pending

    expect(mod.getLyricOffsetMs(songA)).toBe(1000)
    expect(setLyricOffsetMock).toHaveBeenLastCalledWith(songA, 1000)
  })

  it('首同步迁移期间用户修改偏移时，保留并迁移用户的新值而不是旧本地缓存', async () => {
    const songA = '/music/a.mp3'
    const mod = await loadModuleWithStoredOffsets({ [songA]: 500 })

    let resolveRead: ((map: Record<string, number>) => void) | undefined
    syncLyricOffsetsMock.mockImplementationOnce(
      () =>
        new Promise<Record<string, number>>((resolve) => {
          resolveRead = resolve
        })
    )
    const pending = mod.syncLyricOffsetsWithLibrary([{ path: songA }])
    await settle()
    mod.setLyricOffsetMs(songA, 1000)
    await settle()
    resolveRead?.({})
    await pending

    expect(mod.getLyricOffsetMs(songA)).toBe(1000)
    expect(
      setLyricOffsetMock.mock.calls.filter(([path, ms]: unknown[]) => path === songA && ms === 500)
    ).toHaveLength(0)
    expect(setLyricOffsetMock).toHaveBeenCalledWith(songA, 1000)
    expect(localStorage.getItem('jlocal:lyrics-offset-library-sync-v1')).toBe('1')
  })

  it('迁移完成后侧车写入失败时保留用户新值，并在下次同步用新值重试写侧车', async () => {
    const songA = '/music/a.mp3'
    const mod = await loadModuleWithStoredOffsets({ [songA]: 500 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await mod.syncLyricOffsetsWithLibrary([{ path: songA }])
    setLyricOffsetMock.mockClear()
    setLyricOffsetMock.mockRejectedValueOnce(new Error('disk full'))
    mod.setLyricOffsetMs(songA, 1000)
    await settle()
    expect(mod.getLyricOffsetMs(songA)).toBe(1000)

    // 侧车仍是旧的 500，但失败记录保护了用户新值，并触发重试写入 1000
    setLyricOffsetMock.mockResolvedValue(undefined)
    syncLyricOffsetsMock.mockResolvedValueOnce({ [songA]: 500 })
    await mod.syncLyricOffsetsWithLibrary([{ path: songA }])
    expect(mod.getLyricOffsetMs(songA)).toBe(1000)
    expect(setLyricOffsetMock).toHaveBeenLastCalledWith(songA, 1000)
    warn.mockRestore()
  })
})
