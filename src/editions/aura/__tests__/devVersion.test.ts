import { describe, expect, it } from 'vitest'
import { APP_CONFIG } from '../../../config'
import { AURA_DEV_VERSION, AURA_VERSION_LABEL, formatAuraVersionLabel } from '../devVersion'

describe('Aura 内部开发号', () => {
  it('读取 .env.aura 的 VITE_AURA_DEV_VERSION，并与主版本组合展示', () => {
    expect(AURA_DEV_VERSION).toBe('Dev A017')
    expect(AURA_VERSION_LABEL).toBe(`Aura (Beta) ${APP_CONFIG.version} · Dev A017`)
    expect(formatAuraVersionLabel('Dev A018')).toBe(`Aura (Beta) ${APP_CONFIG.version} · Dev A018`)
    expect(formatAuraVersionLabel('  ')).toBe(`Aura (Beta) ${APP_CONFIG.version}`)
  })
})
