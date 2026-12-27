import { Check, Layers } from 'lucide-react'
import { PRIMARY_COLOR_CSS_VAR } from '../../config/themes'
import { IS_PRO_EDITION } from '../../config/edition'
import { useDisplayCoverColors } from '../../hooks/useDisplayCoverColors'
import { useBackgroundStore } from '../../stores/backgroundStore'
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
  // 预览卡用高对比示意底图，而不是直接缩一份当前封面：封面偏暗时各卡片几乎全黑、无法区分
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
  if (kind === 'glass') {
    return (
      <div className="relative h-full w-full overflow-hidden">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: `radial-gradient(circle at 20% 24%, ${accent} 0%, transparent 46%), radial-gradient(circle at 80% 22%, #dbeafe 0%, transparent 34%), radial-gradient(circle at 66% 80%, #38bdf8 0%, transparent 48%), linear-gradient(140deg, color-mix(in srgb, ${accent} 42%, ${base}), ${base})`,
            filter: 'blur(5px) saturate(1.25) brightness(0.76)',
            transform: 'scale(1.14)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(140deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.03) 34%, transparent 56%), linear-gradient(160deg, rgba(4,7,12,0.3), rgba(4,7,12,0.56))',
          }}
        />
        <div className="absolute bottom-1.5 right-1.5 h-4 w-8 rounded-md border border-white/25 bg-white/10 backdrop-blur-xs" />
      </div>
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

/** 设置 → 界面 → 主题设置：平面 / 渐变 / 模糊；Pro 版额外显示 Mac 液态玻璃主题与独立液态玻璃开关 */
export default function BackgroundSettingsCard() {
  const mode = useBackgroundStore((s) => s.mode)
  const setMode = useBackgroundStore((s) => s.setMode)
  const glass = useBackgroundStore((s) => s.glass)
  const setGlass = useBackgroundStore((s) => s.setGlass)
  const hiddenFeatures = useBackgroundStore((s) => s.hiddenFeatures)
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  // 主题预览与整屏背景统一使用展示色：切歌取色 pending 期间保留上一首配色，不闪回默认蓝
  const displayColors = useDisplayCoverColors()
  const coverAccent = displayColors.accent
  // 没有专辑封面时，主题预览与整屏背景统一回退到默认主题色 1（Logo 蓝）
  const accent = coverAccent ?? NO_COVER_BACKGROUND_ACCENT
  const coverMain = displayColors.main
  const base = coverMain ?? NO_COVER_BACKGROUND_BASE
  // 平面 1 / 平面 2 是否可见只看隐藏功能子开关状态，与开发者模式开关无关（开发者模式只控制开关本身显示/隐藏）
  const planeOptions = MAIN_BACKGROUND_OPTIONS.filter(
    (option) => option.group === 'plane' && hiddenFeatures[option.id as 'plane-1' | 'plane-2']
  )
  const gradientOptions = MAIN_BACKGROUND_OPTIONS.filter((option) => option.group === 'gradient')
  const blurOptions = MAIN_BACKGROUND_OPTIONS.filter((option) => option.group === 'blur')
  const glassOptions = IS_PRO_EDITION
    ? MAIN_BACKGROUND_OPTIONS.filter((option) => option.group === 'glass')
    : []
  // 去掉「平面 / 渐变 / 模糊」分组小标题后，所有可见主题放进同一个紧凑网格；
  // 每个选项自己的名称仍保留在卡片内。Pro 版「Mac 液态玻璃」作为最后一个可见主题排在最后。
  const visibleOptions = [...planeOptions, ...gradientOptions, ...blurOptions, ...glassOptions]

  const renderCard = (option: (typeof MAIN_BACKGROUND_OPTIONS)[number]) => {
    const selected = mode === option.id
    const card = (
      <button
        type="button"
        onClick={() => setMode(option.id)}
        aria-pressed={selected}
        aria-label={`主题：${option.groupLabel} · ${option.label}`}
        className={cn(
          'm3-state gravity-press-soft dock-hover-scale group relative h-full w-full overflow-hidden rounded-[14px] border p-1.5 text-left transition-[border-color] duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60',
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
            {option.id === 'liquid-glass'
              ? `${option.label}（开发中）`
              : `${option.label}（调试中）`}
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
          {IS_PRO_EDITION
            ? '整屏主题随专辑色与封面变化；首次默认「渐变 1」。液态玻璃质感开关独立控制按键与侧栏光感；「Mac 液态玻璃」主题控制整屏背景，macOS 用原生材质、Windows 用 Win11 风格背景。'
            : '整屏主题随专辑色与封面变化；首次默认「渐变 1」。'}
        </p>
        <div role="group" aria-label="界面主题设置" className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">{visibleOptions.map(renderCard)}</div>

          {IS_PRO_EDITION && (
            <div className="flex items-center justify-between gap-4 rounded-[16px] border border-[color:var(--hairline)] bg-white/[0.025] px-4 py-3">
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-white/90">液态玻璃质感（调试中）</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  仅控制按键、侧栏、底栏与卡片的玻璃光感，不影响整屏背景
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={glass}
                aria-label="液态玻璃质感"
                onClick={() => setGlass(!glass)}
                className={cn(
                  'relative h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60',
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
          )}
        </div>
      </div>
    </SettingCard>
  )
}
