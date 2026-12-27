import { useEffect, useRef, useState } from 'react'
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
import { prefersReducedMotion } from '../hooks/colorTransition'
import { useDisplayCoverColors } from '../hooks/useDisplayCoverColors'
import { getCachedPreblurredCover, preblurCover } from '../utils/coverPreblur'
import { coverDataUrl } from '../utils/coverImage'

interface MainBackgroundProps {
  /** 当前专辑推导出的深色底色（无封面时由 root CSS 变量兜底） */
  baseColor: string
}

const BLUR_CROSSFADE_MS = 320

interface ArtLayer {
  key: number
  url: string
  /** true 表示已烘焙的预模糊小图；false 表示尚未预模糊时的 CSS filter 兜底 */
  preblur: boolean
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
  // reduced-motion 与低性能一样跳过交叉淡入与滤镜过渡（系统级无障碍要求）
  const skipMotion = lowPerformance || prefersReducedMotion()
  const preset = getBlurPreset(mode, lowPerformance)

  const [active, setActive] = useState<ArtLayer | null>(() => {
    if (!cover || !preset) return null
    const cached = getCachedPreblurredCover(cover, preset)
    if (cached) return { key: 0, url: cached, preblur: true }
    const raw = coverDataUrl(cover)
    return raw ? { key: 0, url: raw, preblur: false } : null
  })
  // 切歌时旧预模糊图保留在底层，新图就绪后以 opacity 交叉淡入，再移除旧层，避免白闪/跳变
  const [previous, setPrevious] = useState<ArtLayer | null>(null)
  const activeRef = useRef<ArtLayer | null>(active)
  activeRef.current = active
  const layerKeyRef = useRef(1)
  const fadeTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const clearFadeTimer = () => {
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current)
        fadeTimerRef.current = null
      }
    }
    const showLayer = (url: string, preblur: boolean) => {
      const current = activeRef.current
      if (current && current.url === url && current.preblur === preblur) return
      const next: ArtLayer = { key: layerKeyRef.current++, url, preblur }
      activeRef.current = next
      if (!current || skipMotion) {
        clearFadeTimer()
        setPrevious(null)
        setActive(next)
        return
      }
      setPrevious(current)
      setActive(next)
      clearFadeTimer()
      // 低性能 / reduced-motion 直切，不做交叉过渡；普通设备等新层淡入完成后移除旧层
      fadeTimerRef.current = window.setTimeout(() => {
        fadeTimerRef.current = null
        setPrevious(null)
      }, BLUR_CROSSFADE_MS + 40)
    }

    if (!cover || !preset) {
      clearFadeTimer()
      activeRef.current = null
      setPrevious(null)
      setActive(null)
      return
    }

    const cached = getCachedPreblurredCover(cover, preset)
    if (cached) {
      showLayer(cached, true)
      return () => clearFadeTimer()
    }

    const raw = coverDataUrl(cover)
    // 首次进入且无旧图可保留：先用当前封面的 CSS filter 兜底，随后与预模糊图交叉淡入
    if (!activeRef.current && raw) showLayer(raw, false)

    let cancelled = false
    void preblurCover(cover, preset).then((url) => {
      if (cancelled) return
      if (url) {
        showLayer(url, true)
      } else if (raw) {
        // 预模糊失败：切到当前封面的 CSS filter 兜底；若已显示当前封面则无操作
        showLayer(raw, false)
      }
    })
    return () => {
      cancelled = true
      clearFadeTimer()
    }
    // preset 由固定常量表生成，用原始字段作为依赖避免对象引用变化反复触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cover, preset?.blur, preset?.scale, preset?.saturation, preset?.brightness, skipMotion])

  useEffect(
    () => () => {
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current)
        fadeTimerRef.current = null
      }
    },
    []
  )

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

  const renderArtLayer = (layer: ArtLayer, entering: boolean) => (
    <div
      key={layer.key}
      data-background-preblurred={layer.preblur ? 'true' : undefined}
      data-background-art
      className={`absolute inset-0 bg-cover bg-center ${
        entering && !skipMotion ? 'bg-preblur-crossfade-enter' : ''
      }`}
      style={{
        backgroundImage: `url(${layer.url})`,
        filter: layer.preblur
          ? undefined
          : `blur(${preset.blur}px) saturate(${preset.saturation}) brightness(${preset.brightness})`,
        transform: `scale(${preset.scale})`,
        transformOrigin: 'center',
        transition: skipMotion
          ? 'none'
          : layer.preblur
            ? 'transform 360ms ease'
            : 'filter 360ms ease, transform 360ms ease',
      }}
    />
  )

  const rawFallback = coverDataUrl(cover)

  return (
    <div className="absolute inset-0 overflow-hidden">
      {previous && renderArtLayer(previous, false)}
      {active
        ? renderArtLayer(active, previous !== null)
        : rawFallback && (
            <div
              data-background-art
              className="absolute inset-0 bg-cover bg-center"
              style={{
                backgroundImage: `url(${rawFallback})`,
                filter: `blur(${preset.blur}px) saturate(${preset.saturation}) brightness(${preset.brightness})`,
                transform: `scale(${preset.scale})`,
                transformOrigin: 'center',
                transition: skipMotion ? 'none' : 'filter 360ms ease, transform 360ms ease',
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
 * 「Mac 液态玻璃（开发中）」的 CSS 透光背景层：
 * - macOS 仅在关闭「macOS 原生材质」子开关或原生材质安装失败时作为兜底；
 * - Windows 始终走这一层，以 Win11 风格（柔和透光、模糊专辑色、细颗粒高光）呈现。
 */
function GlassBackgroundLayer({ baseColor, accent }: { baseColor: string; accent: string }) {
  const cover = useCoverStore((s) => s.xlargeCover ?? s.cover)
  const rawUrl = cover ? coverDataUrl(cover) : null
  return (
    <div
      data-background-mode="liquid-glass"
      data-background-glass-fallback
      className="main-bg-layer-enter main-glass-background absolute inset-0 overflow-hidden"
    >
      {rawUrl && (
        <div
          data-background-art
          className="main-glass-art absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${rawUrl})` }}
        />
      )}
      <div
        className="main-glass-tint absolute inset-0"
        style={{
          backgroundColor: `color-mix(in srgb, ${baseColor} 78%, transparent)`,
          backgroundImage: [
            `radial-gradient(120% 120% at 12% 8%, color-mix(in srgb, ${accent} 24%, transparent), transparent 58%)`,
            `radial-gradient(95% 105% at 90% 92%, color-mix(in srgb, ${accent} 18%, transparent), transparent 62%)`,
            `linear-gradient(150deg, color-mix(in srgb, ${baseColor} 70%, #05070a), color-mix(in srgb, ${baseColor} 84%, #0f172a))`,
          ].join(', '),
        }}
      />
      <div className="main-glass-sheen absolute inset-0" />
    </div>
  )
}

/**
 * 主界面内容区背景（7 档主题）：
 * - plane-1 / plane-2：专辑色调纯色底，平面 2 混入少量强调色并整体提亮
 * - gradient-1 / gradient-2：专辑色左上暗 → 右下亮的对角渐变
 * - blur-1 / blur-2：放大 + 模糊当前专辑封面（xlarge），叠深色遮罩保证文字可读
 * - liquid-glass：Mac 液态玻璃（macOS 原生材质兜底 / Windows Win11 风格 CSS 透光背景）
 */
export default function MainBackground({ baseColor }: MainBackgroundProps) {
  const mode = useBackgroundStore((s) => s.mode)
  const displayColors = useDisplayCoverColors()
  // 切歌取色未完成时沿用上一首已解析的封面色；无当前歌曲 / 确认无封面时再回退传入值或默认蓝
  const resolvedBaseColor = displayColors.main ?? baseColor
  const accent = displayColors.accent ?? NO_COVER_BACKGROUND_ACCENT
  const kind = getMainBackgroundKind(mode)
  const planeColor =
    kind === 'plane' ? buildPlaneBackgroundColor(accent, resolvedBaseColor, mode) : undefined

  return (
    <div
      aria-hidden="true"
      data-main-background-kind={kind}
      className="main-background pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={{
          backgroundColor: resolvedBaseColor,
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
          style={{ backgroundImage: buildGradientBackground(accent, resolvedBaseColor, mode) }}
        />
      )}
      {kind === 'blur' && (
        <div
          key={mode}
          data-background-mode={mode}
          className="main-bg-layer-enter absolute inset-0"
        >
          <BlurArtLayer mode={mode} baseColor={resolvedBaseColor} accent={accent} />
        </div>
      )}
      {kind === 'glass' && <GlassBackgroundLayer baseColor={resolvedBaseColor} accent={accent} />}
    </div>
  )
}
