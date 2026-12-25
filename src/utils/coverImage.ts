import { LRUCache } from 'lru-cache'

/**
 * 封面图片解码与 URL 拼装的共享基础层。
 *
 * 此前主背景预模糊（`coverPreblur`）、mini 按钮预模糊（`miniControlBlur`）、
 * 取色（`coverColors`）各自 `new Image()` 解码同一张 base64 封面，同一切歌批次
 * 内重复解码多次。这里统一：
 * - 同一 base64 并发解码只进行一次（in-flight 去重）；
 * - 已解码的 `HTMLImageElement` 小容量 LRU 复用，避免重复解码；
 * - 非浏览器 / jsdom 等缺少 `Image` 的环境安全降级为 `null`。
 */

/** 解码后封面内存复用上限：保留最近若干张已解码位图，避免长会话无限累积。 */
const DECODED_IMAGE_LIMIT = 8

const decodedImageCache = new LRUCache<string, HTMLImageElement>({ max: DECODED_IMAGE_LIMIT })
const inFlight = new Map<string, Promise<HTMLImageElement | null>>()

function isImageRuntimeAvailable(): boolean {
  return typeof document !== 'undefined' && typeof Image !== 'undefined'
}

/**
 * 封面缓存标识：直接使用完整 base64 作为键。
 * JPEG base64 的同尺寸封面首尾片段高度相似，旧实现「长度 + 首尾 32 字符」会碰撞并串图/串色；
 * 封面缓存条目数量很少（解码图 8、预模糊 10、mini 模糊与取色 30），完整字符串成本可接受。
 */
export function coverIdentity(coverBase64: string): string {
  return coverBase64
}

/**
 * 把后端返回的 JPEG base64 拼成可用于 `<img src>` / CSS `background-image` 的 data URL；
 * 空值（无封面 / 未加载）返回 `null`，调用方按占位图处理。
 */
export function coverDataUrl(coverBase64: string | null | undefined): string | null {
  if (!coverBase64) return null
  return `data:image/jpeg;base64,${coverBase64}`
}

/**
 * 解码一张封面（JPEG base64）。
 *
 * 同一 identity 的并发调用共享同一个 Promise；已解码结果按 [`DECODED_IMAGE_LIMIT`] 复用。
 * 解码失败 / 运行环境不支持时返回 `null`，调用方走原有降级路径。
 */
export function decodeCoverImage(coverBase64: string): Promise<HTMLImageElement | null> {
  if (!coverBase64) return Promise.resolve(null)
  const key = coverIdentity(coverBase64)

  const cached = decodedImageCache.get(key)
  if (cached) return Promise.resolve(cached)

  const pending = inFlight.get(key)
  if (pending) return pending

  const task = new Promise<HTMLImageElement | null>((resolve) => {
    if (!isImageRuntimeAvailable()) {
      resolve(null)
      return
    }
    const img = new Image()
    img.onload = () => {
      decodedImageCache.set(key, img)
      inFlight.delete(key)
      resolve(img)
    }
    img.onerror = () => {
      inFlight.delete(key)
      resolve(null)
    }
    img.crossOrigin = 'anonymous'
    img.src = `data:image/jpeg;base64,${coverBase64}`
  })

  inFlight.set(key, task)
  return task
}

/** 清空已解码图片缓存（测试 / 换曲库时使用）。 */
export function clearDecodedImageCache(): void {
  decodedImageCache.clear()
  inFlight.clear()
}
