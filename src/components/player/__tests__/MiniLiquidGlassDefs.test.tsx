import { describe, expect, it } from 'vitest'
import { render } from '../../../test/utils'
import { MiniLiquidGlassDefs } from '../MiniLiquidGlassDefs'

describe('MiniLiquidGlassDefs 液态玻璃折射滤镜', () => {
  it('提供 36/38/46 三档圆键透镜滤镜，画布含两侧 16px 采样余量并内嵌 PNG 位移图', () => {
    const { container } = render(<MiniLiquidGlassDefs />)
    expect(container.querySelector('[data-mini-liquid-glass-defs]')).not.toBeNull()

    const expected = [
      ['jlocal-mini-lens-36', '68'],
      ['jlocal-mini-lens-38', '70'],
      ['jlocal-mini-lens-46', '78'],
    ] as const

    for (const [id, canvasSize] of expected) {
      const filter = container.querySelector(`#${id}`)
      expect(filter, id).not.toBeNull()
      expect(filter?.getAttribute('filterUnits')).toBe('userSpaceOnUse')
      expect(filter?.getAttribute('width')).toBe(canvasSize)
      expect(filter?.getAttribute('height')).toBe(canvasSize)

      const map = filter?.querySelector('feImage')
      expect(map?.getAttribute('href'), `${id} map`).toMatch(/^data:image\/png;base64,/)
      expect(map?.getAttribute('width')).toBe(canvasSize)
      expect(map?.getAttribute('height')).toBe(canvasSize)
      expect(map?.getAttribute('preserveAspectRatio')).toBe('none')

      // 只做纯位移：SVG 内的 feGaussianBlur / feSpecularLighting 在 WebView2 上会把副本糊成球或起波纹，
      // 磨砂与高光分别交给 CSS blur/saturate 和 .mini-glass-highlight；scale 20 = 边缘最大 ±10px 弯折，避免外沿过度挤压发雾。
      const displacement = filter?.querySelector('feDisplacementMap')
      expect(displacement?.getAttribute('scale')).toBe('20')
      expect(displacement?.getAttribute('xChannelSelector')).toBe('R')
      expect(displacement?.getAttribute('yChannelSelector')).toBe('G')
      expect(filter?.querySelector('feGaussianBlur')).toBeNull()
      expect(filter?.querySelector('feSpecularLighting')).toBeNull()
    }
  })
})
