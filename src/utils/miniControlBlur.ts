import { LRUCache } from 'lru-cache'

/**
 * mini 模式悬停控制按钮（暂停 / 返回正常模式）的「后台预模糊」封面。
 *
 * 之前按钮用 backdrop-filter 时，WebKit 会在第一次 hover 才读取背景并做高斯模糊，
 * 鼠标移上去会先黑再灰地闪一下；完全去掉模糊又丢了毛玻璃质感。
 * 这里改为在 mini 封面就绪后立即用离屏 Canvas 把模糊后的封面一次性烘焙成小图，
 * hover 时只显示这张图（按按钮位置做径向蒙版）并做 opacity 过渡：
 * 模糊在鼠标靠近前就算好，交互时不再触发 backdrop-filter，也不会闪。
 *
 * macOS 的 WKWebView 不支持 CanvasRenderingContext2D.filter（Windows 的 Chromium 支持），
 * 所以没有原生 filter 时改用纯 JS 的高斯模糊 + 降采样预模糊，保证两端的暂停 / 返回按钮
 * 呈现同一套毛玻璃质感。
 */
const BLUR_CANVAS_SIZE = 360
const BLUR_FILTER = 'blur(14px) saturate(1.7) brightness(1.02) contrast(1.06)'
const BLUR_SIGMA = 14
const BLUR_SATURATE = 1.7
const BLUR_BRIGHTNESS = 1.02
const BLUR_CONTRAST = 1.06
/** 软件模糊在低分辨率上做高斯卷积，再分两级放大到 360，足够按钮圆形区域使用且开销很小 */
const FALLBACK_SAMPLE_SIZE = 96

const cache = new LRUCache<string, string>({ max: 6 })
const inflight = new Map<string, Promise<string | null>>()

type FilterableCanvasContext = CanvasRenderingContext2D & { filter?: unknown }

let nativeCanvasFilterSupport: boolean | null = null

/** 真实执行一次 3×1 像素的模糊测试：有些 WebView 有 filter 属性但不生效，只看属性不可靠 */
function supportsNativeCanvasFilter(): boolean {
  if (nativeCanvasFilterSupport !== null) return nativeCanvasFilterSupport
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 3
    canvas.height = 1
    const ctx = canvas.getContext('2d') as FilterableCanvasContext | null
    if (!ctx || typeof ctx.filter !== 'string') {
      nativeCanvasFilterSupport = false
      return false
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 3, 1)
    ctx.filter = 'blur(1px)'
    ctx.fillStyle = '#000000'
    ctx.fillRect(1, 0, 1, 1)
    nativeCanvasFilterSupport = ctx.getImageData(0, 0, 1, 1).data[0] < 250
  } catch {
    nativeCanvasFilterSupport = false
  }
  return nativeCanvasFilterSupport
}

function buildGaussianKernel(sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(sigma * 2.5))
  const kernel = new Float32Array(radius * 2 + 1)
  let sum = 0
  for (let i = -radius; i <= radius; i++) {
    const value = Math.exp(-(i * i) / (2 * sigma * sigma))
    kernel[i + radius] = value
    sum += value
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum
  return kernel
}

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

/**
 * 对低分辨率封面做可分离高斯模糊，并按原 BLUR_FILTER 的顺序叠加
 * saturate / brightness / contrast，结果写回 ImageData。
 */
function blurAndGradeInPlace(image: ImageData, sigma: number): void {
  const width = image.width
  const height = image.height
  const data = image.data
  const kernel = buildGaussianKernel(sigma)
  const radius = (kernel.length - 1) / 2
  const temp = new Float32Array(width * height * 3)
  const out = new Float32Array(width * height * 3)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const base = (y * width + x) * 3
      for (let c = 0; c < 3; c++) {
        let acc = 0
        for (let k = -radius; k <= radius; k++) {
          const sx = Math.max(0, Math.min(width - 1, x + k))
          acc += data[(y * width + sx) * 4 + c] * kernel[k + radius]
        }
        temp[base + c] = acc
      }
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const base = (y * width + x) * 3
      for (let c = 0; c < 3; c++) {
        let acc = 0
        for (let k = -radius; k <= radius; k++) {
          const sy = Math.max(0, Math.min(height - 1, y + k))
          acc += temp[(sy * width + x) * 3 + c] * kernel[k + radius]
        }
        out[base + c] = acc
      }
    }
  }

  for (let i = 0; i < width * height; i++) {
    let r = out[i * 3]
    let g = out[i * 3 + 1]
    let b = out[i * 3 + 2]
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    r = (lum + (r - lum) * BLUR_SATURATE) * BLUR_BRIGHTNESS
    g = (lum + (g - lum) * BLUR_SATURATE) * BLUR_BRIGHTNESS
    b = (lum + (b - lum) * BLUR_SATURATE) * BLUR_BRIGHTNESS
    data[i * 4] = clampChannel((r - 127.5) * BLUR_CONTRAST + 127.5)
    data[i * 4 + 1] = clampChannel((g - 127.5) * BLUR_CONTRAST + 127.5)
    data[i * 4 + 2] = clampChannel((b - 127.5) * BLUR_CONTRAST + 127.5)
    data[i * 4 + 3] = 255
  }
}

/** 无 Canvas filter 时的软件预模糊：低分辨率高斯模糊后分两级平滑放大到 360×360 */
function renderSoftwareBlur(
  img: HTMLImageElement,
  naturalWidth: number,
  naturalHeight: number
): string | null {
  try {
    const size = FALLBACK_SAMPLE_SIZE
    const sample = document.createElement('canvas')
    sample.width = size
    sample.height = size
    const sampleCtx = sample.getContext('2d')
    if (!sampleCtx) return null

    // 与 mini 专辑框一致：正方形 object-cover 居中裁剪
    const side = Math.min(naturalWidth, naturalHeight)
    const sx = (naturalWidth - side) / 2
    const sy = (naturalHeight - side) / 2
    sampleCtx.imageSmoothingEnabled = true
    sampleCtx.imageSmoothingQuality = 'high'
    sampleCtx.drawImage(img, sx, sy, side, side, 0, 0, size, size)

    const pixels = sampleCtx.getImageData(0, 0, size, size)
    blurAndGradeInPlace(pixels, BLUR_SIGMA * (size / BLUR_CANVAS_SIZE))
    sampleCtx.putImageData(pixels, 0, 0)

    const midSize = BLUR_CANVAS_SIZE / 2
    const mid = document.createElement('canvas')
    mid.width = midSize
    mid.height = midSize
    const midCtx = mid.getContext('2d')
    if (!midCtx) return null
    midCtx.imageSmoothingEnabled = true
    midCtx.imageSmoothingQuality = 'high'
    midCtx.drawImage(sample, 0, 0, size, size, 0, 0, midSize, midSize)

    const output = document.createElement('canvas')
    output.width = BLUR_CANVAS_SIZE
    output.height = BLUR_CANVAS_SIZE
    const outputCtx = output.getContext('2d')
    if (!outputCtx) return null
    outputCtx.imageSmoothingEnabled = true
    outputCtx.imageSmoothingQuality = 'high'
    outputCtx.drawImage(mid, 0, 0, midSize, midSize, 0, 0, BLUR_CANVAS_SIZE, BLUR_CANVAS_SIZE)

    return output.toDataURL('image/jpeg', 0.78)
  } catch {
    return null
  }
}

function coverIdentity(coverBase64: string): string {
  return `${coverBase64.length}:${coverBase64.slice(0, 32)}:${coverBase64.slice(-32)}`
}

export function getCachedMiniControlBlur(coverBase64: string): string | null {
  return cache.get(coverIdentity(coverBase64)) ?? null
}

export function preblurMiniControlCover(coverBase64: string): Promise<string | null> {
  const key = coverIdentity(coverBase64)
  const cached = cache.get(key)
  if (cached) return Promise.resolve(cached)
  const existing = inflight.get(key)
  if (existing) return existing

  const task = new Promise<string | null>((resolve) => {
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      resolve(null)
      return
    }
    const img = new Image()
    img.onload = () => {
      try {
        const naturalWidth = img.naturalWidth || img.width
        const naturalHeight = img.naturalHeight || img.height
        if (!naturalWidth || !naturalHeight) {
          resolve(null)
          return
        }

        if (!supportsNativeCanvasFilter()) {
          resolve(renderSoftwareBlur(img, naturalWidth, naturalHeight))
          return
        }

        const canvas = document.createElement('canvas')
        canvas.width = BLUR_CANVAS_SIZE
        canvas.height = BLUR_CANVAS_SIZE
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(null)
          return
        }
        // 与 mini 专辑框一致：正方形 object-cover 居中裁剪，蒙版只落在按钮圆形范围内，
        // 离画布边缘还有足够留白，模糊采样不会露出透明边缘。
        const scale = Math.max(BLUR_CANVAS_SIZE / naturalWidth, BLUR_CANVAS_SIZE / naturalHeight)
        const drawWidth = naturalWidth * scale
        const drawHeight = naturalHeight * scale
        ;(ctx as FilterableCanvasContext).filter = BLUR_FILTER
        ctx.drawImage(
          img,
          (BLUR_CANVAS_SIZE - drawWidth) / 2,
          (BLUR_CANVAS_SIZE - drawHeight) / 2,
          drawWidth,
          drawHeight
        )
        resolve(canvas.toDataURL('image/jpeg', 0.78))
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = `data:image/jpeg;base64,${coverBase64}`
  }).then((url) => {
    if (url) cache.set(key, url)
    inflight.delete(key)
    return url
  })

  inflight.set(key, task)
  return task
}
