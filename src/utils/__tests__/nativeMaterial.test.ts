import { describe, it, expect } from 'vitest'
import { shouldUseNativeMaterial } from '../nativeMaterial'

describe('shouldUseNativeMaterial 原生材质启用条件', () => {
  const base = {
    isMacOS: true,
    developerMode: true,
    hiddenFeatureEnabled: true,
    mode: 'gradient-1' as const,
  }

  it('macOS + 开发者模式开启 + 开关开启 + 渐变/模糊主题时启用', () => {
    expect(shouldUseNativeMaterial(base)).toBe(true)
    expect(shouldUseNativeMaterial({ ...base, mode: 'gradient-2' })).toBe(true)
    expect(shouldUseNativeMaterial({ ...base, mode: 'blur-1' })).toBe(true)
    expect(shouldUseNativeMaterial({ ...base, mode: 'blur-2' })).toBe(true)
  })

  it('开发者模式关闭时强制回退旧材质', () => {
    expect(shouldUseNativeMaterial({ ...base, developerMode: false })).toBe(false)
  })

  it('隐藏功能开关关闭时回退旧材质', () => {
    expect(shouldUseNativeMaterial({ ...base, hiddenFeatureEnabled: false })).toBe(false)
  })

  it('非 macOS 不启用', () => {
    expect(shouldUseNativeMaterial({ ...base, isMacOS: false })).toBe(false)
  })

  it('平面主题保持原纯色平面背景，不启用原生材质', () => {
    expect(shouldUseNativeMaterial({ ...base, mode: 'plane-1' })).toBe(false)
    expect(shouldUseNativeMaterial({ ...base, mode: 'plane-2' })).toBe(false)
  })
})
