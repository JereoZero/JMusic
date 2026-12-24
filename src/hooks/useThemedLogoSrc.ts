import { useEffect, useState } from 'react'
import { colord } from 'colord'
import { LRUCache } from 'lru-cache'

/** 256px 版本足够覆盖侧栏 48px 图标（含 2x / 3x Retina），避免每次解码 2000×2000 原图 */
const LOGO_SRC = '/logo-256.png'
const LOGO_MAX_SIZE = 256
/** 主题色自由选色可能连续产生很多颜色：只保留最近 8 个，避免 PNG data URL 无界占用内存 */
const themedLogoCache = new LRUCache<string, string>({ max: 8 })
const themedLogoInflight = new Map<string, Promise<string>>()

function loadThemedLogo(primaryColor: string): Promise<string> {
  const cached = themedLogoCache.get(primaryColor)
  if (cached) return Promise.resolve(cached)
  const inflight = themedLogoInflight.get(primaryColor)
  if (inflight) return inflight

  const task = new Promise<string>((resolve) => {
    const parsed = colord(primaryColor)
    if (!parsed.isValid() || typeof Image === 'undefined') {
      resolve(LOGO_SRC)
      return
    }
    const theme = parsed.toRgb()
    const img = new Image()
    img.onload = () => {
      try {
        const naturalWidth = img.naturalWidth || img.width
        const naturalHeight = img.naturalHeight || img.height
        const scale = Math.min(1, LOGO_MAX_SIZE / Math.max(naturalWidth, naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(naturalHeight * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(LOGO_SRC)
          return
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const data = image.data
        // 保留白色图形与透明区域，只把其余（主色蓝）像素换成当前主题色
        for (let i = 0; i < data.length; i += 4) {
          const alpha = data[i + 3]
          if (alpha === 0) continue
          const r = data[i]
          const g = data[i + 1]
          const b = data[i + 2]
          if (Math.min(r, g, b) >= 190) continue
          data[i] = theme.r
          data[i + 1] = theme.g
          data[i + 2] = theme.b
        }
        ctx.putImageData(image, 0, 0)
        resolve(canvas.toDataURL('image/png'))
      } catch {
        resolve(LOGO_SRC)
      }
    }
    img.onerror = () => resolve(LOGO_SRC)
    img.src = LOGO_SRC
  }).then((url) => {
    if (url !== LOGO_SRC) themedLogoCache.set(primaryColor, url)
    themedLogoInflight.delete(primaryColor)
    return url
  })

  themedLogoInflight.set(primaryColor, task)
  return task
}

/** 开启后把 Logo 非白色区域替换为主题色；默认关闭时继续使用原图 */
export function useThemedLogoSrc(primaryColor: string, enabled: boolean): string {
  const [src, setSrc] = useState(() =>
    enabled ? (themedLogoCache.get(primaryColor) ?? LOGO_SRC) : LOGO_SRC
  )

  useEffect(() => {
    if (!enabled) {
      setSrc(LOGO_SRC)
      return
    }
    const cached = themedLogoCache.get(primaryColor)
    if (cached) {
      setSrc(cached)
      return
    }
    let cancelled = false
    void loadThemedLogo(primaryColor).then((url) => {
      if (!cancelled) setSrc(url)
    })
    return () => {
      cancelled = true
    }
  }, [primaryColor, enabled])

  return src
}
