import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '../../test/utils'
import { invokeRaw } from '../../api/core'
import NativeMaterialSync, { NATIVE_MATERIAL_ROOT_ATTR } from '../NativeMaterialSync'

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

  it('Rust 调用失败时移除激活标记，回退 CSS 背景', async () => {
    invokeRawMock.mockRejectedValueOnce(new Error('boom'))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    render(<NativeMaterialSync enabled />)
    await Promise.resolve()
    await Promise.resolve()
    expect(document.documentElement.hasAttribute(NATIVE_MATERIAL_ROOT_ATTR)).toBe(false)
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })
})
