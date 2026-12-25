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
 */
export const PREBLUR_WIDTH = 192
export const PREBLUR_HEIGHT = 108

const preblurCache = new LRUCache<string, string>({ max: 30 })
const preblurInflight = new Map<string, Promise<string | null>>()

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

  const task = decodeCoverImage(coverBase64)
    .then((img) => {
      if (!img) return null
      try {
        const canvas = document.createElement('canvas')
        canvas.width = PREBLUR_WIDTH
        canvas.height = PREBLUR_HEIGHT
        const ctx = canvas.getContext('2d')
        if (!ctx) return null
        const naturalWidth = img.naturalWidth || img.width
        const naturalHeight = img.naturalHeight || img.height
        if (!naturalWidth || !naturalHeight) return null

        // 不依赖 CanvasRenderingContext2D.filter（WebKit 部分版本上该路径走 CPU 高斯模糊，
        // 连续切歌时会造成主线程卡顿）：先把 16:9 封面降采样到 16×9 的极小画布，
        // 再高质量双线性放大回 192×108；等效约 60-70px 的屏幕级柔化，单次耗时不到 1ms。
        const SW = 16
        const SH = 9
        const small = document.createElement('canvas')
        small.width = SW
        small.height = SH
        const smallCtx = small.getContext('2d')
        if (!smallCtx) return null
        const targetAspect = PREBLUR_WIDTH / PREBLUR_HEIGHT
        const srcAspect = naturalWidth / naturalHeight
        let sx = 0
        let sy = 0
        let sw = naturalWidth
        let sh = naturalHeight
        if (srcAspect > targetAspect) {
          sw = naturalHeight * targetAspect
          sx = (naturalWidth - sw) / 2
        } else if (srcAspect < targetAspect) {
          sh = naturalWidth / targetAspect
          sy = (naturalHeight - sh) / 2
        }
        smallCtx.imageSmoothingEnabled = true
        smallCtx.imageSmoothingQuality = 'high'
        smallCtx.drawImage(img, sx, sy, sw, sh, 0, 0, SW, SH)

        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(small, 0, 0, SW, SH, 0, 0, PREBLUR_WIDTH, PREBLUR_HEIGHT)

        // 饱和度 / 亮度在 192×108 像素上直接算，等价于原 ctx.filter 的 saturate/brightness。
        const imageData = ctx.getImageData(0, 0, PREBLUR_WIDTH, PREBLUR_HEIGHT)
        const data = imageData.data
        const sat = preset.saturation
        const bri = preset.brightness
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i] / 255
          const g = data[i + 1] / 255
          const b = data[i + 2] / 255
          const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
          const nr = (gray + (r - gray) * sat) * bri
          const ng = (gray + (g - gray) * sat) * bri
          const nb = (gray + (b - gray) * sat) * bri
          data[i] = Math.max(0, Math.min(255, Math.round(nr * 255)))
          data[i + 1] = Math.max(0, Math.min(255, Math.round(ng * 255)))
          data[i + 2] = Math.max(0, Math.min(255, Math.round(nb * 255)))
        }
        ctx.putImageData(imageData, 0, 0)
        return canvas.toDataURL('image/jpeg', 0.84)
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
