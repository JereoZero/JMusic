import { Check, Layers } from 'lucide-react'
import { useCoverStore } from '../../stores/coverStore'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { useThemeStore, selectPrimaryColor } from '../../stores/themeStore'
import {
  MAIN_BACKGROUND_OPTIONS,
  buildGradientBackground,
  getBlurPreset,
  getMainBackgroundKind,
  type MainBackgroundMode,
} from '../../utils/mainBackground'
import { cn } from '../../utils/cn'
import { SettingCard } from './SettingCard'

function BackgroundPreview({
  mode,
  accent,
  base,
  cover,
  primaryColor,
}: {
  mode: MainBackgroundMode
  accent: string
  base: string
  cover: string | null
  primaryColor: string
}) {
  const kind = getMainBackgroundKind(mode)
  if (kind === 'gradient') {
    return (
      <div
        className="h-full w-full"
        style={{ backgroundImage: buildGradientBackground(accent, base, mode) }}
      />
    )
  }
  if (kind === 'blur') {
    const preset = getBlurPreset(mode)
    if (!cover || !preset) {
      return (
        <div
          className="h-full w-full"
          style={{
            backgroundImage: buildGradientBackground(accent, base, 'gradient-2'),
          }}
        />
      )
    }
    return (
      <div className="relative h-full w-full overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: `url(data:image/jpeg;base64,${cover})`,
            filter: `blur(${Math.max(2, preset.blur / 8)}px) saturate(${preset.saturation}) brightness(${preset.brightness})`,
            transform: `scale(${preset.scale})`,
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: `color-mix(in srgb, ${base} ${preset.tint}%, transparent)`,
            backgroundImage: `linear-gradient(180deg, rgba(6,8,12,${preset.overlayTop}) 0%, rgba(6,8,12,${preset.overlayBottom}) 100%)`,
          }}
        />
      </div>
    )
  }
  return (
    <div
      className="h-full w-full"
      style={{
        backgroundColor: base,
        backgroundImage: `radial-gradient(120% 120% at 80% 0%, color-mix(in srgb, ${primaryColor} 16%, transparent), transparent 60%)`,
      }}
    />
  )
}

/** 设置 → 通用 → 背景设置：1 个默认 + 3 档专辑色渐变 + 3 档放大模糊专辑封面 */
export default function BackgroundSettingsCard() {
  const mode = useBackgroundStore((s) => s.mode)
  const setMode = useBackgroundStore((s) => s.setMode)
  const primaryColor = useThemeStore(selectPrimaryColor)
  const cover = useCoverStore((s) => s.cover)
  const accent = useCoverStore((s) => s.colors.accent) ?? primaryColor
  const coverMain = useCoverStore((s) => s.colors.main)
  const base = coverMain ?? 'var(--surface-1)'

  return (
    <SettingCard>
      <div className="p-6">
        <h3 className="mb-1 flex items-center gap-2 text-[16px] font-semibold tracking-[-0.01em] text-white">
          <Layers size={20} style={{ color: primaryColor }} />
          背景设置
        </h3>
        <p className="mb-4 text-[11px] text-zinc-500">
          主界面内容区背景，随当前专辑色与封面变化；先放 7 个档位方便对比，后续保留常用的几个。
        </p>
        <div
          role="group"
          aria-label="主界面背景设置"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7"
        >
          {MAIN_BACKGROUND_OPTIONS.map((option) => {
            const selected = mode === option.id
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setMode(option.id)}
                aria-pressed={selected}
                aria-label={`背景：${option.groupLabel} · ${option.label}`}
                title={option.description}
                className={cn(
                  'm3-state gravity-press-soft group relative overflow-hidden rounded-[14px] border p-1.5 text-left transition-[border-color,transform] duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
                  selected
                    ? 'border-white/60 bg-white/[0.08]'
                    : 'border-[color:var(--hairline)] bg-white/[0.025] hover:border-white/25'
                )}
              >
                <div className="relative h-14 w-full overflow-hidden rounded-[10px] border border-white/10">
                  <BackgroundPreview
                    mode={option.id}
                    accent={accent}
                    base={base}
                    cover={cover}
                    primaryColor={primaryColor}
                  />
                  {selected && (
                    <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-black shadow-[0_4px_12px_rgba(0,0,0,0.4)]">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                </div>
                <div className="mt-1.5 px-0.5">
                  <p className="truncate text-[11px] font-semibold text-white/85">{option.label}</p>
                  <p className="mt-0.5 truncate text-[9px] text-zinc-500">{option.groupLabel}</p>
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </SettingCard>
  )
}
