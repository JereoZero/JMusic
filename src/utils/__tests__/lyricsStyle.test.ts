import { describe, it, expect, beforeEach } from 'vitest'
import { IS_PRO_EDITION } from '../../config/edition'
import {
  IMMERSIVE_LYRICS_STYLE_KEY,
  IMMERSIVE_STYLE_OPTIONS,
  defaultImmersiveLyricsStyle,
  getImmersiveLyricsStyleByNumber,
  getImmersiveLyricsStyleNumber,
  isImmersiveLyricsStyle,
  readImmersiveLyricsStyle,
  writeImmersiveLyricsStyle,
} from '../lyricsStyle'

describe('放大歌词界面风格偏好', () => {
  beforeEach(() => {
    localStorage.removeItem(IMMERSIVE_LYRICS_STYLE_KEY)
  })

  it('未手动选择时：Windows 默认适配版，macOS / 其他默认原版', () => {
    expect(defaultImmersiveLyricsStyle('windows')).toBe('windows')
    expect(defaultImmersiveLyricsStyle('macos')).toBe('classic')
    expect(defaultImmersiveLyricsStyle('other')).toBe('classic')
  })

  it('读取持久化选择，忽略非法值并回退平台默认', () => {
    writeImmersiveLyricsStyle('windows')
    expect(readImmersiveLyricsStyle()).toBe('windows')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('windows')

    writeImmersiveLyricsStyle('classic')
    expect(readImmersiveLyricsStyle()).toBe('classic')

    writeImmersiveLyricsStyle('flat-fx')
    expect(readImmersiveLyricsStyle()).toBe('flat-fx')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('flat-fx')

    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'unknown-style')
    expect(['classic', 'windows', 'flat-fx']).toContain(readImmersiveLyricsStyle())
  })

  it('localStorage.setItem 抛错时不中断切换', () => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('quota exceeded')
    }
    try {
      expect(() => writeImmersiveLyricsStyle('windows')).not.toThrow()
    } finally {
      Storage.prototype.setItem = original
    }
  })

  it('样式编号兼容映射：6 的所有子档回落到数字 6，7 的子档回落到数字 7', () => {
    expect(getImmersiveLyricsStyleNumber('classic')).toBe(1)
    expect(getImmersiveLyricsStyleNumber('flat-fx')).toBe(2)
    expect(getImmersiveLyricsStyleNumber('windows')).toBe(3)
    expect(getImmersiveLyricsStyleNumber('wild')).toBe(4)
    expect(getImmersiveLyricsStyleNumber('apple-css')).toBe(6)
    expect(getImmersiveLyricsStyleNumber('apple-css-611')).toBe(6)
    expect(getImmersiveLyricsStyleNumber('apple-css-612')).toBe(6)
    expect(getImmersiveLyricsStyleNumber('apple-css-2')).toBe(6)
    expect(getImmersiveLyricsStyleNumber('apple-token')).toBe(7)
    expect(getImmersiveLyricsStyleNumber('apple-token-71')).toBe(7)
    expect(getImmersiveLyricsStyleNumber('apple-token-72')).toBe(7)
    expect(getImmersiveLyricsStyleByNumber(1)).toBe('classic')
    expect(getImmersiveLyricsStyleByNumber(2)).toBe('flat-fx')
    expect(getImmersiveLyricsStyleByNumber(3)).toBe('windows')
    expect(getImmersiveLyricsStyleByNumber(4)).toBe('wild')
    // Pro 默认落到试验档 6-1-1 / 7-1；标准版仍保留旧 6-1 默认档
    expect(getImmersiveLyricsStyleByNumber(6)).toBe(IS_PRO_EDITION ? 'apple-css-611' : 'apple-css')
    expect(getImmersiveLyricsStyleByNumber(7)).toBe(
      IS_PRO_EDITION ? 'apple-token-71' : 'apple-token'
    )
    if (IS_PRO_EDITION) {
      expect(
        IMMERSIVE_STYLE_OPTIONS.find((option) => option.value === 'apple-css-611')?.label
      ).toBe('6-1-1')
      expect(
        IMMERSIVE_STYLE_OPTIONS.find((option) => option.value === 'apple-css-612')?.label
      ).toBe('6-1-2')
      expect(
        IMMERSIVE_STYLE_OPTIONS.find((option) => option.value === 'apple-token-71')?.label
      ).toBe('7-1')
      expect(
        IMMERSIVE_STYLE_OPTIONS.find((option) => option.value === 'apple-token-72')?.label
      ).toBe('7-2')
    } else {
      expect(IMMERSIVE_STYLE_OPTIONS.find((option) => option.value === 'apple-css')?.label).toBe(
        '6-1'
      )
    }
    expect(IMMERSIVE_STYLE_OPTIONS.find((option) => option.value === 'apple-css-2')?.label).toBe(
      '6-2'
    )
  })

  it('6-1 / 6-2 双版可用，样式4 与样式7 仅在 Pro 构建开放', () => {
    expect(IMMERSIVE_STYLE_OPTIONS.map((option) => option.label)).toEqual(
      IS_PRO_EDITION
        ? ['1', '2', '3', '4', '6-1-1', '6-1-2', '6-2', '7-1', '7-2']
        : ['1', '2', '3', '6-1', '6-2']
    )
    expect(isImmersiveLyricsStyle('wild')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-css')).toBe(true)
    expect(isImmersiveLyricsStyle('apple-css-611')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-css-612')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-css-2')).toBe(true)
    expect(isImmersiveLyricsStyle('apple-token')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-token-71')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-token-72')).toBe(IS_PRO_EDITION)
  })

  it('6-1 / 6-2 偏好双版均可读写持久化，Pro 把旧 6-1 规范化到 6-1-1', () => {
    writeImmersiveLyricsStyle('apple-css')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe(
      IS_PRO_EDITION ? 'apple-css-611' : 'apple-css'
    )
    expect(readImmersiveLyricsStyle()).toBe(IS_PRO_EDITION ? 'apple-css-611' : 'apple-css')

    writeImmersiveLyricsStyle('apple-css-2')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('apple-css-2')
    expect(readImmersiveLyricsStyle()).toBe('apple-css-2')
  })

  it('读取旧 6-1 / 7 持久化偏好：Pro 规范化到新试验档，标准版回退平台默认', () => {
    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'apple-css')
    expect(readImmersiveLyricsStyle()).toBe(IS_PRO_EDITION ? 'apple-css-611' : 'apple-css')

    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'apple-token')
    expect(readImmersiveLyricsStyle()).toBe(
      IS_PRO_EDITION ? 'apple-token-71' : defaultImmersiveLyricsStyle()
    )
  })

  it('Pro 可读写 6-1-2 / 6-2 / 7-1 / 7-2 持久化偏好，标准版仅接受 6-2', () => {
    if (IS_PRO_EDITION) {
      for (const style of [
        'apple-css-612',
        'apple-css-2',
        'apple-token-71',
        'apple-token-72',
      ] as const) {
        writeImmersiveLyricsStyle(style)
        expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe(style)
        expect(readImmersiveLyricsStyle()).toBe(style)
      }
      return
    }
    writeImmersiveLyricsStyle('apple-css-2')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('apple-css-2')
    for (const style of ['apple-css-612', 'apple-token-71', 'apple-token-72'] as const) {
      localStorage.removeItem(IMMERSIVE_LYRICS_STYLE_KEY)
      writeImmersiveLyricsStyle(style)
      expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBeNull()
    }
  })

  it('读取样式4 持久化偏好：Pro 版保留，标准版回退平台默认', () => {
    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'wild')
    expect(readImmersiveLyricsStyle()).toBe(IS_PRO_EDITION ? 'wild' : defaultImmersiveLyricsStyle())
  })

  it('写入样式4 偏好：Pro 版落盘，标准版忽略', () => {
    writeImmersiveLyricsStyle('wild')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe(IS_PRO_EDITION ? 'wild' : null)
  })
})
