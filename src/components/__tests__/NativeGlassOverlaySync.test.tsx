import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { invokeRaw } from '../../api/core'
import NativeGlassOverlaySync from '../NativeGlassOverlaySync'

vi.mock('../../utils/platform', () => ({ isMacOS: true }))
vi.mock('../../api/core', () => ({ invokeRaw: vi.fn().mockResolvedValue(true) }))

const invokeRawMock = vi.mocked(invokeRaw)

describe('NativeGlassOverlaySync 原生玻璃覆盖层同步', () => {
  let rafCallbacks: FrameRequestCallback[]

  beforeEach(() => {
    rafCallbacks = []
    invokeRawMock.mockReset()
    invokeRawMock.mockResolvedValue(true)
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        rafCallbacks.push(callback)
        return rafCallbacks.length
      })
    )
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    document.body.innerHTML = ''
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function flushFrame() {
    const callbacks = rafCallbacks
    rafCallbacks = []
    act(() => {
      callbacks.forEach((callback) => callback(0))
    })
  }

  it('关闭态只请求隐藏，不启动采样循环', () => {
    const { unmount } = render(<NativeGlassOverlaySync enabled={false} />)
    expect(invokeRawMock).toHaveBeenCalledWith('native_glass_hide')
    expect(rafCallbacks).toHaveLength(0)
    unmount()
  })

  it('开启时采样固定控件并仅在几何变化时发送快照，关闭或卸载后隐藏', async () => {
    const play = document.createElement('button')
    play.className = 'pb-btn pb-btn-play'
    play.style.borderTopLeftRadius = '22px'
    vi.spyOn(play, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 500,
      top: 640,
      width: 44,
      height: 44,
      right: 544,
      bottom: 684,
      toJSON: () => ({}),
    } as DOMRect)
    document.body.append(play)

    const { rerender, unmount } = render(<NativeGlassOverlaySync enabled />)
    expect(rafCallbacks).toHaveLength(1)

    flushFrame()
    expect(invokeRawMock).toHaveBeenCalledTimes(1)
    expect(invokeRawMock).toHaveBeenCalledWith('native_glass_update', {
      snapshot: {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        items: [
          {
            id: 'play-button',
            kind: 'accent-circle',
            x: 500,
            y: 640,
            width: 44,
            height: 44,
            radius: 22,
          },
        ],
      },
    })

    // 几何未变化：后续帧不重复 IPC
    invokeRawMock.mockClear()
    flushFrame()
    expect(invokeRawMock).not.toHaveBeenCalled()

    rerender(<NativeGlassOverlaySync enabled={false} />)
    expect(invokeRawMock).toHaveBeenCalledWith('native_glass_hide')

    // 关闭态已经隐藏；卸载时不再重复发送 hide
    invokeRawMock.mockClear()
    unmount()
    expect(invokeRawMock).not.toHaveBeenCalledWith('native_glass_hide')
  })

  it('命令失败时记录一次警告并停止采样，不影响 CSS 外观', async () => {
    invokeRawMock.mockRejectedValueOnce(new Error('native glass unavailable'))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    render(<NativeGlassOverlaySync enabled />)
    flushFrame()
    await Promise.resolve()
    await Promise.resolve()

    expect(warnSpy).toHaveBeenCalledTimes(1)
    const pendingFrames = rafCallbacks
    rafCallbacks = []
    act(() => {
      pendingFrames.forEach((callback) => callback(0))
    })
    // 失败后不再安排下一帧，也不再发 update
    expect(invokeRawMock).toHaveBeenCalledTimes(1)
    expect(rafCallbacks).toHaveLength(0)
  })
})
