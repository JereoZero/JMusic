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

  it('标准版只接受 1 / 6-1，旧版保存的其他样式读取回退样式 1', () => {
    if (IS_PRO_EDITION) return
    expect(IMMERSIVE_STYLE_RANGE_LABEL).toBe('1、6-1')
    expect(IMMERSIVE_STYLE_OPTIONS).toEqual([
      { value: 'classic', label: '1' },
      { value: 'apple-css', label: '6-1' },
    ])

    writeImmersiveLyricsStyle('classic')
    expect(readImmersiveLyricsStyle()).toBe('classic')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('classic')

    writeImmersiveLyricsStyle('apple-css')
    expect(readImmersiveLyricsStyle()).toBe('apple-css')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('apple-css')

    for (const legacy of ['windows', 'flat-fx', 'apple-css-2', 'wild', 'apple-token'] as const) {
      localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, legacy)
      expect(readImmersiveLyricsStyle()).toBe('classic')
    }

    for (const hidden of ['windows', 'flat-fx', 'apple-css-2'] as const) {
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

    writeImmersiveLyricsStyle('apple-css-2')
    expect(readImmersiveLyricsStyle()).toBe('apple-css-2')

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
  })

  it('菜单选项与 Agent 白名单符合版本边界', () => {
    expect(IMMERSIVE_STYLE_OPTIONS.map((option) => option.label)).toEqual(
      IS_PRO_EDITION ? ['1', '2', '3', '4', '6-1-1', '6-1-2', '6-2', '7-1', '7-2'] : ['1', '6-1']
    )
    expect(isSupportedImmersiveLyricsStyleNumber(1)).toBe(true)
    expect(isSupportedImmersiveLyricsStyleNumber(5)).toBe(false)
    expect(isSupportedImmersiveLyricsStyleNumber(6)).toBe(true)
    expect(isSupportedImmersiveLyricsStyleNumber(2)).toBe(IS_PRO_EDITION)
    expect(isSupportedImmersiveLyricsStyleNumber(3)).toBe(IS_PRO_EDITION)
    expect(isSupportedImmersiveLyricsStyleNumber(4)).toBe(IS_PRO_EDITION)
    expect(isSupportedImmersiveLyricsStyleNumber(7)).toBe(IS_PRO_EDITION)
  })

  it('isImmersiveLyricsStyle 按构建校验：标准版仅 1 / 6-1，Pro 开放全部档位', () => {
    expect(isImmersiveLyricsStyle('classic')).toBe(true)
    expect(isImmersiveLyricsStyle('apple-css')).toBe(true)
    expect(isImmersiveLyricsStyle('windows')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('flat-fx')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('wild')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-css-611')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-css-612')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-css-2')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-token')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-token-71')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-token-72')).toBe(IS_PRO_EDITION)
  })

  it('6-1 偏好双版均可读写持久化，Pro 把旧 6-1 规范化到 6-1-1', () => {
    writeImmersiveLyricsStyle('apple-css')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe(
      IS_PRO_EDITION ? 'apple-css-611' : 'apple-css'
    )
    expect(readImmersiveLyricsStyle()).toBe(IS_PRO_EDITION ? 'apple-css-611' : 'apple-css')
  })

  it('读取旧 6-1 / 7 持久化偏好：Pro 规范化到新试验档，标准版保留 6-1 或回退样式 1', () => {
    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'apple-css')
    expect(readImmersiveLyricsStyle()).toBe(IS_PRO_EDITION ? 'apple-css-611' : 'apple-css')

    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'apple-token')
    expect(readImmersiveLyricsStyle()).toBe(IS_PRO_EDITION ? 'apple-token-71' : 'classic')
  })

  it('Pro 可读写 6-1-2 / 6-2 / 7-1 / 7-2；标准版隐藏 6-2', () => {
    if (IS_PRO_EDITION) {
      for (const style of [
        'apple-css-611',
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
    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'apple-css-2')
    expect(readImmersiveLyricsStyle()).toBe('classic')
    for (const style of [
      'apple-css-2',
      'apple-css-612',
      'apple-token-71',
      'apple-token-72',
    ] as const) {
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
