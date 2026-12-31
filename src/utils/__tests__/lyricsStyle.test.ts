import { describe, it, expect, beforeEach } from 'vitest'
import { IS_PRO_EDITION } from '../../config/edition'
import {
  IMMERSIVE_LYRICS_STYLE_KEY,
  IMMERSIVE_STYLE_OPTIONS,
  IMMERSIVE_STYLE_RANGE_LABEL,
  defaultImmersiveLyricsStyle,
  getImmersiveLyricsStyleByNumber,
  getImmersiveLyricsStyleNumber,
  isImmersiveLyricsStyle,
  isSupportedImmersiveLyricsStyleNumber,
  readImmersiveLyricsStyle,
  writeImmersiveLyricsStyle,
} from '../lyricsStyle'

describe('放大歌词界面风格偏好', () => {
  beforeEach(() => {
    localStorage.removeItem(IMMERSIVE_LYRICS_STYLE_KEY)
  })

  it('未手动选择时：Pro 的 Windows 默认适配版、其余默认原版；标准版统一默认样式 1', () => {
    expect(defaultImmersiveLyricsStyle('windows')).toBe(IS_PRO_EDITION ? 'windows' : 'classic')
    expect(defaultImmersiveLyricsStyle('macos')).toBe('classic')
    expect(defaultImmersiveLyricsStyle('other')).toBe('classic')
  })

  it('标准版接受 1 / 6 与 12 黑胶测试档，旧 11 光场持久化迁移到样式 1，其他旧样式回退样式 1', () => {
    if (IS_PRO_EDITION) return
    expect(IMMERSIVE_STYLE_RANGE_LABEL).toBe('1、6')
    expect(IMMERSIVE_STYLE_OPTIONS).toEqual([
      { value: 'classic', label: '1' },
      { value: 'vinyl', label: '12' },
      { value: 'apple-css', label: '6' },
    ])

    writeImmersiveLyricsStyle('classic')
    expect(readImmersiveLyricsStyle()).toBe('classic')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('classic')

    writeImmersiveLyricsStyle('apple-css')
    expect(readImmersiveLyricsStyle()).toBe('apple-css')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('apple-css')

    writeImmersiveLyricsStyle('vinyl')
    expect(readImmersiveLyricsStyle()).toBe('vinyl')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('vinyl')

    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'lightfield')
    expect(readImmersiveLyricsStyle()).toBe('classic')

    for (const legacy of ['windows', 'flat-fx', 'wild', 'apple-token'] as const) {
      localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, legacy)
      expect(readImmersiveLyricsStyle()).toBe('classic')
    }

    for (const hidden of ['windows', 'flat-fx'] as const) {
      localStorage.removeItem(IMMERSIVE_LYRICS_STYLE_KEY)
      writeImmersiveLyricsStyle(hidden)
      expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBeNull()
    }
  })

  it('Pro 保留完整样式偏好读写与平台默认', () => {
    if (!IS_PRO_EDITION) return
    expect(IMMERSIVE_STYLE_RANGE_LABEL).toBe('1–4、6–7')
    writeImmersiveLyricsStyle('windows')
    expect(readImmersiveLyricsStyle()).toBe('windows')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('windows')

    writeImmersiveLyricsStyle('flat-fx')
    expect(readImmersiveLyricsStyle()).toBe('flat-fx')

    writeImmersiveLyricsStyle('apple-css')
    expect(readImmersiveLyricsStyle()).toBe('apple-css')

    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'unknown-style')
    expect(readImmersiveLyricsStyle()).toBe(defaultImmersiveLyricsStyle())
  })

  it('localStorage.setItem 抛错时不中断切换', () => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('quota exceeded')
    }
    try {
      expect(() => writeImmersiveLyricsStyle('classic')).not.toThrow()
    } finally {
      Storage.prototype.setItem = original
    }
  })

  it('样式编号兼容映射：6 落到唯一正式 6 档，7 的子档回落到数字 7', () => {
    expect(getImmersiveLyricsStyleNumber('classic')).toBe(1)
    expect(getImmersiveLyricsStyleNumber('flat-fx')).toBe(2)
    expect(getImmersiveLyricsStyleNumber('windows')).toBe(3)
    expect(getImmersiveLyricsStyleNumber('wild')).toBe(4)
    expect(getImmersiveLyricsStyleNumber('apple-css')).toBe(6)
    expect(getImmersiveLyricsStyleNumber('apple-token')).toBe(7)
    expect(getImmersiveLyricsStyleNumber('apple-token-71')).toBe(7)
    expect(getImmersiveLyricsStyleNumber('apple-token-72')).toBe(7)
    expect(getImmersiveLyricsStyleNumber('vinyl')).toBe(12)
    expect(getImmersiveLyricsStyleByNumber(1)).toBe('classic')
    expect(getImmersiveLyricsStyleByNumber(2)).toBe('flat-fx')
    expect(getImmersiveLyricsStyleByNumber(3)).toBe('windows')
    expect(getImmersiveLyricsStyleByNumber(4)).toBe('wild')
    expect(getImmersiveLyricsStyleByNumber(6)).toBe('apple-css')
    expect(getImmersiveLyricsStyleByNumber(7)).toBe(
      IS_PRO_EDITION ? 'apple-token-71' : 'apple-token'
    )
    expect(getImmersiveLyricsStyleByNumber(12)).toBe('vinyl')
  })

  it('菜单选项与 Agent 白名单符合版本边界（11 已转正为 1，12 黑胶保持测试档）', () => {
    expect(IMMERSIVE_STYLE_OPTIONS.map((option) => option.label)).toEqual(
      IS_PRO_EDITION ? ['1', '2', '3', '4', '6', '7-1', '7-2', '12'] : ['1', '12', '6']
    )
    expect(isSupportedImmersiveLyricsStyleNumber(1)).toBe(true)
    expect(isSupportedImmersiveLyricsStyleNumber(5)).toBe(false)
    expect(isSupportedImmersiveLyricsStyleNumber(6)).toBe(true)
    expect(isSupportedImmersiveLyricsStyleNumber(2)).toBe(IS_PRO_EDITION)
    expect(isSupportedImmersiveLyricsStyleNumber(3)).toBe(IS_PRO_EDITION)
    expect(isSupportedImmersiveLyricsStyleNumber(4)).toBe(IS_PRO_EDITION)
    expect(isSupportedImmersiveLyricsStyleNumber(7)).toBe(IS_PRO_EDITION)
    expect(isSupportedImmersiveLyricsStyleNumber(11)).toBe(false)
    expect(isSupportedImmersiveLyricsStyleNumber(12)).toBe(true)
  })

  it('isImmersiveLyricsStyle 按构建校验：标准版接受 1 / 6 / 12，旧 11 值不再合法，Pro 开放全部档位', () => {
    expect(isImmersiveLyricsStyle('classic')).toBe(true)
    expect(isImmersiveLyricsStyle('apple-css')).toBe(true)
    expect(isImmersiveLyricsStyle('lightfield')).toBe(false)
    expect(isImmersiveLyricsStyle('vinyl')).toBe(true)
    expect(isImmersiveLyricsStyle('windows')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('flat-fx')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('wild')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-token')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-token-71')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-token-72')).toBe(IS_PRO_EDITION)
    // 已收敛下线的 6 子档不再作为合法风格值
    for (const retired of ['apple-css-611', 'apple-css-612', 'apple-css-2']) {
      expect(isImmersiveLyricsStyle(retired)).toBe(false)
    }
  })

  it('6 偏好双版均可读写持久化，统一落为 apple-css', () => {
    writeImmersiveLyricsStyle('apple-css')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('apple-css')
    expect(readImmersiveLyricsStyle()).toBe('apple-css')
  })

  it('读取旧 6 子档 / 7 持久化偏好：Pro 旧 6 子档统一迁移到 6（apple-css），标准版回退样式 1；旧 7 Pro 规范化到 7-1', () => {
    for (const legacySix of ['apple-css-611', 'apple-css-612', 'apple-css-2']) {
      localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, legacySix)
      expect(readImmersiveLyricsStyle()).toBe(IS_PRO_EDITION ? 'apple-css' : 'classic')
    }

    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'apple-token')
    expect(readImmersiveLyricsStyle()).toBe(IS_PRO_EDITION ? 'apple-token-71' : 'classic')
  })

  it('Pro 可读写 7-1 / 7-2；标准版隐藏 7 系列', () => {
    if (IS_PRO_EDITION) {
      for (const style of ['apple-token-71', 'apple-token-72'] as const) {
        writeImmersiveLyricsStyle(style)
        expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe(style)
        expect(readImmersiveLyricsStyle()).toBe(style)
      }
      return
    }
    for (const style of ['apple-token-71', 'apple-token-72'] as const) {
      localStorage.removeItem(IMMERSIVE_LYRICS_STYLE_KEY)
      writeImmersiveLyricsStyle(style)
      expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBeNull()
    }
  })

  it('读取样式4 持久化偏好：Pro 版保留，标准版回退样式 1', () => {
    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'wild')
    expect(readImmersiveLyricsStyle()).toBe(IS_PRO_EDITION ? 'wild' : 'classic')
  })

  it('写入样式4 偏好：Pro 版落盘，标准版忽略', () => {
    writeImmersiveLyricsStyle('wild')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe(IS_PRO_EDITION ? 'wild' : null)
  })
})
