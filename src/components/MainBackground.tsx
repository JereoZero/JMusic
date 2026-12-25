import { useEffect, useState } from 'react'
import { useCoverStore } from '../stores/coverStore'
import { useBackgroundStore } from '../stores/backgroundStore'
import {
  buildGradientBackground,
  buildPlaneBackgroundColor,
  PLANE2_TOP_RIGHT_SHADE,
  getBlurPreset,
  getMainBackgroundKind,
  NO_COVER_BACKGROUND_ACCENT,
  type MainBackgroundMode,
} from '../utils/mainBackground'
import { isLowPerformanceDevice } from '../utils/performance'
import { getCachedPreblurredCover, preblurCover } from '../utils/coverPreblur'
import { coverDataUrl } from '../utils/coverImage'

interface MainBackgroundProps {
  /** 当前专辑推导出的深色底色（无封面时由 root CSS 变量兜底） */
  baseColor: string
}

function BlurArtLayer({
  mode,
  baseColor,
  accent,
}: {
  mode: MainBackgroundMode
  baseColor: string
  accent: string
}) {
  // 封面统一走 coverStore（512px 高清优先，未就绪时回退 200px），不再重复订阅 useSongCover
  const cover = useCoverStore((s) => s.xlargeCover ?? s.cover)
  const lowPerformance = isLowPerformanceDevice()
  const preset = getBlurPreset(mode, lowPerformance)
  const [preblurUrl, setPreblurUrl] = useState<string | null>(() =>
    cover && preset ? getCachedPreblurredCover(cover, preset) : null
  )

  useEffect(() => {
    if (!cover || !preset) {
      setPreblurUrl(null)
      return
    }
    const cached = getCachedPreblurredCover(cover, preset)
    if (cached) {
      setPreblurUrl(cached)
      return
    }
    let cancelled = false
    void preblurCover(cover, preset).then((url) => {
      if (!cancelled) setPreblurUrl(url)
    })
    return () => {
      cancelled = true
    }
    // preset 由固定常量表生成，用原始字段作为依赖避免对象引用变化反复触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cover, preset?.blur, preset?.scale, preset?.saturation, preset?.brightness])

  if (!preset) return null

  if (!cover) {
    return (
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            buildGradientBackground(accent, baseColor, 'gradient-2') ??
            `linear-gradient(135deg, ${baseColor}, var(--surface-2))`,
        }}
      />
    )
  }

  return (
    <div className="absolute inset-0 overflow-hidden">
      {preblurUrl ? (
        <div
          data-background-preblurred
          data-background-art
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: `url(${preblurUrl})`,
            transform: `scale(${preset.scale})`,
            transformOrigin: 'center',
            transition: lowPerformance ? 'none' : 'transform 360ms ease',
          }}
        />
      ) : (
        <div
          data-background-art
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: `url(${coverDataUrl(cover) ?? ''})`,
            filter: `blur(${preset.blur}px) saturate(${preset.saturation}) brightness(${preset.brightness})`,
            transform: `scale(${preset.scale})`,
            transformOrigin: 'center',
            transition: lowPerformance ? 'none' : 'filter 360ms ease, transform 360ms ease',
          }}
        />
      )}
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: `color-mix(in srgb, ${baseColor} ${preset.tint}%, transparent)`,
          backgroundImage: `linear-gradient(180deg, rgba(6, 8, 12, ${preset.overlayTop}) 0%, rgba(6, 8, 12, ${preset.overlayBottom}) 100%)`,
        }}
      />
    </div>
  )
}

/**
 * 主界面内容区背景（6 档主题）：
 * - plane-1 / plane-2：专辑色调纯色底，平面 2 混入少量强调色并整体提亮
 * - gradient-1 / gradient-2：专辑色左上暗 → 右下亮的对角渐变
 * - blur-1 / blur-2：放大 + 模糊当前专辑封面（xlarge），叠深色遮罩保证文字可读
 */
export default function MainBackground({ baseColor }: MainBackgroundProps) {
  const mode = useBackgroundStore((s) => s.mode)
  const coverAccent = useCoverStore((s) => s.colors.accent)
  // 没有专辑封面（取不到封面色）时回退默认主题色 1 的 Logo 蓝
  const accent = coverAccent ?? NO_COVER_BACKGROUND_ACCENT
  const kind = getMainBackgroundKind(mode)
  const planeColor =
    kind === 'plane' ? buildPlaneBackgroundColor(accent, baseColor, mode) : undefined

  return (
    <div
      aria-hidden="true"
      data-main-background-kind={kind}
      className="main-background pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={{
          backgroundColor: baseColor,
          transitionTimingFunction: 'cubic-bezier(0.33, 0, 0.67, 1)',
        }}
      />
      {kind === 'plane' && planeColor && (
        <div
          key={mode}
          data-background-mode={mode}
          className="main-bg-layer-enter absolute inset-0"
          style={{
            backgroundColor: planeColor,
            backgroundImage: mode === 'plane-2' ? PLANE2_TOP_RIGHT_SHADE : undefined,
          }}
        />
      )}
      {kind === 'gradient' && (
        <div
          key={mode}
          data-background-mode={mode}
          className="main-bg-layer-enter absolute inset-0"
          style={{ backgroundImage: buildGradientBackground(accent, baseColor, mode) }}
        />
      )}
      {kind === 'blur' && (
        <div
          key={mode}
          data-background-mode={mode}
          className="main-bg-layer-enter absolute inset-0"
        >
          <BlurArtLayer mode={mode} baseColor={baseColor} accent={accent} />
        </div>
      )}
    </div>
  )
}
