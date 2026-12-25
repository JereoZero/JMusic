import { colord } from 'colord'
import { vividAccent } from '../config/themes'
import { decodeCoverImage } from './coverImage'

export interface AlbumColors {
  lyrics: string | null
  playerBar: string | null
  main: string | null
  sidebar: string | null
  /** 「亮而纯」的强调色：供主题色的「随专辑」模式使用；灰阶封面为 null */
  accent: string | null
  /**
   * 64×64 采样图的平均感知亮度（0–100，Rec.709 权重）。
   * 只在真实 Canvas 可读取像素时提供；用于按真实背景估算文字提亮档位。
   */
  coverLuma?: number
}

export const NULL_COLORS: AlbumColors = {
  lyrics: null,
  playerBar: null,
  main: null,
  sidebar: null,
  accent: null,
}

/** 取色前先缩到 64×64：colorthief 的像素遍历/量化开销与像素数成正比，小图足够代表主色 */
export const COLOR_SAMPLE_SIZE = 64

/**
 * 由 HSL（色相 0-360、饱和度 0-100，与 colord `toHsl()` 口径一致）构建色板纯函数。
 * 各用途色阶：歌词 12 / 底栏 7 / 主背景 10 / 侧栏 9；强调色走 vividAccent。
 */
export function colorsFromHsl(h: number, s: number): AlbumColors {
  return {
    lyrics: colord({ h, s, l: 12 }).toHex(),
    playerBar: colord({ h, s, l: 7 }).toHex(),
    main: colord({ h, s, l: 10 }).toHex(),
    sidebar: colord({ h, s, l: 9 }).toHex(),
    accent: vividAccent(h, s),
  }
}

/** 由 RGB 三通道（0-255）构建色板纯函数；内部换算到 HSL 后委托 colorsFromHsl。 */
export function colorsFromRgb(r: number, g: number, b: number): AlbumColors {
  const { h, s } = colord({ r, g, b }).toHsl()
  return colorsFromHsl(h, s)
}

/**
 * Canvas 64×64 居中裁剪采样。
 * document 缺失 / 无 2d context / 图片无尺寸 / drawImage 异常时返回 null。
 */
export function buildColorSample(img: HTMLImageElement): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const width = img.naturalWidth || img.width
  const height = img.naturalHeight || img.height
  if (!width || !height) return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = COLOR_SAMPLE_SIZE
    canvas.height = COLOR_SAMPLE_SIZE
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const crop = Math.min(width, height)
    const sx = (width - crop) / 2
    const sy = (height - crop) / 2
    ctx.drawImage(img, sx, sy, crop, crop, 0, 0, COLOR_SAMPLE_SIZE, COLOR_SAMPLE_SIZE)
    return canvas
  } catch {
    return null
  }
}

/**
 * 从封面 base64 提取主色并构建色板。
 * colorthief（约 35.7KB）仅在这里用到，取色发生在切歌之后，
 * 动态 import 让它不进首屏 main chunk。加载失败 / 取色异常 / 无可用主色时回退 NULL_COLORS。
 *
 * 封面解码走共享层（[`decodeCoverImage`]）：与主背景 / mini 预模糊复用同一份已解码位图，
 * 同一张封面在同批次内不再重复解码。
 */
/**
 * 读取 64×64 采样画布的平均感知亮度（0–100）。
 * document / 2d context / getImageData 不可用或跨域污染抛错时返回 undefined。
 */
export function measureCoverLuma(canvas: HTMLCanvasElement | null): number | undefined {
  if (!canvas) return undefined
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx || typeof ctx.getImageData !== 'function') return undefined
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let total = 0
    let count = 0
    for (let i = 0; i + 3 < data.length; i += 4) {
      total += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
      count += 1
    }
    return count > 0 ? (total / count / 255) * 100 : undefined
  } catch {
    return undefined
  }
}

export async function extractColors(coverBase64: string): Promise<AlbumColors> {
  const img = await decodeCoverImage(coverBase64)
  if (!img) return NULL_COLORS
  try {
    const { getColor } = await import('colorthief')
    const sample = buildColorSample(img)
    const color = await getColor(sample ?? img)
    if (!color) return NULL_COLORS
    const { r, g, b } = color.rgb()
    const colors = colorsFromRgb(r, g, b)
    const coverLuma = measureCoverLuma(sample)
    return coverLuma === undefined ? colors : { ...colors, coverLuma }
  } catch {
    return NULL_COLORS
  }
}
