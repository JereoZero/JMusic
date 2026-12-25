import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { render } from '../../test/utils'
import { invokeRaw } from '../../api/core'
import NativeMaterialSync, { NATIVE_MATERIAL_ROOT_ATTR } from '../NativeMaterialSync'
import { useNativeMaterialControl } from '../../hooks/useNativeMaterialControl'

vi.mock('../../utils/platform', () => ({ isMacOS: true }))
vi.mock('../../api/core', () => ({ invokeRaw: vi.fn().mockResolvedValue(false) }))

const invokeRawMock = vi.mocked(invokeRaw)

describe('NativeMaterialSync 原生材质开关同步', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute(NATIVE_MATERIAL_ROOT_ATTR)
    invokeRawMock.mockReset()
    invokeRawMock.mockResolvedValue(false)
  })

  it('开启时写根属性并请求 Rust 安装原生材质', () => {
    const { unmount } = render(<NativeMaterialSync enabled />)
    expect(document.documentElement.getAttribute(NATIVE_MATERIAL_ROOT_ATTR)).toBe('on')
    expect(invokeRawMock).toHaveBeenCalledWith('set_native_material', { enabled: true })
    unmount()
    expect(document.documentElement.hasAttribute(NATIVE_MATERIAL_ROOT_ATTR)).toBe(false)
  })

  it('关闭时移除根属性并请求回退旧材质', () => {
    const { rerender } = render(<NativeMaterialSync enabled />)
    invokeRawMock.mockClear()
    rerender(<NativeMaterialSync enabled={false} />)
    expect(document.documentElement.hasAttribute(NATIVE_MATERIAL_ROOT_ATTR)).toBe(false)
    expect(invokeRawMock).toHaveBeenCalledWith('set_native_material', { enabled: false })
  })

  it('Rust 调用失败时移除激活标记并通知上层完整回退 CSS 背景', async () => {
    invokeRawMock.mockRejectedValueOnce(new Error('boom'))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onFailure = vi.fn()
    render(<NativeMaterialSync enabled onFailure={onFailure} />)
    await Promise.resolve()
    await Promise.resolve()
    expect(document.documentElement.hasAttribute(NATIVE_MATERIAL_ROOT_ATTR)).toBe(false)
    expect(onFailure).toHaveBeenCalledTimes(1)
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })

  it('关闭态调用失败不会误触发回退回调', async () => {
    invokeRawMock.mockRejectedValueOnce(new Error('boom'))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onFailure = vi.fn()
    render(<NativeMaterialSync enabled={false} onFailure={onFailure} />)
    await Promise.resolve()
    await Promise.resolve()
    expect(onFailure).not.toHaveBeenCalled()
    warnSpy.mockRestore()
  })
})

describe('useNativeMaterialControl 失败回退状态', () => {
  it('失败后 active 降级为 false，请求条件保持 true 时不反复重试，重新请求后恢复', () => {
    const { result, rerender } = renderHook(
      ({ requested }) => useNativeMaterialControl(requested),
      {
        initialProps: { requested: true },
      }
    )
    expect(result.current.active).toBe(true)
    act(() => result.current.handleFailure())
    expect(result.current.active).toBe(false)
    // 同一请求条件不变：保持降级，避免失败循环
    rerender({ requested: true })
    expect(result.current.active).toBe(false)
    // 关闭后再开启：允许重新尝试
    rerender({ requested: false })
    rerender({ requested: true })
    expect(result.current.active).toBe(true)
  })
})
