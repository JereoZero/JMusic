// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { APP_TOAST_STYLE } from '../appToastStyle'

describe('APP_TOAST_STYLE', () => {
  it('仅将标准版 / Pro 提示收窄为细长外形，其余原有样式保持不变', () => {
    expect(APP_TOAST_STYLE).toEqual({
      background: 'color-mix(in srgb, var(--theme-surface-2, #17171b) 34%, #050506)',
      color: '#fff',
      border: '1px solid rgba(255, 255, 255, 0.18)',
      borderRadius: '16px',
      fontSize: '13px',
      padding: '7px 16px',
      boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 16px 40px -14px rgba(0, 0, 0, 0.65)',
    })
  })
})
