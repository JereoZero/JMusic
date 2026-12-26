import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const setLyricOffsetMock = vi.fn()
const syncLyricOffsetsMock = vi.fn()

vi.mock('../../api', () => ({
  default: {
    setLyricOffset: (...args: unknown[]) => setLyricOffsetMock(...args),
    syncLyricOffsets: (...args: unknown[]) => syncLyricOffsetsMock(...args),
  },
}))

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

  it('界面调整会写入资料目录侧车；首次同步迁移旧缓存，之后侧车为唯一真源', async () => {
    const mod = await import('../useLyricOffset')
    const songA = '/music/a.mp3'
    const songB = '/music/b.mp3'

    mod.setLyricOffsetMs(songA, 500)
    expect(setLyricOffsetMock).toHaveBeenCalledWith(songA, 500)

    // 首次同步：allowImport=true，后端迁移本地偏移并返回侧车权威值
    syncLyricOffsetsMock.mockResolvedValueOnce({ [songA]: 500, [songB]: -1000 })
    await mod.syncLyricOffsetsWithLibrary([{ path: songA }, { path: songB }])
    expect(syncLyricOffsetsMock).toHaveBeenLastCalledWith({ [songA]: 500 }, true)
    expect(mod.getLyricOffsetMs(songA)).toBe(500)
    expect(mod.getLyricOffsetMs(songB)).toBe(-1000)
    expect(localStorage.getItem('jlocal:lyrics-offset-library-sync-v1')).toBe('1')

    // 外部工具删除侧车后：后续同步 allowImport=false，不应把旧本地缓存写回/复活
    syncLyricOffsetsMock.mockResolvedValueOnce({})
    await mod.syncLyricOffsetsWithLibrary([{ path: songA }, { path: songB }])
    expect(syncLyricOffsetsMock).toHaveBeenLastCalledWith({ [songA]: 500, [songB]: -1000 }, false)
    expect(mod.getLyricOffsetMs(songA)).toBe(0)
    expect(mod.getLyricOffsetMs(songB)).toBe(0)
  })
})
