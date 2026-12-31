import { describe, it, expect } from 'vitest'
import { IS_PRO_EDITION } from '../../config/edition'
import { shouldUseNativeMaterial } from '../nativeMaterial'

describe('shouldUseNativeMaterial 原生材质启用条件', () => {
  const base = {
    isMacOS: true,
    hiddenFeatureEnabled: true,
    mode: 'liquid-glass' as const,
  }

  it('仅 Pro 版：macOS + 隐藏功能开关开启 + Mac 液态玻璃主题时启用', () => {
    expect(shouldUseNativeMaterial(base)).toBe(IS_PRO_EDITION)
  })

  it('标准版 / Aura 永不请求 macOS 原生材质，即使旧存档仍是 liquid-glass', () => {
    if (IS_PRO_EDITION) {
      expect(shouldUseNativeMaterial(base)).toBe(true)
    } else {
      expect(shouldUseNativeMaterial(base)).toBe(false)
      expect(shouldUseNativeMaterial({ ...base, mode: 'gradient' })).toBe(false)
      expect(shouldUseNativeMaterial({ ...base, mode: 'blur' })).toBe(false)
    }
  })

  it('关闭隐藏功能「macOS 原生材质」子开关时回退 CSS 背景', () => {
    expect(shouldUseNativeMaterial({ ...base, hiddenFeatureEnabled: false })).toBe(false)
  })

  it('非 macOS 不启用（Windows 走 Win11 风格 CSS 背景）', () => {
    expect(shouldUseNativeMaterial({ ...base, isMacOS: false })).toBe(false)
  })

  it('只有 Mac 液态玻璃主题启用原生材质，其他整屏主题保持 CSS 背景', () => {
    for (const mode of [
      'plane-1',
      'plane-2',
      'gradient',
      'blur',
      'gradient-1',
      'gradient-2',
      'blur-1',
      'blur-2',
    ] as const) {
      expect(shouldUseNativeMaterial({ ...base, mode: mode as never })).toBe(false)
    }
  })

  it('不再依赖 developerMode：仅由档位、平台与子开关决定', () => {
    // 传参结构里不再有 developerMode 字段；即使对象上意外带旧字段也不影响判定
    const legacyShape = { ...base, developerMode: false } as Parameters<
      typeof shouldUseNativeMaterial
    >[0]
    expect(shouldUseNativeMaterial(legacyShape)).toBe(IS_PRO_EDITION)
  })
})
