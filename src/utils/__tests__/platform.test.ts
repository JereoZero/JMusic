import { describe, it, expect } from 'vitest'
import {
  detectPlatform,
  fileNameFromPath,
  applyPlatformClass,
  revealInFileManagerLabel,
  PLATFORM,
} from '../platform'

describe('platform 适配工具', () => {
  it('识别 Windows / macOS / 其他', () => {
    expect(
      detectPlatform(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Edg/130.0',
        'Win32'
      )
    ).toBe('windows')
    expect(
      detectPlatform(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
        'MacIntel'
      )
    ).toBe('macos')
    expect(detectPlatform('Mozilla/5.0 (X11; Linux x86_64)', 'Linux x86_64')).toBe('other')
    expect(detectPlatform('', 'Win32')).toBe('windows')
  })

  it('fileNameFromPath 同时兼容 Windows 反斜杠与 Unix 正斜杠', () => {
    expect(fileNameFromPath('C:\\Music\\Album\\song.mp3')).toBe('song.mp3')
    expect(fileNameFromPath('/music/album/song.flac')).toBe('song.flac')
    expect(fileNameFromPath('no-separator.mp3')).toBe('no-separator.mp3')
  })

  it('applyPlatformClass 在 html 根节点挂平台类名', () => {
    const root = document.createElement('html')
    applyPlatformClass(root)
    expect(root.className).toMatch(/platform-(windows|macos|other)/)
  })

  it('revealInFileManagerLabel 按平台返回文件管理器文案', () => {
    expect(revealInFileManagerLabel('macos')).toBe('在访达中显示')
    expect(revealInFileManagerLabel('windows')).toBe('在资源管理器中显示')
    expect(revealInFileManagerLabel('other')).toBe('在资源管理器中显示')
  })

  it('revealInFileManagerLabel 默认参数跟随当前平台', () => {
    expect(revealInFileManagerLabel()).toBe(
      PLATFORM === 'macos' ? '在访达中显示' : '在资源管理器中显示'
    )
  })
})
