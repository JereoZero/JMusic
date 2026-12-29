import { defineEditionProfile } from '../editionProfile'
import { AURA_VERSION_LABEL } from './devVersion'

export const EDITION_PROFILE = defineEditionProfile({
  id: 'aura',
  versionLabel: AURA_VERSION_LABEL,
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
      contextMenuVariant: 'compact',
    },
  },
})
