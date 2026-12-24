import { LRUCache } from 'lru-cache'

/**
 * mini 模式悬停控制按钮（暂停 / 返回正常模式）的「后台预模糊」封面。
 *
 * 之前按钮用 backdrop-filter 时，WebKit 会在第一次 hover 才读取背景并做高斯模糊，
 * 鼠标移上去会先黑再灰地闪一下；完全去掉模糊又丢了毛玻璃质感。
 * 这里改为在 mini 封面就绪后立即用离屏 Canvas 把模糊后的封面一次性烘焙成小图，
 * hover 时只显示这张图（按按钮位置做径向蒙版）并做 opacity 过渡：
 * 模糊在鼠标靠近前就算好，交互时不再触发 backdrop-filter，也不会闪。
 */
const BLUR_CANVAS_SIZE = 360
const BLUR_FILTER = 'blur(11px) saturate(1.62) brightness(1.04) contrast(1.03)'

const cache = new LRUCache<string, string>({ max: 6 })
const inflight = new Map<string, Promise<string | null>>()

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
        const canvas = document.createElement('canvas')
        canvas.width = BLUR_CANVAS_SIZE
        canvas.height = BLUR_CANVAS_SIZE
        const ctx = canvas.getContext('2d')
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
        // 与 mini 专辑框一致：正方形 object-cover 居中裁剪，蒙版只落在按钮圆形范围内，
        // 离画布边缘还有足够留白，模糊采样不会露出透明边缘。
        const scale = Math.max(BLUR_CANVAS_SIZE / naturalWidth, BLUR_CANVAS_SIZE / naturalHeight)
        const drawWidth = naturalWidth * scale
        const drawHeight = naturalHeight * scale
        ctx.filter = BLUR_FILTER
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
