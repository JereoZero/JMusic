import { useEffect, useState } from 'react'

const LOGO_SRC = '/logo-256.png'

let maskDataUrl: string | null = null
let maskPromise: Promise<string | null> | null = null

function loadLogoGlyphMask(): Promise<string | null> {
  if (maskDataUrl) return Promise.resolve(maskDataUrl)
  if (maskPromise) return maskPromise

  maskPromise = new Promise<string | null>((resolve) => {
    if (typeof Image === 'undefined' || typeof document === 'undefined') {
      resolve(null)
      return
    }
    const img = new Image()
    img.onload = () => {
      try {
        const naturalWidth = img.naturalWidth || img.width
        const naturalHeight = img.naturalHeight || img.height
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, naturalWidth)
        canvas.height = Math.max(1, naturalHeight)
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(null)
          return
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const data = image.data
        // 原图由「主色方块 + 白色图形」组成：只保留高亮白色像素作为 J 形遮罩，
        // 其余像素透明；Logo 底色改吃 --primary-color，和按钮 / 进度条共用同一条
        // 320ms HSL 主色过渡通道，切歌时颜色逐帧滑动而不是整张图硬切。
        for (let i = 0; i < data.length; i += 4) {
          const alpha = data[i + 3]
          const r = data[i]
          const g = data[i + 1]
          const b = data[i + 2]
          const isWhiteGlyph = alpha > 0 && Math.min(r, g, b) >= 190
          data[i] = 255
          data[i + 1] = 255
          data[i + 2] = 255
          data[i + 3] = isWhiteGlyph ? alpha : 0
        }
        ctx.putImageData(image, 0, 0)
        maskDataUrl = canvas.toDataURL('image/png')
        resolve(maskDataUrl)
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = LOGO_SRC
  }).then((url) => {
    if (!url) maskPromise = null
    return url
  })

  return maskPromise
}

/**
 * 生成供主题色 Logo 使用的白色 J 形遮罩（只生成一次并缓存）。
 * 遮罩叠加在 `background-color: var(--primary-color)` 的图片盒上，
 * 颜色由全局主色通道逐帧插值，不随 React 状态跳变。
 */
export function useThemedLogoMask(enabled: boolean): string | null {
  const [mask, setMask] = useState<string | null>(() => (enabled ? maskDataUrl : null))

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void loadLogoGlyphMask().then((url) => {
      if (!cancelled) setMask(url)
    })
    return () => {
      cancelled = true
    }
  }, [enabled])

  return enabled ? mask : null
}
