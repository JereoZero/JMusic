// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  isNativeMiniSwitchDisabled,
  nativeMiniUnavailableBadge,
  shouldUseNativeMini,
} from '../nativeMini'

describe('nativeMini 判定', () => {
  it('仅在 macOS + 开关开启 + 原生模块可用 + 未失败时启用', () => {
    const base = {
      isMacOS: true,
      switchEnabled: true,
      nativeAvailable: true,
      failed: false,
    }
    expect(shouldUseNativeMini(base)).toBe(true)
    expect(shouldUseNativeMini({ ...base, isMacOS: false })).toBe(false)
    expect(shouldUseNativeMini({ ...base, switchEnabled: false })).toBe(false)
    expect(shouldUseNativeMini({ ...base, nativeAvailable: false })).toBe(false)
    expect(shouldUseNativeMini({ ...base, failed: true })).toBe(false)
  })

  it('非 macOS 永远禁用该开关；macOS 仅受高级开关锁定', () => {
    expect(isNativeMiniSwitchDisabled(false, true)).toBe(true)
    expect(isNativeMiniSwitchDisabled(false, false)).toBe(true)
    // 第二个参数是高级开关当前是否开启（true=解锁）
    expect(isNativeMiniSwitchDisabled(true, true)).toBe(false)
    expect(isNativeMiniSwitchDisabled(true, false)).toBe(true)
  })

  it('非 macOS 显示 Windows 端不可用标记，macOS 不显示', () => {
    expect(nativeMiniUnavailableBadge(false)).toBe('Windows 端不可用')
    expect(nativeMiniUnavailableBadge(true)).toBeNull()
  })
})
