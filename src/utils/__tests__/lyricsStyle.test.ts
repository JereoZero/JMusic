import { describe, it, expect, beforeEach } from 'vitest'
import { IS_PRO_EDITION } from '../../config/edition'
import {
  IMMERSIVE_LYRICS_STYLE_KEY,
  IMMERSIVE_STYLE_OPTIONS,
  defaultImmersiveLyricsStyle,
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

  it('样式4 选项与合法性按构建档位隔离', () => {
    expect(IMMERSIVE_STYLE_OPTIONS.map((option) => option.label)).toEqual(
      IS_PRO_EDITION ? ['1', '2', '3', '4'] : ['1', '2', '3']
    )
    expect(isImmersiveLyricsStyle('wild')).toBe(IS_PRO_EDITION)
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
