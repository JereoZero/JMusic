import { Check, Layers } from 'lucide-react'
import { useCoverStore } from '../../stores/coverStore'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { useUiStore } from '../../stores/uiStore'
import { useThemeStore, selectPrimaryColor } from '../../stores/themeStore'
import {
  MAIN_BACKGROUND_OPTIONS,
  PLANE2_TOP_RIGHT_SHADE,
  getMainBackgroundKind,
  NO_COVER_BACKGROUND_ACCENT,
  NO_COVER_BACKGROUND_BASE,
  type MainBackgroundMode,
} from '../../utils/mainBackground'
import { cn } from '../../utils/cn'
import { SettingCard } from './SettingCard'
import Tooltip from '../Tooltip'

function ThemePreview({
  mode,
  accent,
  base,
}: {
  mode: MainBackgroundMode
  accent: string
  base: string
}) {
  const kind = getMainBackgroundKind(mode)
  // 预览卡用高对比示意底图，而不是直接缩一份当前封面：封面偏暗时 6 张卡几乎全黑、无法区分
  if (kind === 'plane') {
    return (
      <div
        className="h-full w-full"
        style={{
          backgroundColor:
            mode === 'plane-1'
              ? `color-mix(in srgb, ${accent} 10%, ${base})`
              : `color-mix(in srgb, ${accent} 24%, ${base})`,
          backgroundImage:
            mode === 'plane-2'
              ? `${PLANE2_TOP_RIGHT_SHADE}, linear-gradient(135deg, rgba(255,255,255,0.10), transparent 46%)`
              : 'linear-gradient(135deg, rgba(255,255,255,0.05), transparent 46%)',
        }}
      />
    )
  }
  if (kind === 'gradient') {
    return (
      <div
        className="h-full w-full"
        style={{
          backgroundImage:
            mode === 'gradient-1'
              ? `linear-gradient(135deg, color-mix(in srgb, ${base} 72%, #04060a) 0%, color-mix(in srgb, ${accent} 5%, ${base}) 58%, color-mix(in srgb, ${accent} 18%, ${base}) 100%)`
              : `radial-gradient(110% 100% at 100% 100%, color-mix(in srgb, ${accent} 34%, transparent) 0%, transparent 68%), linear-gradient(135deg, color-mix(in srgb, ${base} 82%, #04060a) 0%, color-mix(in srgb, ${accent} 18%, ${base}) 48%, color-mix(in srgb, ${accent} 52%, ${base}) 100%)`,
        }}
      />
    )
  }
  if (kind === 'blur') {
    const deep = mode === 'blur-2'
    const art = `radial-gradient(circle at 22% 28%, ${accent} 0%, transparent 48%), radial-gradient(circle at 78% 24%, #f3e7d0 0%, transparent 36%), radial-gradient(circle at 62% 78%, #2aa8ff 0%, transparent 50%), linear-gradient(135deg, color-mix(in srgb, ${accent} 58%, #09121d), ${base})`
    return (
      <div className="relative h-full w-full overflow-hidden">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: art,
            filter: `blur(${deep ? 5.5 : 5.2}px) saturate(${deep ? 1.5 : 1.3}) brightness(${deep ? 0.78 : 0.86})`,
            transform: 'scale(1.14)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: deep
              ? 'linear-gradient(160deg, rgba(4,7,12,0.46), rgba(4,7,12,0.68))'
              : 'linear-gradient(160deg, rgba(4,7,12,0.40), rgba(4,7,12,0.60))',
          }}
        />
      </div>
    )
  }
  return null
}

/** 设置 → 界面 → 主题设置：平面 / 渐变 / 模糊各 2 档（固定 6 种界面主题）+ 独立液态玻璃开关 */
export default function BackgroundSettingsCard() {
  const mode = useBackgroundStore((s) => s.mode)
  const setMode = useBackgroundStore((s) => s.setMode)
  const glass = useBackgroundStore((s) => s.glass)
  const setGlass = useBackgroundStore((s) => s.setGlass)
  const developerMode = useUiStore((s) => s.developerMode)
  const hiddenFeatures = useBackgroundStore((s) => s.hiddenFeatures)
  const primaryColor = useThemeStore(selectPrimaryColor)
  const coverAccent = useCoverStore((s) => s.colors.accent)
  // 没有专辑封面时，主题预览与整屏背景统一回退到默认主题色 1（Logo 蓝）
  const accent = coverAccent ?? NO_COVER_BACKGROUND_ACCENT
  const coverMain = useCoverStore((s) => s.colors.main)
  const base = coverMain ?? NO_COVER_BACKGROUND_BASE
  // 平面 1 / 平面 2 属于开发者模式主题：需在「设置 → 调试」开启开发者模式并单独打开对应小开关
  const planeOptions = developerMode
    ? MAIN_BACKGROUND_OPTIONS.filter(
        (option) => option.group === 'plane' && hiddenFeatures[option.id as 'plane-1' | 'plane-2']
      )
    : []
  const gradientOptions = MAIN_BACKGROUND_OPTIONS.filter((option) => option.group === 'gradient')
  const blurOptions = MAIN_BACKGROUND_OPTIONS.filter((option) => option.group === 'blur')

  const renderCard = (option: (typeof MAIN_BACKGROUND_OPTIONS)[number]) => {
    const selected = mode === option.id
    const card = (
      <button
        type="button"
        onClick={() => setMode(option.id)}
        aria-pressed={selected}
        aria-label={`主题：${option.groupLabel} · ${option.label}`}
        title={option.group === 'plane' ? option.description : undefined}
        className={cn(
          'm3-state gravity-press-soft group relative h-full w-full overflow-hidden rounded-[14px] border p-1.5 text-left transition-[border-color,transform] duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
          selected
            ? 'border-white/60 bg-white/[0.08]'
            : 'border-[color:var(--hairline)] bg-white/[0.025] hover:border-white/25'
        )}
      >
        <div className="relative h-14 w-full overflow-hidden rounded-[10px] border border-white/10">
          <ThemePreview mode={option.id} accent={accent} base={base} />
          {selected && (
            <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-black shadow-[0_4px_12px_rgba(0,0,0,0.4)]">
              <Check size={12} strokeWidth={3} />
            </span>
          )}
        </div>
        <div className="mt-1.5 px-0.5">
          <p className="truncate text-[11px] font-semibold text-white/85">
            {option.label}（调试中）
          </p>
          {option.group === 'plane' && (
            <p className="mt-0.5 truncate text-[10px] text-zinc-400">{option.description}</p>
          )}
        </div>
      </button>
    )
    if (option.id === 'blur-2') {
      return (
        <Tooltip key={option.id} label="开发者推荐" side="top" className="!flex h-full w-full">
          {card}
        </Tooltip>
      )
    }
    return (
      <span key={option.id} className="contents">
        {card}
      </span>
    )
  }

  return (
    <SettingCard>
      <div className="p-6">
        <h3 className="mb-1 flex items-center gap-2 text-[16px] font-semibold tracking-[-0.01em] text-white">
          <Layers size={20} style={{ color: primaryColor }} />
          主题设置
        </h3>
        <p className="mb-4 text-[11px] text-zinc-400">
          {
            '整屏主题随专辑色与封面变化；首次默认「渐变 1」，液态玻璃可单独开关。平面 1 / 2 需在「调试」中开启开发者模式，并打开对应隐藏功能开关。'
          }
        </p>
        <div role="group" aria-label="界面主题设置" className="space-y-4">
          {planeOptions.length > 0 && (
            <div>
              <p className="mb-2 text-[11px] font-semibold tracking-[0.08em] text-zinc-400">平面</p>
              <div className="grid grid-cols-2 gap-2.5">{planeOptions.map(renderCard)}</div>
            </div>
          )}
          <div>
            <p className="mb-2 text-[11px] font-semibold tracking-[0.08em] text-zinc-400">渐变</p>
            <div className="grid grid-cols-2 gap-2.5">{gradientOptions.map(renderCard)}</div>
          </div>
          <div>
            <p className="mb-2 text-[11px] font-semibold tracking-[0.08em] text-zinc-400">模糊</p>
            <div className="grid grid-cols-2 gap-2.5">{blurOptions.map(renderCard)}</div>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-[16px] border border-[color:var(--hairline)] bg-white/[0.025] px-4 py-3">
            <div className="min-w-0">
              <p className="text-[12px] font-semibold text-white/90">液态玻璃质感（调试中）</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={glass}
              aria-label="液态玻璃质感"
              onClick={() => setGlass(!glass)}
              className={cn(
                'relative h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
                !glass && 'bg-[var(--surface-3)]'
              )}
              style={glass ? { backgroundColor: primaryColor } : undefined}
            >
              <span
                className={cn(
                  'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                  glass && 'translate-x-5'
                )}
              />
            </button>
          </div>
        </div>
      </div>
    </SettingCard>
  )
}
