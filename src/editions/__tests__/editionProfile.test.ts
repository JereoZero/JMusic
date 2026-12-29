import { describe, it, expect } from 'vitest'
import { EDITION_PROFILE as standard } from '../standard/profile'
import { EDITION_PROFILE as pro } from '../pro/profile'
import { EDITION_PROFILE as aura } from '../aura/profile'
import { AURA_VERSION_LABEL } from '../aura/devVersion'

describe('edition profile 能力表', () => {
  it('标准 / Pro 保留完整主界面、原生 Mini 与更新检查', () => {
    for (const profile of [standard, pro]) {
      expect(profile.capabilities.mainInterface).toBe(true)
      expect(profile.capabilities.nativeMini).toBe(true)
      expect(profile.capabilities.updateCheck).toBe(true)
      expect(profile.capabilities.closeToTrayForced).toBe(false)
      expect(profile.capabilities.lyrics).toEqual({ initialImmersive: false, exitMode: 'back' })
      expect(profile.capabilities.mini).toEqual({
        activationMode: 'exit',
        contextMenuVariant: 'standard',
      })
    }
  })

  it('Aura 是极简听歌端：进入即 Mini、Mini 进歌词、歌词直接回小窗、无更新检查且强制关闭到托盘', () => {
    expect(aura.versionLabel).toBe(AURA_VERSION_LABEL)
    expect(aura.capabilities.mainInterface).toBe(false)
    expect(aura.capabilities.nativeMini).toBe(false)
    expect(aura.capabilities.updateCheck).toBe(false)
    expect(aura.capabilities.closeToTrayForced).toBe(true)
    expect(aura.capabilities.lyrics.initialImmersive).toBe(true)
    expect(aura.capabilities.lyrics.exitMode).toBe('close')
    expect(aura.capabilities.lyrics.exitLabel).toBe('返回小窗 (Esc)')
    expect(aura.capabilities.lyrics.exitAriaLabel).toBe('返回小窗')
    expect(aura.capabilities.mini.activationMode).toBe('lyrics')
    expect(aura.capabilities.mini.contextMenuVariant).toBe('compact')
  })
})
