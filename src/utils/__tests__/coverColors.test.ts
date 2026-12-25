import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { colord } from 'colord'
import { getColor } from 'colorthief'
import {
  NULL_COLORS,
  COLOR_SAMPLE_SIZE,
  colorsFromHsl,
  colorsFromRgb,
  buildColorSample,
  measureCoverLuma,
  extractColors,
} from '../coverColors'
import { clearDecodedImageCache } from '../coverImage'
import { vividAccent } from '../../config/themes'

vi.mock('colorthief', () => ({
  getColor: vi.fn(),
}))

describe('NULL_COLORS / 常量', () => {
  it('NULL_COLORS 各字段均为 null', () => {
    expect(NULL_COLORS).toEqual({
      lyrics: null,
      playerBar: null,
      main: null,
      sidebar: null,
      accent: null,
    })
  })

  it('采样尺寸为 64×64', () => {
    expect(COLOR_SAMPLE_SIZE).toBe(64)
  })
})

describe('colorsFromHsl / colorsFromRgb 纯函数', () => {
  it('HSL 构建：lyrics l=12、playerBar l=7、main l=10、sidebar l=9，accent=vividAccent', () => {
    const h = 210
    const s = 80
    const colors = colorsFromHsl(h, s)

    expect(colord(colors.lyrics as string).toHsl().l).toBeCloseTo(12, 1)
    expect(colord(colors.playerBar as string).toHsl().l).toBeCloseTo(7, 1)
    expect(colord(colors.main as string).toHsl().l).toBeCloseTo(10, 1)
    expect(colord(colors.sidebar as string).toHsl().l).toBeCloseTo(9, 1)
    expect(colors.accent).toBe(vividAccent(h, s))

    const hsl = colord(colors.lyrics as string).toHsl()
    // hex 量化会让色相/饱和度有 ±1 的舍入误差，按区间断言
    expect(hsl.h).toBeGreaterThanOrEqual(h - 2)
    expect(hsl.h).toBeLessThanOrEqual(h + 2)
    expect(hsl.s).toBeGreaterThanOrEqual(s - 2)
    expect(hsl.s).toBeLessThanOrEqual(s + 2)
  })

  it('colorsFromRgb 与等效 HSL 结果一致', () => {
    const rgb = { r: 30, g: 144, b: 255 }
    const { h, s } = colord(rgb).toHsl()
    expect(colorsFromRgb(rgb.r, rgb.g, rgb.b)).toEqual(colorsFromHsl(h, s))
  })

  it('低饱和色相的 accent 为 null（灰阶封面兜底）', () => {
    expect(colorsFromHsl(200, 5).accent).toBeNull()
  })
})

const fakeImg = (overrides: Partial<HTMLImageElement> = {}): HTMLImageElement =>
  ({
    naturalWidth: 100,
    width: 100,
    height: 100,
    ...overrides,
  }) as HTMLImageElement

describe('buildColorSample', () => {
  it('document 缺失时返回 null', () => {
    vi.stubGlobal('document', undefined as unknown as Document)
    expect(buildColorSample(fakeImg())).toBeNull()
    vi.unstubAllGlobals()
  })

  it('无 2d context 时返回 null', () => {
    // jsdom 未实现 canvas 2d，getContext('2d') 返回 null
    expect(buildColorSample(fakeImg())).toBeNull()
  })

  it('图片无有效尺寸时返回 null', () => {
    expect(buildColorSample(fakeImg({ naturalWidth: 0, width: 0, height: 0 }))).toBeNull()
  })

  it('drawImage 抛错时返回 null', () => {
    const drawImage = vi.fn(() => {
      throw new Error('boom')
    })
    const ctx = { drawImage }
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ctx),
    }
    const spy = vi
      .spyOn(document, 'createElement')
      .mockReturnValue(canvas as unknown as HTMLCanvasElement)

    expect(buildColorSample(fakeImg())).toBeNull()
    expect(drawImage).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })
})

interface FakeImage {
  onload: (() => void) | null
  onerror: (() => void) | null
  src: string
  crossOrigin: string
}

describe('extractColors', () => {
  let images: FakeImage[]
  const getColorMock = vi.mocked(getColor) as unknown as ReturnType<typeof vi.fn>

  beforeEach(() => {
    images = []
    clearDecodedImageCache()
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null
        onerror: (() => void) | null = null
        src = ''
        crossOrigin = ''
        constructor() {
          images.push(this)
        }
      } as unknown as typeof Image
    )
    getColorMock.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('图片加载失败（onerror）回退 NULL_COLORS', async () => {
    const p = extractColors('garbage')
    images[0].onerror?.()
    await expect(p).resolves.toEqual(NULL_COLORS)
  })

  it('加载成功后由 colorthief 主色 RGB 构建色板', async () => {
    getColorMock.mockResolvedValue({
      rgb: () => ({ r: 30, g: 144, b: 255 }),
    })
    const p = extractColors('data')
    await images[0].onload!()
    await expect(p).resolves.toEqual(colorsFromRgb(30, 144, 255))
  })

  it('getColor 返回空值时回退 NULL_COLORS', async () => {
    getColorMock.mockResolvedValue(null)
    const p = extractColors('data')
    await images[0].onload!()
    await expect(p).resolves.toEqual(NULL_COLORS)
  })

  it('getColor 抛错时回退 NULL_COLORS', async () => {
    getColorMock.mockRejectedValue(new Error('colorthief boom'))
    const p = extractColors('data')
    await images[0].onload!()
    await expect(p).resolves.toEqual(NULL_COLORS)
  })
})

describe('measureCoverLuma', () => {
  it('按 Rec.709 权重计算采样平均亮度（0–100）并忽略 alpha 之外的尾部数据', () => {
    const data = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255])
    const canvas = {
      width: 2,
      height: 1,
      getContext: () => ({ getImageData: () => ({ data }) }),
    } as unknown as HTMLCanvasElement
    expect(measureCoverLuma(canvas)).toBeCloseTo(50, 5)
  })

  it('无画布 / 无 getImageData / getImageData 抛错时返回 undefined', () => {
    expect(measureCoverLuma(null)).toBeUndefined()
    const noMethod = {
      width: 1,
      height: 1,
      getContext: () => ({}),
    } as unknown as HTMLCanvasElement
    expect(measureCoverLuma(noMethod)).toBeUndefined()
    const throwing = {
      width: 1,
      height: 1,
      getContext: () => ({
        getImageData: () => {
          throw new Error('tainted')
        },
      }),
    } as unknown as HTMLCanvasElement
    expect(measureCoverLuma(throwing)).toBeUndefined()
  })
})
