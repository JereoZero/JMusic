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

  it('官方样式编号映射唯一：1 classic / 2 flat-fx / 3 windows / 4 wild / 6 apple-css / 7 apple-token', () => {
    expect(getImmersiveLyricsStyleNumber('classic')).toBe(1)
    expect(getImmersiveLyricsStyleNumber('flat-fx')).toBe(2)
    expect(getImmersiveLyricsStyleNumber('windows')).toBe(3)
    expect(getImmersiveLyricsStyleNumber('wild')).toBe(4)
    expect(getImmersiveLyricsStyleNumber('apple-css')).toBe(6)
    expect(getImmersiveLyricsStyleNumber('apple-token')).toBe(7)
    expect(getImmersiveLyricsStyleByNumber(1)).toBe('classic')
    expect(getImmersiveLyricsStyleByNumber(2)).toBe('flat-fx')
    expect(getImmersiveLyricsStyleByNumber(3)).toBe('windows')
    expect(getImmersiveLyricsStyleByNumber(4)).toBe('wild')
    expect(getImmersiveLyricsStyleByNumber(6)).toBe('apple-css')
    expect(getImmersiveLyricsStyleByNumber(7)).toBe('apple-token')
    for (const option of IMMERSIVE_STYLE_OPTIONS) {
      expect(String(getImmersiveLyricsStyleNumber(option.value))).toBe(option.label)
    }
  })

  it('样式6 双版可用，样式4 与样式7 仅在 Pro 构建开放', () => {
    expect(IMMERSIVE_STYLE_OPTIONS.map((option) => option.label)).toEqual(
      IS_PRO_EDITION ? ['1', '2', '3', '4', '6', '7'] : ['1', '2', '3', '6']
    )
    expect(isImmersiveLyricsStyle('wild')).toBe(IS_PRO_EDITION)
    expect(isImmersiveLyricsStyle('apple-css')).toBe(true)
    expect(isImmersiveLyricsStyle('apple-token')).toBe(IS_PRO_EDITION)
  })

  it('样式6 偏好双版均可读写持久化', () => {
    writeImmersiveLyricsStyle('apple-css')
    expect(localStorage.getItem(IMMERSIVE_LYRICS_STYLE_KEY)).toBe('apple-css')
    expect(readImmersiveLyricsStyle()).toBe('apple-css')
  })

  it('读取样式7 持久化偏好：Pro 版保留，标准版回退平台默认', () => {
    localStorage.setItem(IMMERSIVE_LYRICS_STYLE_KEY, 'apple-token')
    expect(readImmersiveLyricsStyle()).toBe(
      IS_PRO_EDITION ? 'apple-token' : defaultImmersiveLyricsStyle()
    )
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
