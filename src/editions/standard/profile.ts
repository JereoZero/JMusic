import { defineEditionProfile } from '../editionProfile'

export const EDITION_PROFILE = defineEditionProfile({
  id: 'standard',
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
      contextMenuVariant: 'standard',
    },
  },
})
