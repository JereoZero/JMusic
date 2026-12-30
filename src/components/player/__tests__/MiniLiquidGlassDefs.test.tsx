import { describe, expect, it } from 'vitest'
import { render } from '../../../test/utils'
import { MiniLiquidGlassDefs } from '../MiniLiquidGlassDefs'

describe('MiniLiquidGlassDefs 液态玻璃折射滤镜', () => {
  it('提供 36/38/46 三档圆形透镜滤镜，位移图内嵌为 PNG data URI', () => {
    const { container } = render(<MiniLiquidGlassDefs />)
    expect(container.querySelector('[data-mini-liquid-glass-defs]')).not.toBeNull()

    const expected = [
      ['jlocal-mini-lens-36', '36', '7.6'],
      ['jlocal-mini-lens-38', '38', '8.6'],
      ['jlocal-mini-lens-46', '46', '11.5'],
    ] as const

    for (const [id, size, scale] of expected) {
      const filter = container.querySelector(`#${id}`)
      expect(filter, id).not.toBeNull()
      expect(filter?.getAttribute('filterUnits')).toBe('userSpaceOnUse')
      expect(filter?.getAttribute('width')).toBe(size)
      expect(filter?.getAttribute('height')).toBe(size)

      const map = filter?.querySelector('feImage')
      expect(map?.getAttribute('href'), `${id} map`).toMatch(/^data:image\/png;base64,/)
      expect(map?.getAttribute('width')).toBe(size)

      const displacement = filter?.querySelector('feDisplacementMap')
      expect(displacement?.getAttribute('scale')).toBe(scale)
      expect(displacement?.getAttribute('xChannelSelector')).toBe('R')
      expect(displacement?.getAttribute('yChannelSelector')).toBe('G')
    }
  })
})
