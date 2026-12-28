import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { colord } from 'colord'
import { useReducedMotionPreference } from '../../../hooks/useAccessibilityPreferences'
import { cn } from '../../../utils/cn'
import { getCachedPreblurredCover, preblurCover } from '../../../utils/coverPreblur'
import type { BlurBackgroundPreset } from '../../../utils/mainBackground'

/** 背景场景交叉淡化时长；与 apple-css.css 中的 lyrics-apple-backdrop-scene-in 保持一致 */
export const BACKDROP_FADE_MS = 1000
const BACKDROP_FADE_CLEANUP_MS = BACKDROP_FADE_MS + 80

/**
 * 背景封面先离屏烘焙成 192×108 小图再放大，不再对整屏原图做 150px CSS blur：
 * Chromium/WebView2 会把大面积 blur 分块光栅化，封面色彩平滑时块边缘会露出横/竖拼接缝。
 * 参数与原先 CSS 的 blur(150px) saturate(1.75) brightness(0.92) 对齐。
 */
export const APPLE_BACKDROP_PREBLUR_PRESET: BlurBackgroundPreset = {
  scale: 1.28,
  blur: 150,
  saturation: 1.75,
  brightness: 0.92,
  overlayTop: 0,
  overlayBottom: 0,
  tint: 0,
}

interface AppleBackdropWash {
  primary: string
  secondary: string
  deep: string
}

interface AppleBackdropProps {
  coverSrc: string | null
  coverWash: AppleBackdropWash
  panelColor: string
}

interface BackdropScene {
  id: number
  coverSrc: string | null
  washImage: string
  primary: string
  secondary: string
  /** 新场景入场时置为 true 并终身保留：后续新场景入栈时，上一幕不能因失去 is-entering 而瞬间跳到 opacity:1 */
  entering: boolean
}

/**
 * Apple 全屏歌词 6/7 共用的流体背景。
 *
 * 切歌时封面模糊底图、专辑色渐变 wash 与两团流体色会同时变化；以前直接原地替换，
 * 不仅三部分颜色硬切，而且背景封面自身的 28s 呼吸动画会覆盖 CrossfadeImage 的淡入动画，
 * 导致新图瞬间替换旧图。这里以「整幕背景」为单位保留旧场景并在上层淡入新场景，
 * 让封面、色彩与色团作为同一束氛围光连续过渡；减少动态效果时直接替换。
 */
export default function AppleBackdrop({ coverSrc, coverWash, panelColor }: AppleBackdropProps) {
  const reducedMotion = useReducedMotionPreference()
  const washImage = useMemo(
    () =>
      `radial-gradient(72% 82% at 16% 28%, ${coverWash.primary} 0%, transparent 64%), radial-gradient(64% 72% at 84% 74%, ${coverWash.secondary} 0%, transparent 68%), linear-gradient(118deg, ${coverWash.deep} 0%, transparent 46%, ${colord(panelColor).alpha(0.42).toRgbString()} 100%)`,
    [coverWash.primary, coverWash.secondary, coverWash.deep, panelColor]
  )
  const [scenes, setScenes] = useState<BackdropScene[]>(() => [
    {
      id: 0,
      coverSrc,
      washImage,
      primary: coverWash.primary,
      secondary: coverWash.secondary,
      entering: false,
    },
  ])
  const nextIdRef = useRef(1)

  useLayoutEffect(() => {
    setScenes((prev) => {
      const active = prev[prev.length - 1]
      if (
        active &&
        active.coverSrc === coverSrc &&
        active.washImage === washImage &&
        active.primary === coverWash.primary &&
        active.secondary === coverWash.secondary
      ) {
        return prev
      }
      const next: BackdropScene = {
        id: nextIdRef.current++,
        coverSrc,
        washImage,
        primary: coverWash.primary,
        secondary: coverWash.secondary,
        entering: !reducedMotion,
      }
      if (reducedMotion) return [next]
      // 切歌时封面与配色可能分多步到达（标题 / 封面 / 色彩 / panelColor 各自更新）：
      // 在最后一次更新后的 1.08s 清理定时器触发前保留全部场景，保证最底层始终有一幕完全不透明；
      // 如果按固定层数提前丢掉最旧场景，而新场景刚开始淡入，就会露出深色底造成暗闪
      return [...prev, next]
    })
  }, [coverSrc, washImage, coverWash.primary, coverWash.secondary, reducedMotion])

  useEffect(() => {
    if (!reducedMotion) return
    setScenes((prev) =>
      prev.length <= 1 && !prev[0]?.entering
        ? prev
        : prev.slice(-1).map((scene) => ({ ...scene, entering: false }))
    )
  }, [reducedMotion])

  useEffect(() => {
    if (scenes.length <= 1) return
    const timer = window.setTimeout(() => {
      setScenes((prev) => prev.slice(-1))
    }, BACKDROP_FADE_CLEANUP_MS)
    return () => window.clearTimeout(timer)
  }, [scenes])

  return (
    <div aria-hidden="true" className="lyrics-apple-backdrop">
      {scenes.map((scene) => {
        return (
          <div
            key={scene.id}
            className={cn(
              'lyrics-apple-backdrop-scene',
              scene.entering && 'is-entering'
            )}
          >
            <BackdropCoverImage coverSrc={scene.coverSrc} />
            <div
              className="lyrics-apple-backdrop-wash"
              style={{ backgroundImage: scene.washImage }}
            />
            <div
              className="lyrics-apple-backdrop-blob lyrics-apple-backdrop-blob-a"
              style={{ backgroundColor: scene.primary }}
            />
            <div
              className="lyrics-apple-backdrop-blob lyrics-apple-backdrop-blob-b"
              style={{ backgroundColor: scene.secondary }}
            />
          </div>
        )
      })}
      <div className="lyrics-apple-backdrop-vignette" />
    </div>
  )
}

/** 场景封面：读取缓存中的预模糊小图，未命中时异步生成；生成前先只显示 wash / 色团，不回退整屏 CSS blur */
function BackdropCoverImage({ coverSrc }: { coverSrc: string | null }) {
  const [blurUrl, setBlurUrl] = useState<string | null>(() =>
    coverSrc ? getCachedPreblurredCover(coverSrc, APPLE_BACKDROP_PREBLUR_PRESET) : null
  )

  useEffect(() => {
    if (!coverSrc) {
      setBlurUrl(null)
      return
    }
    const cached = getCachedPreblurredCover(coverSrc, APPLE_BACKDROP_PREBLUR_PRESET)
    if (cached) {
      setBlurUrl(cached)
      return
    }
    let cancelled = false
    setBlurUrl(null)
    void preblurCover(coverSrc, APPLE_BACKDROP_PREBLUR_PRESET).then((url) => {
      if (!cancelled) setBlurUrl(url)
    })
    return () => {
      cancelled = true
    }
  }, [coverSrc])

  if (!blurUrl) return null
  return (
    <img
      src={blurUrl}
      alt=""
      aria-hidden="true"
      draggable={false}
      data-lyrics-cover-art="image"
      data-backdrop-preblurred="true"
      className="lyrics-apple-backdrop-cover"
    />
  )
}
