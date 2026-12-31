import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { colord } from 'colord'
import { useReducedMotionPreference } from '../../../../hooks/useAccessibilityPreferences'
import { cn } from '../../../../utils/cn'
import {
  getCachedPreblurredCover,
  preblurCover,
  type PreblurOptions,
} from '../../../../utils/coverPreblur'
import type { BlurBackgroundPreset } from '../../../../utils/mainBackground'
import { APPLE_BACKDROP_GRAIN_DATA_URL } from './appleBackdropGrain'

/** 背景场景交叉淡化时长；与 apple-css.css 中的 lyrics-apple-backdrop-scene-in 保持一致 */
const BACKDROP_FADE_MS = 1000
const BACKDROP_FADE_CLEANUP_MS = BACKDROP_FADE_MS + 80

/**
 * 背景封面先离屏烘焙成 256×144 模糊小图再放大，不再对整屏原图做 150px CSS blur：
 * Chromium/WebView2 会把大面积 blur 分块光栅化，封面色彩平滑时块边缘会露出横/竖拼接缝。
 * 参数与原先 CSS 的 blur(150px) saturate(1.75) brightness(0.92) 对齐；输出走 smooth
 * 档（可分离盒式模糊 + 抖动 + 无损 PNG），避免油画笔触封面放大后出现 JPEG / 低分辨率色带。
 */
const APPLE_BACKDROP_PREBLUR_PRESET: BlurBackgroundPreset = {
  scale: 1.28,
  blur: 150,
  saturation: 1.75,
  brightness: 0.92,
  overlayTop: 0,
  overlayBottom: 0,
  tint: 0,
}

const APPLE_BACKDROP_PREBLUR_OPTIONS: PreblurOptions = {
  mode: 'smooth',
  width: 256,
  height: 144,
  format: 'png',
  blurRadius: 15,
  dither: true,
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
  /** 仅切歌产生的新场景入场时为 true；同一首歌的颜色平滑帧只原地更新，不叠加新层 */
  entering: boolean
}

/**
 * Apple 全屏歌词 6/7 共用的流体背景。
 *
 * 切歌时以「整幕背景」为单位直接交叉淡化：底层保留当前稳定场景，上层只放最新目标场景；
 * 快速连续切歌会丢弃中间歌曲，避免逐首排队回放。同一首歌的颜色平滑（约 25fps）只原地
 * 更新当前场景的 wash / 色团，不再每帧追加一层全屏场景，避免 WebView2/Chromium 大面积
 * 合成层堆积导致的分块撕裂与性能塌陷。减少动态效果时直接替换。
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
      if (active && active.coverSrc === coverSrc) {
        // 同一首歌封面未变：颜色平滑帧只更新当前场景，保持场景 id 不变（不重挂载封面、不重启动画）
        return [
          ...prev.slice(0, -1),
          {
            ...active,
            washImage,
            primary: coverWash.primary,
            secondary: coverWash.secondary,
          },
        ]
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
      if (prev.length === 0) return [next]
      // 切回底层正在显示的旧歌时无需再叠一层，直接恢复为单场景并更新颜色
      const base = prev[0]
      if (base.coverSrc === coverSrc) {
        return [
          {
            ...base,
            washImage,
            primary: coverWash.primary,
            secondary: coverWash.secondary,
            entering: false,
          },
        ]
      }
      // 最多保留「稳定底层 + 最新目标层」：连续切歌丢弃中间场景，只做一次从旧到最终目标的淡入
      return [base, next]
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

  const sceneCount = scenes.length
  const topSceneId = scenes[scenes.length - 1]?.id
  useEffect(() => {
    if (sceneCount <= 1 || topSceneId === undefined) return
    const timer = window.setTimeout(() => {
      setScenes((prev) => prev.slice(-1))
    }, BACKDROP_FADE_CLEANUP_MS)
    return () => window.clearTimeout(timer)
  }, [sceneCount, topSceneId])

  return (
    <div aria-hidden="true" className="lyrics-apple-backdrop">
      {scenes.map((scene) => {
        return (
          <div
            key={scene.id}
            className={cn('lyrics-apple-backdrop-scene', scene.entering && 'is-entering')}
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
      <div
        className="lyrics-apple-backdrop-grain"
        style={{ backgroundImage: `url("${APPLE_BACKDROP_GRAIN_DATA_URL}")` }}
      />
    </div>
  )
}

/** 场景封面：读取缓存中的预模糊小图，未命中时异步生成；生成前先只显示 wash / 色团，不回退整屏 CSS blur */
function BackdropCoverImage({ coverSrc }: { coverSrc: string | null }) {
  const [blurUrl, setBlurUrl] = useState<string | null>(() =>
    coverSrc
      ? getCachedPreblurredCover(
          coverSrc,
          APPLE_BACKDROP_PREBLUR_PRESET,
          APPLE_BACKDROP_PREBLUR_OPTIONS
        )
      : null
  )

  useEffect(() => {
    if (!coverSrc) {
      setBlurUrl(null)
      return
    }
    const cached = getCachedPreblurredCover(
      coverSrc,
      APPLE_BACKDROP_PREBLUR_PRESET,
      APPLE_BACKDROP_PREBLUR_OPTIONS
    )
    if (cached) {
      setBlurUrl(cached)
      return
    }
    let cancelled = false
    setBlurUrl(null)
    void preblurCover(coverSrc, APPLE_BACKDROP_PREBLUR_PRESET, APPLE_BACKDROP_PREBLUR_OPTIONS).then(
      (url) => {
        if (!cancelled) setBlurUrl(url)
      }
    )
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
