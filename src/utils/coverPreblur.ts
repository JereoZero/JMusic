import { LRUCache } from 'lru-cache'
import type { BlurBackgroundPreset } from './mainBackground'

/**
 * 主界面「模糊」背景的预模糊小图。
 *
 * 原实现把 512px 封面放大到整窗后在 GPU 上做 92–112px 的全屏 CSS blur，并在切歌 /
 * 换档时对该 filter 做 360ms 过渡，是主界面最大的持续合成开销。这里先在 192×108
 * 的离屏 Canvas 上把模糊、饱和度和亮度一次性烘焙成小 JPEG（约十几 KB），
 * 前端只负责廉价放大 + 叠遮罩，不再对整屏做逐帧高斯模糊。
 */
export const PREBLUR_WIDTH = 192
export const PREBLUR_HEIGHT = 108

/** 约等于常见主内容区宽度（1100px）：把屏幕级 blur 半径换算成小画布像素 */
const REFERENCE_SCREEN_WIDTH = 1100

const preblurCache = new LRUCache<string, string>({ max: 10 })
const preblurInflight = new Map<string, Promise<string | null>>()

function coverIdentity(coverBase64: string): string {
  // 避免把整段 base64 当作 key；首尾片段 + 长度足以区分不同封面
  return `${coverBase64.length}:${coverBase64.slice(0, 32)}:${coverBase64.slice(-32)}`
}

function presetCacheKey(coverBase64: string, preset: BlurBackgroundPreset): string {
  return [
    coverIdentity(coverBase64),
    preset.blur,
    preset.scale,
    preset.saturation,
    preset.brightness,
  ].join(':')
}

/** 读取已生成好的预模糊图；未命中时返回 null（调用方继续使用 CSS filter 兜底） */
export function getCachedPreblurredCover(
  coverBase64: string,
  preset: BlurBackgroundPreset
): string | null {
  return preblurCache.get(presetCacheKey(coverBase64, preset)) ?? null
}

export function preblurCover(
  coverBase64: string,
  preset: BlurBackgroundPreset
): Promise<string | null> {
  const key = presetCacheKey(coverBase64, preset)
  const cached = preblurCache.get(key)
  if (cached) return Promise.resolve(cached)
  const inflight = preblurInflight.get(key)
  if (inflight) return inflight

  const task = new Promise<string | null>((resolve) => {
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      resolve(null)
      return
    }
    const img = new Image()
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = PREBLUR_WIDTH
        canvas.height = PREBLUR_HEIGHT
        const ctx = canvas.getContext('2d')
        // WebKit / Chromium 支持 ctx.filter；不支持或离屏画布不可用时回退到 CSS filter
        if (
          !ctx ||
          typeof (ctx as CanvasRenderingContext2D & { filter?: unknown }).filter !== 'string'
        ) {
          resolve(null)
          return
        }
        const naturalWidth = img.naturalWidth || img.width
        const naturalHeight = img.naturalHeight || img.height
        if (!naturalWidth || !naturalHeight) {
          resolve(null)
          return
        }
        // 把屏幕级 blur 换算到小画布：模糊在放大到整窗后近似还原为原来的视觉半径
        const blurPx = Math.max(
          4,
          (preset.blur * preset.scale * PREBLUR_WIDTH) / REFERENCE_SCREEN_WIDTH
        )
        ctx.filter = `blur(${blurPx.toFixed(2)}px) saturate(${preset.saturation}) brightness(${preset.brightness})`
        // 放大并居中裁剪（cover 语义），再额外 overscan 一圈，避免模糊采样到画布透明边缘
        const drawScale =
          Math.max(PREBLUR_WIDTH / naturalWidth, PREBLUR_HEIGHT / naturalHeight) * 2.4
        const drawWidth = naturalWidth * drawScale
        const drawHeight = naturalHeight * drawScale
        ctx.drawImage(
          img,
          (PREBLUR_WIDTH - drawWidth) / 2,
          (PREBLUR_HEIGHT - drawHeight) / 2,
          drawWidth,
          drawHeight
        )
        resolve(canvas.toDataURL('image/jpeg', 0.84))
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = `data:image/jpeg;base64,${coverBase64}`
  }).then((url) => {
    if (url) preblurCache.set(key, url)
    preblurInflight.delete(key)
    return url
  })

  preblurInflight.set(key, task)
  return task
}
