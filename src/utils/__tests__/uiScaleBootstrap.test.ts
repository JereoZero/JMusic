import { describe, it, expect, vi, beforeEach } from 'vitest'

const setZoomMock = vi.fn()
const getCurrentWebviewMock = vi.fn(() => ({ setZoom: setZoomMock }))

vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => getCurrentWebviewMock(),
}))

import {
  UI_SCALE_STORAGE_KEY,
  resolvePersistedUiScale,
  readStoredUiScale,
  applyUiScale,
  applyInitialUiScale,
  __resetUiScaleBootstrapForTests,
} from '../uiScaleBootstrap'

function persistScale(scale: string, version = 3): void {
  localStorage.setItem(UI_SCALE_STORAGE_KEY, JSON.stringify({ state: { scale }, version }))
}

beforeEach(() => {
  localStorage.clear()
  setZoomMock.mockReset()
  setZoomMock.mockResolvedValue(undefined)
  getCurrentWebviewMock.mockClear()
  __resetUiScaleBootstrapForTests()
})

describe('uiScaleBootstrap', () => {
  it('持久化裁决与 uiStore 同源：旧版 5 档迁移到新版 9 档，非法 / 缺失回退标准', () => {
    expect(resolvePersistedUiScale({ scale: 'xsmall' }, 1).scale).toBe('xxsmall')
    expect(resolvePersistedUiScale({ scale: 'xlarge' }, 1).scale).toBe('xxlarge')
    expect(resolvePersistedUiScale({ scale: 'large' }, 3).scale).toBe('large')
    expect(resolvePersistedUiScale({ scale: 'bogus' }, 3).scale).toBe('medium')
    expect(resolvePersistedUiScale({}, 3).scale).toBe('medium')
  })

  it('读取 localStorage：兼容坏 JSON 与无 version 的旧格式', () => {
    expect(readStoredUiScale()).toBe('medium')
    localStorage.setItem(UI_SCALE_STORAGE_KEY, '{bad')
    expect(readStoredUiScale()).toBe('medium')
    localStorage.setItem(UI_SCALE_STORAGE_KEY, 'null')
    expect(readStoredUiScale()).toBe('medium')
    localStorage.setItem(UI_SCALE_STORAGE_KEY, JSON.stringify({ state: { scale: 'xlarge' } }))
    expect(readStoredUiScale()).toBe('xxlarge')
    persistScale('semilarge')
    expect(readStoredUiScale()).toBe('semilarge')
  })

  it('首帧引导在挂载前等待非默认档位的 setZoom 落定', async () => {
    persistScale('large')
    let resolveZoom!: () => void
    setZoomMock.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveZoom = resolve
      })
    )
    let settled = false
    const task = applyInitialUiScale().then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(getCurrentWebviewMock).toHaveBeenCalledTimes(1)
    expect(setZoomMock).toHaveBeenCalledWith(1.15)
    expect(settled).toBe(false)
    resolveZoom()
    await task
    expect(settled).toBe(true)
    // 生命周期 effect 首次挂载不重复下发同一档位
    await applyUiScale('large')
    expect(setZoomMock).toHaveBeenCalledTimes(1)
  })

  it('首帧缩放在途时，生命周期同档位调用复用同一 Promise，不重复 setZoom（S5-21）', async () => {
    persistScale('large')
    let resolveZoom!: () => void
    setZoomMock.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveZoom = resolve
      })
    )
    const initial = applyInitialUiScale()
    const lifecycle = applyUiScale('large')

    expect(getCurrentWebviewMock).toHaveBeenCalledTimes(1)
    expect(setZoomMock).toHaveBeenCalledTimes(1)
    resolveZoom()
    await initial
    await expect(lifecycle).resolves.toBe(true)
    expect(setZoomMock).toHaveBeenCalledTimes(1)
  })

  it('标准档不需要等待 IPC；切换档位会再次下发 setZoom', async () => {
    await applyInitialUiScale()
    expect(setZoomMock).not.toHaveBeenCalled()
    await applyUiScale('xlarge')
    expect(setZoomMock).toHaveBeenCalledWith(1.225)
    await applyUiScale('xlarge')
    expect(setZoomMock).toHaveBeenCalledTimes(1)
  })

  it('setZoom 失败不阻塞启动，且下次调用会重试', async () => {
    persistScale('small')
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    setZoomMock.mockRejectedValueOnce(new Error('ipc failed'))
    await expect(applyInitialUiScale()).resolves.toBeUndefined()
    expect(errorSpy).toHaveBeenCalled()
    setZoomMock.mockResolvedValueOnce(undefined)
    expect(await applyUiScale('small')).toBe(true)
    expect(setZoomMock).toHaveBeenCalledTimes(2)
    errorSpy.mockRestore()
  })
})
