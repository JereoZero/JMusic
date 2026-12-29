import { memo, useEffect, useRef, useState, type CSSProperties } from 'react'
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
import {
  useLowPerformanceMode,
  useReducedMotionPreference,
} from '../hooks/useAccessibilityPreferences'
import { useDisplayCoverColors } from '../hooks/useDisplayCoverColors'
import { getCachedPreblurredCover, preblurCover } from '../utils/coverPreblur'
import { coverDataUrl } from '../utils/coverImage'

interface MainBackgroundProps {
  /** 当前专辑推导出的深色底色（无封面时由 root CSS 变量兜底） */
  baseColor: string
}

const BLUR_CROSSFADE_MS = 320
const BACKGROUND_COLOR_FADE_MS = 320
const GLASS_ART_FADE_MS = 320

interface ColorScene {
  id: number
  mode: MainBackgroundMode
  baseColor: string
  accent: string
}

/**
 * 主背景配色场景：取色完成/颜色变化时保留上一帧场景作为底层，新场景用 320ms 交叉淡入，
 * 与主色 / 全局表面色通道保持一致节奏；减少动态效果、低性能或切换背景模式时直接替换
 * （切换模式已有 main-bg-layer-enter 入场动画，不重复叠加）。
 */
function useColorFadeScene(
  mode: MainBackgroundMode,
  baseColor: string,
  accent: string,
  skipMotion: boolean
): { active: ColorScene; previous: ColorScene | null } {
  const [state, setState] = useState(() => ({
    active: { id: 0, mode, baseColor, accent },
    previous: null as ColorScene | null,
  }))
  const nextIdRef = useRef(1)
  const activeRef = useRef(state.active)
  activeRef.current = state.active
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }

    const current = activeRef.current
    if (current.mode === mode && current.baseColor === baseColor && current.accent === accent) {
      if (skipMotion) {
        clearTimer()
        setState((prev) => (prev.previous === null ? prev : { ...prev, previous: null }))
      }
      return
    }

    clearTimer()
    const next: ColorScene = { id: nextIdRef.current++, mode, baseColor, accent }
    activeRef.current = next
    const modeChanged = current.mode !== mode
    if (skipMotion || modeChanged) {
      setState({ active: next, previous: null })
      return
    }

    setState({ active: next, previous: current })
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setState((prev) => (prev.previous === null ? prev : { ...prev, previous: null }))
    }, BACKGROUND_COLOR_FADE_MS + 40)
  }, [mode, baseColor, accent, skipMotion])

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    },
    []
  )

  return state
}

function GlassTintLayer({
  baseColor,
  accent,
  entering,
  previous,
}: {
  baseColor: string
  accent: string
  entering?: boolean
  previous?: boolean
}) {
  return (
    <div
      className={`absolute inset-0${entering ? ' main-bg-color-layer-enter' : ''}`}
      data-background-tint={previous ? 'previous' : 'active'}
      style={{
        backgroundColor: `color-mix(in srgb, ${baseColor} 74%, transparent)`,
        backgroundImage: [
          `radial-gradient(120% 120% at 12% 8%, color-mix(in srgb, ${accent} 18%, transparent), transparent 58%)`,
          `radial-gradient(95% 105% at 90% 92%, color-mix(in srgb, ${accent} 13%, transparent), transparent 62%)`,
          `linear-gradient(150deg, color-mix(in srgb, ${baseColor} 64%, #05070a), color-mix(in srgb, ${baseColor} 78%, #0f172a))`,
        ].join(', '),
      }}
    />
  )
}

function GlassArtLayer({ rawUrl, skipMotion }: { rawUrl: string | null; skipMotion: boolean }) {
  const [layers, setLayers] = useState<{ id: number; url: string }[]>(() =>
    rawUrl ? [{ id: 0, url: rawUrl }] : []
  )
  const nextIdRef = useRef(1)

  useEffect(() => {
    setLayers((prev) => {
      if (!rawUrl) return prev.length === 0 ? prev : []
      const active = prev[prev.length - 1]
      if (active?.url === rawUrl) {
        return skipMotion && prev.length > 1 ? [active] : prev
      }
      const next = { id: nextIdRef.current++, url: rawUrl }
      // 减少动态效果 / 低性能直切，不保留旧图；普通设备最多保留上一层做 320ms 淡入
      if (skipMotion || prev.length === 0) return [next]
      return [active, next]
    })
  }, [rawUrl, skipMotion])

  useEffect(() => {
    if (layers.length <= 1) return
    const timer = window.setTimeout(() => {
      setLayers((prev) => prev.slice(-1))
    }, GLASS_ART_FADE_MS + 80)
    return () => window.clearTimeout(timer)
  }, [layers])

  if (!rawUrl) return null

  return (
    <>
      {layers.map((layer, index) => {
        const active = index === layers.length - 1
        return (
          <div
            key={layer.id}
            data-background-art
            data-glass-art-active={active ? 'true' : undefined}
            className={`absolute inset-0 bg-cover bg-center ${
              active && layers.length > 1 ? 'bg-preblur-crossfade-enter' : ''
            }`}
            style={{ backgroundImage: `url(${layer.url})` }}
          />
        )
      })}
    </>
  )
}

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
  const lowPerformance = useLowPerformanceMode()
  const reducedMotion = useReducedMotionPreference()
  // reduced-motion 与低性能一样跳过交叉淡入与滤镜过渡（系统级无障碍要求）
  const skipMotion = lowPerformance || reducedMotion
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
    // 运行中开启减少动态效果：立即撤掉正在淡出的旧图层，后续直接落位
    if (skipMotion) {
      clearFadeTimer()
      setPrevious(null)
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
function GlassBackgroundLayer({
  baseColor,
  accent,
  previous,
  sceneId,
  previousSceneId,
  skipMotion,
}: {
  baseColor: string
  accent: string
  previous: { baseColor: string; accent: string } | null
  sceneId: number
  previousSceneId: number | null
  skipMotion: boolean
}) {
  const cover = useCoverStore((s) => s.xlargeCover ?? s.cover)
  const rawUrl = cover ? coverDataUrl(cover) : null
  return (
    <div
      data-background-mode="liquid-glass"
      data-background-glass-fallback
      className="main-bg-layer-enter main-glass-background absolute inset-0 overflow-hidden"
    >
      {rawUrl && (
        <div className="main-glass-art absolute inset-0 overflow-hidden">
          <GlassArtLayer rawUrl={rawUrl} skipMotion={skipMotion} />
        </div>
      )}
      <div className="main-glass-tint absolute inset-0 overflow-hidden">
        {previous && (
          <GlassTintLayer
            key={`previous-${previousSceneId ?? 0}`}
            baseColor={previous.baseColor}
            accent={previous.accent}
            previous
          />
        )}
        <GlassTintLayer
          key={`active-${sceneId}`}
          baseColor={baseColor}
          accent={accent}
          entering={previous !== null}
        />
      </div>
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
function MainBackground({ baseColor }: MainBackgroundProps) {
  const mode = useBackgroundStore((s) => s.mode)
  const displayColors = useDisplayCoverColors()
  // 切歌取色未完成时沿用上一首已解析的封面色；无当前歌曲 / 确认无封面时再回退传入值或默认蓝
  const resolvedBaseColor = displayColors.main ?? baseColor
  const accent = displayColors.accent ?? NO_COVER_BACKGROUND_ACCENT
  const kind = getMainBackgroundKind(mode)
  const lowPerformance = useLowPerformanceMode()
  const reducedMotion = useReducedMotionPreference()
  const skipMotion = lowPerformance || reducedMotion
  const colorScene = useColorFadeScene(mode, resolvedBaseColor, accent, skipMotion)

  const renderColorLayer = (scene: ColorScene, isPrevious: boolean) => {
    const sceneKind = getMainBackgroundKind(scene.mode)
    let style: CSSProperties | undefined
    if (sceneKind === 'plane') {
      const planeColor = buildPlaneBackgroundColor(scene.accent, scene.baseColor, scene.mode)
      if (!planeColor) return null
      style = {
        backgroundColor: planeColor,
        backgroundImage: scene.mode === 'plane-2' ? PLANE2_TOP_RIGHT_SHADE : undefined,
      }
    } else if (sceneKind === 'gradient') {
      const backgroundImage = buildGradientBackground(scene.accent, scene.baseColor, scene.mode)
      if (!backgroundImage) return null
      style = { backgroundImage }
    } else {
      return null
    }

    const fadeClass = isPrevious
      ? ''
      : colorScene.previous
        ? 'main-bg-color-layer-enter'
        : 'main-bg-layer-enter'
    return (
      <div
        key={`${isPrevious ? 'previous' : 'active'}-${scene.mode}-${scene.id}`}
        {...(isPrevious
          ? { 'data-background-mode-previous': scene.mode }
          : { 'data-background-mode': scene.mode })}
        className={`${fadeClass} absolute inset-0`.trim()}
        style={style}
      />
    )
  }

  return (
    <div
      aria-hidden="true"
      data-main-background-kind={kind}
      className="main-background pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: resolvedBaseColor,
          transition: 'background-color 320ms cubic-bezier(0.33, 0, 0.67, 1)',
        }}
      />
      {(kind === 'plane' || kind === 'gradient') && (
        <>
          {colorScene.previous && renderColorLayer(colorScene.previous, true)}
          {renderColorLayer(colorScene.active, false)}
        </>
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
      {kind === 'glass' && (
        <GlassBackgroundLayer
          baseColor={colorScene.active.baseColor}
          accent={colorScene.active.accent}
          previous={
            colorScene.previous
              ? { baseColor: colorScene.previous.baseColor, accent: colorScene.previous.accent }
              : null
          }
          sceneId={colorScene.active.id}
          previousSceneId={colorScene.previous?.id ?? null}
          skipMotion={skipMotion}
        />
      )}
    </div>
  )
}

export default memo(MainBackground)
