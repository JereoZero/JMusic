import { defineEditionProfile } from '../editionProfile'

export const EDITION_PROFILE = defineEditionProfile({
  id: 'pro',
  displayName: 'JlocalMusic Pro (Beta)',
  capabilities: {
    mainInterface: true,
    nativeMini: true,
    updateCheck: true,
    closeToTrayForced: false,
    lyrics: {
      initialImmersive: false,
      exitMode: 'back',
    },
    mini: {
      activationMode: 'exit',
      settingsEntry: false,
    },
  },
})
