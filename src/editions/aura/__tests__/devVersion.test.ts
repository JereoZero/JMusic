import { describe, expect, it } from 'vitest'
import { APP_CONFIG } from '../../../config'
import { AURA_DEV_VERSION, AURA_VERSION_LABEL, formatAuraVersionLabel } from '../devVersion'

const isAuraMode = import.meta.env.VITE_APP_EDITION === 'aura'

describe('Aura 内部开发号', () => {
  it.skipIf(!isAuraMode)(
    'Aura 构建读取 .env.aura 的 VITE_AURA_DEV_VERSION，并与主版本组合展示',
    () => {
      expect(AURA_DEV_VERSION).toBe('Dev A017')
      expect(AURA_VERSION_LABEL).toBe(`Aura (Beta) ${APP_CONFIG.version} · Dev A017`)
    }
  )

  it('格式化开发号：去空白、空值回退为仅主版本文案', () => {
    expect(formatAuraVersionLabel('Dev A018')).toBe(`Aura (Beta) ${APP_CONFIG.version} · Dev A018`)
    expect(formatAuraVersionLabel('  ')).toBe(`Aura (Beta) ${APP_CONFIG.version}`)
  })
})
