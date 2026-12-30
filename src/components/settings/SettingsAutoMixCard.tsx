import { Activity, AudioLines, Blend, Scissors, SlidersHorizontal } from 'lucide-react'
import { useState, type ComponentType } from 'react'
import { toast } from 'sonner'
import { setAutoMixMode } from '../../api/modules/automix'
import { AUTOMIX_FAMILY_BY_MODE, type AutoMixFamily, type AutoMixMode } from '../../config/automix'
import { getOnPrimary } from '../../config/themes'
import type { AutoMixSettingsCardProps } from '../../editions/automixTypes'
import { useOperationLogStore } from '../../stores/operationLogStore'
import { usePlayerStore } from '../../stores/playerStore'
import { cn } from '../../utils/cn'
import { SettingsCardHeader, SettingsPanel } from './SettingsContent'
import { handleSettingsError } from './settingsError'
import { s1SegmentButtonClass, s1SegmentedClass } from './settingsContentClasses'

type EnabledMode = Exclude<AutoMixMode, 'off'>

const FAMILY_OPTIONS: Array<{ id: AutoMixFamily; label: string; defaultMode: EnabledMode }> = [
  { id: 'smooth', label: '柔滑', defaultMode: 'smooth' },
  { id: 'beat', label: '节拍', defaultMode: 'beat' },
  { id: 'filter', label: '滤波', defaultMode: 'filter' },
  { id: 'cut', label: '切点', defaultMode: 'cut_beat' },
]

const FAMILY_LABELS: Record<AutoMixFamily, string> = {
  smooth: '柔滑',
  beat: '节拍',
  filter: '滤波',
  cut: '切点',
}

const MODE_VARIANTS: Record<AutoMixFamily, Array<{ value: EnabledMode; label: string }>> = {
  smooth: [
    { value: 'smooth', label: '1-1 标准' },
    { value: 'smooth_short', label: '1-2 短叠' },
    { value: 'smooth_natural', label: '1-3 自然' },
    { value: 'smooth_long', label: '1-4 长融' },
  ],
  beat: [
    { value: 'beat', label: '2-1 贴拍' },
    { value: 'beat_quick', label: '2-2 快接' },
    { value: 'beat_phrase', label: '2-3 乐句长混' },
    { value: 'beat_phrase_quick', label: '2-4 乐句快接' },
  ],
  filter: [
    { value: 'filter', label: '3-1 标准' },
    { value: 'filter_fast', label: '3-2 快切' },
    { value: 'filter_light', label: '3-3 轻量长扫' },
  ],
  cut: [
    { value: 'cut_beat', label: '4-1 直切' },
    { value: 'cut_sweep', label: '4-2 短扫切' },
  ],
}

const MODE_META: Record<
  EnabledMode,
  {
    family: AutoMixFamily
    label: string
    icon: ComponentType<{ size?: number; className?: string }>
    summary: string
    fits: string
    tags: string[]
  }
> = {
  smooth: {
    family: 'smooth',
    label: '1-1 标准',
    icon: Blend,
    summary:
      '约 2.4 秒平滑收束：当前歌曲先在全频下自然淡出到静音，下一首再从可听起点干声进入；两轨不重叠，保留原曲尾音与结束感。',
    fits: '更适合：抒情慢歌、流行人声、通用兜底',
    tags: ['约 2.4 秒收束', '先收束后进入', '不重叠'],
  },
  smooth_short: {
    family: 'smooth',
    label: '1-2 短叠',
    icon: Blend,
    summary:
      '约 1.4 秒快速收束：当前歌曲更快淡出到静音后，下一首从可听起点干声进入；不重叠，适合常见流行结构与短前奏。',
    fits: '更适合：流行热歌、说唱、摇滚、短前奏',
    tags: ['约 1.4 秒收束', '快速交接', '不重叠'],
  },
  smooth_natural: {
    family: 'smooth',
    label: '1-3 自然',
    icon: Blend,
    summary:
      '约 0.7 秒轻微收束：尽量保留当前歌曲尾音、混响与终止式，下一首从可听起点干声进入；两轨不重叠。',
    fits: '更适合：古典、钢琴/吉他、现场、慢歌',
    tags: ['约 0.7 秒收束', '保留尾音', '不重叠'],
  },
  smooth_long: {
    family: 'smooth',
    label: '1-4 长融',
    icon: Blend,
    summary:
      '拍点/乐句对齐的约 12 秒等功率长融：当前曲在曲尾目标点附近的小节/拍点开始淡出，下一首从乐句/拍点进入，不改变速度与音高；曲速差导致拍点相位漂移超限时按安全窗口收紧，仍不足则降级强拍快接，保持连续不静默。',
    fits: '更适合：节奏接近的流行、电子、氛围、长时间混音',
    tags: ['约 12 秒重叠', '拍点/乐句对齐', '不变速'],
  },
  beat: {
    family: 'beat',
    label: '2-1 贴拍',
    icon: Activity,
    summary:
      '分析两首歌的拍点，在当前歌曲拍点把下一首对齐切入并约 8 秒重叠，不改变速度与音高；下一首有可靠节拍时对齐其拍点，否则从首个可听点进入；当前曲拍点不可靠时回退标准柔滑。',
    fits: '更适合：节奏稳定的流行、R&B、舞曲',
    tags: ['约 8 秒重叠', '拍点对齐', '不变速'],
  },
  beat_quick: {
    family: 'beat',
    label: '2-2 快接',
    icon: Activity,
    summary:
      '在当前歌曲拍点把下一首对齐切入，约 3 秒内完成交接，不改变速度与音高；下一首有可靠节拍时对齐其拍点，否则从首个可听点进入；当前曲找不到可靠拍点时回退短叠。',
    fits: '更适合：流行、说唱、摇滚、强节奏热歌',
    tags: ['约 3 秒重叠', '拍点对齐', '不变速'],
  },
  beat_phrase: {
    family: 'beat',
    label: '2-3 乐句长混',
    icon: Activity,
    summary:
      '分析两首歌的速度与四小节乐句边界：当前歌曲在曲尾最后一个乐句边界开始淡出，下一首从自身乐句起点进入，约 8 秒重叠、不变速；乐句分析置信不足时回退标准柔滑。',
    fits: '更适合：流行、摇滚、电子、结构清晰的歌曲',
    tags: ['约 8 秒重叠', '乐句对齐', '不变速'],
  },
  beat_phrase_quick: {
    family: 'beat',
    label: '2-4 乐句快接',
    icon: Activity,
    summary:
      '在当前歌曲曲尾强拍切入，下一首对齐自身强拍进入，约 3 秒重叠、不变速；小节强拍置信不足时回退短叠。',
    fits: '更适合：流行、说唱、摇滚、快节奏热歌',
    tags: ['约 3 秒重叠', '小节对齐', '不变速'],
  },
  filter: {
    family: 'filter',
    label: '3-1 标准',
    icon: SlidersHorizontal,
    summary:
      '当前歌曲尾段先用低通滤波收紧，在低通中淡出旧曲后再从下一首强起拍处用干声进入，避免旧曲突然恢复全频。',
    fits: '更适合：电音、舞曲、高能量、摇滚',
    tags: ['低通扫频', '低通淡出', '强起拍切入'],
  },
  filter_fast: {
    family: 'filter',
    label: '3-2 快切',
    icon: SlidersHorizontal,
    summary:
      '约 2.4 秒快速低通扫频并在低通中淡出旧曲，再从下一首强起拍处用干声进入，减轻切换存在感，同时保留清晰的段落边界。',
    fits: '更适合：流行、说唱、摇滚、快歌',
    tags: ['约 2.4 秒交接', '快速低通扫频', '低通淡出'],
  },
  filter_light: {
    family: 'filter',
    label: '3-3 轻量长扫',
    icon: SlidersHorizontal,
    summary:
      '约 12 秒轻量低通长扫：以更浅的截止频率与更低的共振缓慢收紧旧歌，在低通中淡出后再从下一首强起拍处用干声进入。',
    fits: '更适合：抒情慢歌、氛围、流行、摇滚',
    tags: ['约 12 秒长扫', '轻量共振', '低通淡出'],
  },
  cut_beat: {
    family: 'cut',
    label: '4-1 直切',
    icon: Scissors,
    summary:
      '在当前歌曲拍点用约 0.3 秒极短交叉直接切到下一首；下一首有可靠节拍时对齐其拍点，否则从首个可听点进入；当前曲找不到可靠拍点时自动回退短叠。',
    fits: '更适合：说唱、流行、摇滚、EDM Drop',
    tags: ['约 0.3 秒交叉', '拍点直切', '最少重叠'],
  },
  cut_sweep: {
    family: 'cut',
    label: '4-2 短扫切',
    icon: Scissors,
    summary:
      '在曲尾拍点前约 1.5 秒做短低通扫频并在低通中淡出旧曲，正好在拍点处以干声切入下一首；下一首有可靠节拍时对齐其拍点；当前曲拍点不可靠时回退曲尾短扫。',
    fits: '更适合：电音、舞曲、说唱、Drop 前切换',
    tags: ['约 1.5 秒短扫', '拍点切入', '低通淡出'],
  },
}

export default function AutoMixSettingsCard({
  primaryColor,
  disabled = false,
}: AutoMixSettingsCardProps) {
  const automixMode = usePlayerStore((s) => s.automixMode)
  const [saving, setSaving] = useState(false)
  const activeFamily = automixMode === 'off' ? null : AUTOMIX_FAMILY_BY_MODE[automixMode]
  const activeMeta = automixMode === 'off' ? null : MODE_META[automixMode]
  const ActiveIcon = activeMeta?.icon
  const activeVariants = activeFamily ? MODE_VARIANTS[activeFamily] : []
  const buttonsDisabled = disabled || saving

  const handleChange = async (mode: AutoMixMode) => {
    if (saving || mode === automixMode) return
    const startedAt = Date.now()
    const previousMode = automixMode
    setSaving(true)
    try {
      await setAutoMixMode(mode)
      usePlayerStore.setState({ automixMode: mode })
      useOperationLogStore
        .getState()
        .log('修改 AutoMix 设置', `AutoMix ${previousMode} → ${mode}`, undefined, {
          fields: { automixFrom: previousMode, automixTo: mode },
          durationMs: Date.now() - startedAt,
        })
      // 等播放 store 完成档位回读与预解码 key 重置后再解除 saving，避免快速连点导致旧档位回写。
      await usePlayerStore.getState().refreshPlaybackSettings()
      toast.success('AutoMix 设置已保存')
    } catch (error) {
      useOperationLogStore
        .getState()
        .log(
          '保存 AutoMix 设置失败',
          `AutoMix ${previousMode} → ${mode}`,
          error instanceof Error ? error.message : String(error),
          { fields: { automix: mode } }
        )
      handleSettingsError(error, '保存 AutoMix 设置', '保存 AutoMix 设置失败')
    } finally {
      setSaving(false)
    }
  }

  const handleFamilyChange = (family: (typeof FAMILY_OPTIONS)[number]) => {
    if (activeFamily === family.id) return
    void handleChange(family.defaultMode)
  }

  return (
    <SettingsPanel>
      <SettingsCardHeader
        icon={AudioLines}
        title="AutoMix 自动混音"
        hint="切歌过渡"
        right={
          <>
            <span
              className="rounded-full border border-[color:var(--hairline)] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-zinc-400"
              data-i18n-ignore
            >
              PRO
            </span>
            <span
              className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-300"
              data-i18n-ignore
            >
              PRE-ALPHA
            </span>
          </>
        }
      />

      <div className="space-y-4">
        <div className="space-y-2.5">
          <span className="block text-[11.5px] text-zinc-500">过渡家族</span>
          <div role="group" aria-label="AutoMix 过渡家族" className={cn(s1SegmentedClass, 'w-fit')}>
            <button
              type="button"
              disabled={buttonsDisabled}
              aria-pressed={automixMode === 'off'}
              onClick={() => {
                if (automixMode !== 'off') void handleChange('off')
              }}
              className={cn(
                s1SegmentButtonClass,
                automixMode === 'off' ? 'font-semibold shadow' : 'text-zinc-400 hover:text-white'
              )}
              style={
                automixMode === 'off'
                  ? { backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }
                  : undefined
              }
            >
              关闭
            </button>
            {FAMILY_OPTIONS.map((family) => {
              const active = activeFamily === family.id
              return (
                <button
                  key={family.id}
                  type="button"
                  disabled={buttonsDisabled}
                  aria-pressed={active}
                  onClick={() => handleFamilyChange(family)}
                  className={cn(
                    s1SegmentButtonClass,
                    active ? 'font-semibold shadow' : 'text-zinc-400 hover:text-white'
                  )}
                  style={
                    active
                      ? { backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }
                      : undefined
                  }
                >
                  {family.label}
                </button>
              )
            })}
          </div>
        </div>

        {activeFamily && (
          <div className="space-y-2.5">
            <span className="block text-[11.5px] text-zinc-500">细分档位</span>
            <div role="group" aria-label="AutoMix 细分档位" className={cn(s1SegmentedClass, 'w-fit')}>
              {activeVariants.map((variant) => {
                const active = automixMode === variant.value
                return (
                  <button
                    key={variant.value}
                    type="button"
                    disabled={buttonsDisabled}
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) void handleChange(variant.value)
                    }}
                    className={cn(
                      s1SegmentButtonClass,
                      active ? 'font-semibold shadow' : 'text-zinc-400 hover:text-white'
                    )}
                    style={
                      active
                        ? { backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }
                        : undefined
                    }
                  >
                    {variant.label}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {activeMeta && ActiveIcon && (
          <div className="rounded-[16px] border border-white/[0.065] bg-white/[0.032] px-4 py-3.5">
            <div className="flex items-start gap-3">
              <div
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                style={{
                  backgroundColor: `color-mix(in srgb, ${primaryColor} 18%, transparent)`,
                  color: primaryColor,
                }}
              >
                <ActiveIcon size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-white">
                  {FAMILY_LABELS[activeMeta.family]} · {activeMeta.label}
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-400">
                  {activeMeta.summary}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                  {activeMeta.fits}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeMeta.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 py-0.5 text-[10.5px] text-zinc-300"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </SettingsPanel>
  )
}
