import { defineEditionProfile } from '../editionProfile'

export const EDITION_PROFILE = defineEditionProfile({
  id: 'aura',
  displayName: 'Aura (Beta)',
  capabilities: {
    mainInterface: false,
    nativeMini: false,
    updateCheck: false,
    closeToTrayForced: true,
    lyrics: {
      initialImmersive: true,
      exitMode: 'close',
      exitLabel: '返回小窗 (Esc)',
      exitAriaLabel: '返回小窗',
    },
    mini: {
      activationMode: 'lyrics',
      settingsEntry: true,
    },
  },
})
