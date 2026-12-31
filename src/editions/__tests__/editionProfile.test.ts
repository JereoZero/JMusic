import { describe, it, expect } from 'vitest'
import { EDITION_PROFILE as standard } from '../standard/profile'
import { EDITION_PROFILE as pro } from '../pro/profile'

describe('edition profile 能力表', () => {
  it('标准 / Pro 保留完整主界面、原生 Mini 与更新检查', () => {
    for (const profile of [standard, pro]) {
      expect(profile.displayName).toBe(
        profile.id === 'pro' ? 'JlocalMusic Pro (Beta)' : 'JlocalMusic'
      )
      expect(profile.capabilities.mainInterface).toBe(true)
      expect(profile.capabilities.nativeMini).toBe(true)
      expect(profile.capabilities.updateCheck).toBe(true)
      expect(profile.capabilities.closeToTrayForced).toBe(false)
      expect(profile.capabilities.lyrics).toEqual({ initialImmersive: false, exitMode: 'back' })
      expect(profile.capabilities.mini).toEqual({
        activationMode: 'exit',
        settingsEntry: false,
      })
    }
  })
})
