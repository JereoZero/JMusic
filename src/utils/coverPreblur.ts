import { LRUCache } from 'lru-cache'
import type { BlurBackgroundPreset } from './mainBackground'
import { coverIdentity, decodeCoverImage } from './coverImage'

/**
 * 主界面「模糊」背景的预模糊小图。
 *
 * 原实现把 512px 封面放大到整窗后在 GPU 上做 92–112px 的全屏 CSS blur，并在切歌 /
 * 换档时对该 filter 做 360ms 过渡，是主界面最大的持续合成开销。这里先在 192×108
 * 的离屏 Canvas 上把模糊、饱和度和亮度一次性烘焙成小 JPEG（约十几 KB），
 * 前端只负责廉价放大 + 叠遮罩，不再对整屏做逐帧高斯模糊。
 *
 * 封面解码走共享层（[`decodeCoverImage`]），与 mini 预模糊 / 取色复用同一份已解码位图。
 *
 * 另提供 `smooth` 输出档：在更高分辨率（如 256×144）上用可分离盒式模糊 + 抖动
 * 烘焙为无损 PNG，给歌词 6/7 流体背景使用，避免低分辨率 JPEG 的色带 / 块状断层。
 */
export const PREBLUR_WIDTH = 192
export const PREBLUR_HEIGHT = 108

export type PreblurRenderMode = 'legacy' | 'smooth'

export interface PreblurOptions {
  mode?: PreblurRenderMode
  width?: number
  height?: number
  format?: 'jpeg' | 'png'
  /** smooth 模式在输出分辨率上的盒式模糊半径，3 次往返近似高斯 */
  blurRadius?: number
  /** smooth 模式量化到 8bit 前加入确定性抖动，打散平滑渐变的色阶 */
  dither?: boolean
}

interface ResolvedPreblurOptions {
  mode: PreblurRenderMode
  width: number
  height: number
  format: 'jpeg' | 'png'
  blurRadius: number
  dither: boolean
}

const DEFAULT_PREBLUR_OPTIONS: ResolvedPreblurOptions = {
  mode: 'legacy',
  width: PREBLUR_WIDTH,
  height: PREBLUR_HEIGHT,
  format: 'jpeg',
  blurRadius: 15,
  dither: false,
}

function resolvePreblurOptions(options?: PreblurOptions): ResolvedPreblurOptions {
  return {
    mode: options?.mode ?? DEFAULT_PREBLUR_OPTIONS.mode,
    width: Math.max(16, Math.round(options?.width ?? DEFAULT_PREBLUR_OPTIONS.width)),
    height: Math.max(9, Math.round(options?.height ?? DEFAULT_PREBLUR_OPTIONS.height)),
    format:
      options?.format ?? (options?.mode === 'smooth' ? 'png' : DEFAULT_PREBLUR_OPTIONS.format),
    blurRadius: Math.max(0, options?.blurRadius ?? DEFAULT_PREBLUR_OPTIONS.blurRadius),
    dither: options?.dither ?? options?.mode === 'smooth',
  }
}

const preblurCache = new LRUCache<string, string>({ max: 30 })
const preblurInflight = new Map<string, Promise<string | null>>()

function presetCacheKey(
  coverBase64: string,
  preset: BlurBackgroundPreset,
  options: ResolvedPreblurOptions
): string {
  return [
    coverIdentity(coverBase64),
    preset.blur,
    preset.scale,
    preset.saturation,
    preset.brightness,
    options.mode,
    options.width,
    options.height,
    options.format,
    options.blurRadius,
    options.dither ? 1 : 0,
  ].join(':')
}

/** 读取已生成好的预模糊图；未命中时返回 null（调用方继续使用 CSS filter 兜底） */
export function getCachedPreblurredCover(
  coverBase64: string,
  preset: BlurBackgroundPreset,
  options?: PreblurOptions
): string | null {
  const resolved = resolvePreblurOptions(options)
  return preblurCache.get(presetCacheKey(coverBase64, preset, resolved)) ?? null
}

function computeCoverCrop(
  naturalWidth: number,
  naturalHeight: number,
  targetAspect: number
): { sx: number; sy: number; sw: number; sh: number } {
  let sx = 0
  let sy = 0
  let sw = naturalWidth
  let sh = naturalHeight
  const srcAspect = naturalWidth / naturalHeight
  if (srcAspect > targetAspect) {
    sw = naturalHeight * targetAspect
    sx = (naturalWidth - sw) / 2
  } else if (srcAspect < targetAspect) {
    sh = naturalWidth / targetAspect
    sy = (naturalHeight - sh) / 2
  }
  return { sx, sy, sw, sh }
}

function legacyGrade(imageData: ImageData, saturation: number, brightness: number): void {
  const data = imageData.data
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255
    const g = data[i + 1] / 255
    const b = data[i + 2] / 255
    const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const nr = (gray + (r - gray) * saturation) * brightness
    const ng = (gray + (g - gray) * saturation) * brightness
    const nb = (gray + (b - gray) * saturation) * brightness
    data[i] = Math.max(0, Math.min(255, Math.round(nr * 255)))
    data[i + 1] = Math.max(0, Math.min(255, Math.round(ng * 255)))
    data[i + 2] = Math.max(0, Math.min(255, Math.round(nb * 255)))
  }
}

function renderLegacyPreblur(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  naturalWidth: number,
  naturalHeight: number,
  preset: BlurBackgroundPreset,
  options: ResolvedPreblurOptions
): void {
  const canvas = ctx.canvas
  // 不依赖 CanvasRenderingContext2D.filter（WebKit 部分版本上该路径走 CPU 高斯模糊，
  // 连续切歌时会造成主线程卡顿）：先把 16:9 封面降采样到 16×9 的极小画布，
  // 再高质量双线性放大回 192×108；等效约 60-70px 的屏幕级柔化，单次耗时不到 1ms。
  const SW = 16
  const SH = 9
  const small = document.createElement('canvas')
  small.width = SW
  small.height = SH
  const smallCtx = small.getContext('2d')
  if (!smallCtx) throw new Error('preblur small canvas unavailable')
  const { sx, sy, sw, sh } = computeCoverCrop(
    naturalWidth,
    naturalHeight,
    options.width / options.height
  )
  smallCtx.imageSmoothingEnabled = true
  smallCtx.imageSmoothingQuality = 'high'
  smallCtx.drawImage(img, sx, sy, sw, sh, 0, 0, SW, SH)

  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(small, 0, 0, SW, SH, 0, 0, options.width, options.height)

  // 饱和度 / 亮度在 192×108 像素上直接算，等价于原 ctx.filter 的 saturate/brightness。
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  legacyGrade(imageData, preset.saturation, preset.brightness)
  ctx.putImageData(imageData, 0, 0)
}

function hashUnit(x: number, y: number, channel: number, seed: number): number {
  let n =
    Math.imul(x + 374761393 + seed, 668265263) ^
    Math.imul(y + 1274126177 + seed * 31, 2246822519) ^
    Math.imul(channel + 1, 3266489917)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  n ^= n >>> 16
  return (n >>> 0) / 4294967296
}

function blurHorizontal(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number
): void {
  const windowSize = radius * 2 + 1
  const inv = 1 / windowSize
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 3
    let s0 = 0
    let s1 = 0
    let s2 = 0
    for (let k = -radius; k <= radius; k += 1) {
      const cx = Math.max(0, Math.min(width - 1, k))
      const idx = row + cx * 3
      s0 += src[idx]
      s1 += src[idx + 1]
      s2 += src[idx + 2]
    }
    for (let x = 0; x < width; x += 1) {
      const out = row + x * 3
      dst[out] = s0 * inv
      dst[out + 1] = s1 * inv
      dst[out + 2] = s2 * inv
      const removeX = Math.max(0, Math.min(width - 1, x - radius))
      const addX = Math.max(0, Math.min(width - 1, x + radius + 1))
      const removeIdx = row + removeX * 3
      const addIdx = row + addX * 3
      s0 += src[addIdx] - src[removeIdx]
      s1 += src[addIdx + 1] - src[removeIdx + 1]
      s2 += src[addIdx + 2] - src[removeIdx + 2]
    }
  }
}

function blurVertical(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number
): void {
  const windowSize = radius * 2 + 1
  const inv = 1 / windowSize
  const rowStride = width * 3
  for (let x = 0; x < width; x += 1) {
    let s0 = 0
    let s1 = 0
    let s2 = 0
    const col = x * 3
    for (let k = -radius; k <= radius; k += 1) {
      const cy = Math.max(0, Math.min(height - 1, k))
      const idx = cy * rowStride + col
      s0 += src[idx]
      s1 += src[idx + 1]
      s2 += src[idx + 2]
    }
    for (let y = 0; y < height; y += 1) {
      const out = y * rowStride + col
      dst[out] = s0 * inv
      dst[out + 1] = s1 * inv
      dst[out + 2] = s2 * inv
      const removeY = Math.max(0, Math.min(height - 1, y - radius))
      const addY = Math.max(0, Math.min(height - 1, y + radius + 1))
      const removeIdx = removeY * rowStride + col
      const addIdx = addY * rowStride + col
      s0 += src[addIdx] - src[removeIdx]
      s1 += src[addIdx + 1] - src[removeIdx + 1]
      s2 += src[addIdx + 2] - src[removeIdx + 2]
    }
  }
}

/**
 * 对 RGB 浮点像素做可分离盒式模糊（多 pass 近似高斯）。
 * 输入为归一化 0..1 的 RGB 连续数组（长度 = width × height × 3）；边缘按复制延拓。
 */
export function boxBlurRgb(
  source: Float32Array,
  width: number,
  height: number,
  radius: number,
  passes = 3
): Float32Array {
  const r = Math.max(0, Math.floor(radius))
  if (r === 0 || passes <= 0) return new Float32Array(source)
  const a = new Float32Array(source)
  const b = new Float32Array(source.length)
  for (let pass = 0; pass < passes; pass += 1) {
    blurHorizontal(a, b, width, height, r)
    blurVertical(b, a, width, height, r)
  }
  return a
}

function renderSmoothPreblur(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  naturalWidth: number,
  naturalHeight: number,
  preset: BlurBackgroundPreset,
  options: ResolvedPreblurOptions
): void {
  const W = options.width
  const H = options.height
  const { sx, sy, sw, sh } = computeCoverCrop(naturalWidth, naturalHeight, W / H)

  // 先用 1/4 尺寸做一次高质量降采样（保留油画封面的大色块，又过滤掉细笔触），
  // 再放到输出尺寸做可分离盒式模糊；不再经过 16×9 的极低分辨率中间层和 JPEG。
  const smallW = Math.max(8, Math.round(W / 4))
  const smallH = Math.max(8, Math.round(H / 4))
  const small = document.createElement('canvas')
  small.width = smallW
  small.height = smallH
  const smallCtx = small.getContext('2d')
  if (!smallCtx) throw new Error('preblur small canvas unavailable')
  smallCtx.imageSmoothingEnabled = true
  smallCtx.imageSmoothingQuality = 'high'
  smallCtx.drawImage(img, sx, sy, sw, sh, 0, 0, smallW, smallH)

  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(small, 0, 0, smallW, smallH, 0, 0, W, H)

  const imageData = ctx.getImageData(0, 0, W, H)
  const data = imageData.data
  const rgb = new Float32Array(W * H * 3)
  for (let i = 0; i < W * H; i += 1) {
    rgb[i * 3] = data[i * 4] / 255
    rgb[i * 3 + 1] = data[i * 4 + 1] / 255
    rgb[i * 3 + 2] = data[i * 4 + 2] / 255
  }
  const blurred = boxBlurRgb(rgb, W, H, options.blurRadius)
  const sat = preset.saturation
  const bri = preset.brightness
  const dither = options.dither
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const p = y * W + x
      const r = blurred[p * 3]
      const g = blurred[p * 3 + 1]
      const b = blurred[p * 3 + 2]
      const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
      const channels = [
        (gray + (r - gray) * sat) * bri,
        (gray + (g - gray) * sat) * bri,
        (gray + (b - gray) * sat) * bri,
      ]
      for (let c = 0; c < 3; c += 1) {
        const value = Math.max(0, Math.min(1, channels[c])) * 255
        const noise = dither ? (hashUnit(x, y, c, 11) + hashUnit(x, y, c, 97) - 1) * 0.85 : 0
        data[p * 4 + c] = Math.max(0, Math.min(255, Math.round(value + noise)))
      }
      data[p * 4 + 3] = 255
    }
  }
  ctx.putImageData(imageData, 0, 0)
}

export function preblurCover(
  coverBase64: string,
  preset: BlurBackgroundPreset,
  options?: PreblurOptions
): Promise<string | null> {
  const resolved = resolvePreblurOptions(options)
  const key = presetCacheKey(coverBase64, preset, resolved)
  const cached = preblurCache.get(key)
  if (cached) return Promise.resolve(cached)
  const inflight = preblurInflight.get(key)
  if (inflight) return inflight

  const task = decodeCoverImage(coverBase64)
    .then((img) => {
      if (!img) return null
      try {
        const canvas = document.createElement('canvas')
        canvas.width = resolved.width
        canvas.height = resolved.height
        const ctx = canvas.getContext('2d')
        if (!ctx) return null
        const naturalWidth = img.naturalWidth || img.width
        const naturalHeight = img.naturalHeight || img.height
        if (!naturalWidth || !naturalHeight) return null

        if (resolved.mode === 'smooth') {
          renderSmoothPreblur(ctx, img, naturalWidth, naturalHeight, preset, resolved)
        } else {
          renderLegacyPreblur(ctx, img, naturalWidth, naturalHeight, preset, resolved)
        }
        return resolved.format === 'png'
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', 0.84)
      } catch {
        return null
      }
    })
    .then((url) => {
      if (url) preblurCache.set(key, url)
      preblurInflight.delete(key)
      return url
    })

  preblurInflight.set(key, task)
  return task
}
