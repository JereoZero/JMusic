import { describe, it, expect } from 'vitest'
import { EDITION_PROFILE as aura } from '../profile'

describe('Aura edition profile 能力表', () => {
  it('Aura 是极简听歌端：进入即 Mini、Mini 进歌词、歌词直接回小窗、无更新检查且强制关闭到托盘', () => {
    expect(aura.displayName).toBe('Aura (Beta)')
    expect(aura.capabilities.mainInterface).toBe(false)
    expect(aura.capabilities.nativeMini).toBe(false)
    expect(aura.capabilities.updateCheck).toBe(false)
    expect(aura.capabilities.closeToTrayForced).toBe(true)
    expect(aura.capabilities.lyrics.initialImmersive).toBe(true)
    expect(aura.capabilities.lyrics.exitMode).toBe('close')
    expect(aura.capabilities.lyrics.exitLabel).toBe('返回小窗 (Esc)')
    expect(aura.capabilities.lyrics.exitAriaLabel).toBe('返回小窗')
    expect(aura.capabilities.mini.activationMode).toBe('lyrics')
    expect(aura.capabilities.mini.settingsEntry).toBe(true)
  })
})
