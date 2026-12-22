import { usePlayerStore } from '../stores/playerStore'
import { useCoverStore } from '../stores/coverStore'
import { useBackgroundStore } from '../stores/backgroundStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { useRetainedSongCover } from '../hooks/useSongCover'
import {
  buildGradientBackground,
  getBlurPreset,
  getMainBackgroundKind,
  type MainBackgroundMode,
} from '../utils/mainBackground'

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
  const currentPath = usePlayerStore((s) => s.currentSong?.path)
  const { cover: xlargeCover } = useRetainedSongCover(currentPath, 'xlarge')
  const fallbackCover = useCoverStore((s) => s.cover)
  const cover = xlargeCover ?? fallbackCover
  const preset = getBlurPreset(mode)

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
      <div
        className="absolute inset-0 bg-cover bg-center"
        style={{
          backgroundImage: `url(data:image/jpeg;base64,${cover})`,
          filter: `blur(${preset.blur}px) saturate(${preset.saturation}) brightness(${preset.brightness})`,
          transform: `scale(${preset.scale})`,
          transformOrigin: 'center',
          transition: 'filter 360ms ease, transform 360ms ease',
        }}
      />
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
 * 主界面内容区背景：
 * - default：沿用专辑色推导的纯色底（旧行为）
 * - gradient-1/2/3：在专辑底色上叠 3 档专辑色渐变
 * - blur-1/2/3：放大 + 模糊当前专辑封面（xlarge），叠深色遮罩保证文字可读
 */
export default function MainBackground({ baseColor }: MainBackgroundProps) {
  const mode = useBackgroundStore((s) => s.mode)
  const coverAccent = useCoverStore((s) => s.colors.accent)
  const primaryColor = useThemeStore(selectPrimaryColor)
  const accent = coverAccent ?? primaryColor
  const kind = getMainBackgroundKind(mode)

  return (
    <div
      aria-hidden="true"
      className="main-background pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={{
          backgroundColor: baseColor,
          transitionTimingFunction: 'cubic-bezier(0.33, 0, 0.67, 1)',
        }}
      />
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
