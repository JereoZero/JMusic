import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { invokeRaw } from '../../api/core'
import NativeGlassOverlaySync from '../NativeGlassOverlaySync'

vi.mock('../../utils/platform', () => ({ isMacOS: true }))
vi.mock('../../api/core', () => ({ invokeRaw: vi.fn().mockResolvedValue(true) }))

const invokeRawMock = vi.mocked(invokeRaw)

async function settleMicrotasks() {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve()
  })
}

function mockPlayRect(play: HTMLButtonElement, left: number) {
  vi.spyOn(play, 'getBoundingClientRect').mockReturnValue({
    x: left,
    y: 640,
    left,
    top: 640,
    width: 44,
    height: 44,
    right: left + 44,
    bottom: 684,
    toJSON: () => ({}),
  } as DOMRect)
}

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

  it('关闭态只请求隐藏，不启动采样循环', async () => {
    const { unmount } = render(<NativeGlassOverlaySync enabled={false} />)
    await settleMicrotasks()
    expect(invokeRawMock).toHaveBeenCalledWith('native_glass_hide')
    expect(rafCallbacks).toHaveLength(0)
    unmount()
  })

  it('开启时按需采样固定控件，仅在几何变化时发送快照，关闭或卸载后隐藏', async () => {
    const play = document.createElement('button')
    play.className = 'pb-btn pb-btn-play'
    play.style.borderTopLeftRadius = '22px'
    mockPlayRect(play, 500)
    document.body.append(play)

    const { rerender, unmount } = render(<NativeGlassOverlaySync enabled />)
    expect(rafCallbacks).toHaveLength(1)

    flushFrame()
    await settleMicrotasks()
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
    // 空闲态不再常驻 rAF 逐帧采样
    expect(rafCallbacks).toHaveLength(0)

    // 几何未变化：事件触发的采样也不重复 IPC
    invokeRawMock.mockClear()
    window.dispatchEvent(new Event('resize'))
    expect(rafCallbacks.length).toBeGreaterThan(0)
    flushFrame()
    await settleMicrotasks()
    expect(invokeRawMock).not.toHaveBeenCalled()

    // 几何变化后由 resize 事件触发同步
    mockPlayRect(play, 600)
    window.dispatchEvent(new Event('resize'))
    flushFrame()
    await settleMicrotasks()
    expect(invokeRawMock).toHaveBeenCalledWith('native_glass_update', {
      snapshot: expect.objectContaining({
        items: [expect.objectContaining({ x: 600 })],
      }),
    })

    rerender(<NativeGlassOverlaySync enabled={false} />)
    await settleMicrotasks()
    expect(invokeRawMock).toHaveBeenCalledWith('native_glass_hide')

    // 关闭态已经隐藏；卸载时不再重复发送 hide
    invokeRawMock.mockClear()
    unmount()
    await settleMicrotasks()
    expect(invokeRawMock).not.toHaveBeenCalledWith('native_glass_hide')
  })

  it('更新在途时合并积压快照，不并发发送多条 IPC', async () => {
    const play = document.createElement('button')
    play.className = 'pb-btn-play'
    mockPlayRect(play, 500)
    document.body.append(play)

    let resolveFirst: ((ok: boolean) => void) | null = null
    invokeRawMock.mockImplementation((command: string) => {
      if (command === 'native_glass_update' && resolveFirst === null) {
        return new Promise<boolean>((resolve) => {
          resolveFirst = resolve
        })
      }
      return Promise.resolve(true)
    })

    render(<NativeGlassOverlaySync enabled />)
    flushFrame()
    await settleMicrotasks()
    expect(invokeRawMock).toHaveBeenCalledTimes(1)
    expect(resolveFirst).not.toBeNull()

    // 第一条 update 未返回时连续变化两次：只允许在途 1 条，后续合并为最新快照
    mockPlayRect(play, 600)
    window.dispatchEvent(new Event('resize'))
    flushFrame()
    mockPlayRect(play, 700)
    flushFrame()
    await settleMicrotasks()
    expect(invokeRawMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveFirst?.(true)
      await Promise.resolve()
    })
    await settleMicrotasks()

    expect(invokeRawMock).toHaveBeenCalledTimes(2)
    expect(invokeRawMock).toHaveBeenLastCalledWith('native_glass_update', {
      snapshot: expect.objectContaining({
        items: [expect.objectContaining({ x: 700 })],
      }),
    })
  })

  it('命令失败时记录一次警告、主动隐藏原生覆盖层并停止采样', async () => {
    invokeRawMock.mockRejectedValueOnce(new Error('native glass unavailable'))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    render(<NativeGlassOverlaySync enabled />)
    flushFrame()
    await settleMicrotasks()

    expect(warnSpy).toHaveBeenCalledTimes(1)
    // 失败后必须补发 hide，避免上一次成功绘制的高光残留
    expect(invokeRawMock).toHaveBeenCalledWith('native_glass_hide')
    expect(rafCallbacks).toHaveLength(0)

    // 失败后不再响应交互/兜底采样去发 update
    invokeRawMock.mockClear()
    window.dispatchEvent(new Event('resize'))
    flushFrame()
    await settleMicrotasks()
    expect(invokeRawMock).not.toHaveBeenCalledWith('native_glass_update', expect.anything())
    expect(rafCallbacks).toHaveLength(0)
  })
})
