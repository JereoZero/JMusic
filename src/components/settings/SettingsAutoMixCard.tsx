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
import { SettingCard, SettingRow } from './index'
import { handleSettingsError } from './settingsError'
import { settingsSectionTitleClass } from './settingsCardStyles'
import ToggleSwitch from './ToggleSwitch'

type EnabledMode = Exclude<AutoMixMode, 'off'>

const FAMILY_OPTIONS: Array<{ id: AutoMixFamily; label: string; defaultMode: EnabledMode }> = [
  { id: 'smooth', label: '淡出/叠合', defaultMode: 'smooth' },
  { id: 'beat', label: '拍点/乐句', defaultMode: 'beat' },
  { id: 'filter', label: '低通扫频', defaultMode: 'filter' },
  { id: 'cut', label: '直切/扫切', defaultMode: 'cut_beat' },
]

const FAMILY_LABELS: Record<AutoMixFamily, string> = {
  smooth: '淡出/叠合',
  beat: '拍点/乐句',
  filter: '低通扫频',
  cut: '直切/扫切',
}

const MODE_VARIANTS: Record<AutoMixFamily, Array<{ value: EnabledMode; label: string }>> = {
  smooth: [
    { value: 'smooth', label: '1-1 2.4s淡出' },
    { value: 'smooth_short', label: '1-2 1.4s淡出' },
    { value: 'smooth_natural', label: '1-3 0.7s淡出' },
    { value: 'smooth_long', label: '1-4 12s叠合' },
  ],
  beat: [
    { value: 'beat', label: '2-1 8s拍点叠合' },
    { value: 'beat_quick', label: '2-2 3s拍点叠合' },
    { value: 'beat_phrase', label: '2-3 8s乐句叠合' },
    { value: 'beat_phrase_quick', label: '2-4 3s强拍叠合' },
  ],
  filter: [
    { value: 'filter', label: '3-1 7.4s扫频→520Hz' },
    { value: 'filter_fast', label: '3-2 2.4s扫频→700Hz' },
    { value: 'filter_light', label: '3-3 12s扫频→560Hz' },
  ],
  cut: [
    { value: 'cut_beat', label: '4-1 0.3s直切' },
    { value: 'cut_sweep', label: '4-2 1.5s扫切→720Hz' },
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
    label: '1-1 2.4s淡出',
    icon: Blend,
    summary: '顺序淡出，不重叠：旧曲全频 2.4s 淡出到静音，下一首从 0s 原速进入；不变速、不改音高。',
    fits: '适合风格：抒情慢歌、流行人声、通用兜底',
    tags: ['2.4s 全频淡出', '0s 重叠', '不变速'],
  },
  smooth_short: {
    family: 'smooth',
    label: '1-2 1.4s淡出',
    icon: Blend,
    summary: '顺序淡出，不重叠：旧曲全频 1.4s 淡出到静音，下一首从 0s 原速进入；不变速、不改音高。',
    fits: '适合风格：流行热歌、说唱、摇滚、短前奏',
    tags: ['1.4s 全频淡出', '0s 重叠', '不变速'],
  },
  smooth_natural: {
    family: 'smooth',
    label: '1-3 0.7s淡出',
    icon: Blend,
    summary:
      '顺序淡出，不重叠：旧曲全频 0.7s 淡出到静音，尽量保留尾音与混响；下一首从 0s 原速进入，不变速。',
    fits: '适合风格：古典、钢琴/吉他、现场、慢歌',
    tags: ['0.7s 全频淡出', '0s 重叠', '不变速'],
  },
  smooth_long: {
    family: 'smooth',
    label: '1-4 12s叠合',
    icon: Blend,
    summary:
      '12s 等功率叠合，拍点/乐句对齐；可锁调时 B 按 ±6% 内倍率对齐 A 拍速（变速不改音高），不足 3s 降级 2-2。',
    fits: '适合风格：节奏接近的流行、电子、氛围、长时间混音',
    tags: ['12s 等功率叠合', '锁调 ±6%', '不足3s降级 2-2'],
  },
  beat: {
    family: 'beat',
    label: '2-1 8s拍点叠合',
    icon: Activity,
    summary:
      '目标 8s 等功率叠合，不变速：A 拍点切出，B 对齐拍点进入；A 无可靠拍点回退 1-1 2.4s淡出。',
    fits: '适合风格：节奏稳定的流行、R&B、舞曲',
    tags: ['目标 8s 重叠', '拍点对齐', '不变速'],
  },
  beat_quick: {
    family: 'beat',
    label: '2-2 3s拍点叠合',
    icon: Activity,
    summary:
      '目标 3s 等功率叠合，不变速：A 拍点切出，B 对齐拍点进入；A 无可靠拍点回退 1-2 1.4s淡出。',
    fits: '适合风格：流行、说唱、摇滚、强节奏热歌',
    tags: ['目标 3s 重叠', '拍点对齐', '不变速'],
  },
  beat_phrase: {
    family: 'beat',
    label: '2-3 8s乐句叠合',
    icon: Activity,
    summary:
      '目标 8s 等功率叠合，不变速：A 在曲尾最后四小节乐句边界起淡出，B 从乐句起点进入；不可靠回退 1-1 2.4s淡出。',
    fits: '适合风格：流行、摇滚、电子、结构清晰的歌曲',
    tags: ['目标 8s 重叠', '4小节乐句对齐', '不变速'],
  },
  beat_phrase_quick: {
    family: 'beat',
    label: '2-4 3s强拍叠合',
    icon: Activity,
    summary:
      '目标 3s 等功率叠合，不变速：A 在曲尾强拍切出，B 对齐自身强拍进入；不可靠回退 1-2 1.4s淡出。',
    fits: '适合风格：流行、说唱、摇滚、快节奏热歌',
    tags: ['目标 3s 重叠', '小节强拍对齐', '不变速'],
  },
  filter: {
    family: 'filter',
    label: '3-1 7.4s扫频→520Hz',
    icon: SlidersHorizontal,
    summary:
      '总约 7.4s：旧曲 20kHz→520Hz 扫频约 6s，再低通淡出约 1.4s（共振 0.08→0.32）；末段约 0.5s 与 B 强起拍短重叠淡入。',
    fits: '适合风格：电音、舞曲、高能量、摇滚',
    tags: ['7.4s = 6s扫频 + 1.4s淡出', '低通终点 520Hz', '末段0.5s短重叠'],
  },
  filter_fast: {
    family: 'filter',
    label: '3-2 2.4s扫频→700Hz',
    icon: SlidersHorizontal,
    summary:
      '总约 2.4s：旧曲 20kHz→700Hz 扫频约 1.6s，再低通淡出约 0.8s（共振 0.08→0.36）；末段约 0.4s 与 B 强起拍短重叠。',
    fits: '适合风格：流行、说唱、摇滚、快歌',
    tags: ['2.4s = 1.6s扫频 + 0.8s淡出', '低通终点 700Hz', '末段0.4s短重叠'],
  },
  filter_light: {
    family: 'filter',
    label: '3-3 12s扫频→560Hz',
    icon: SlidersHorizontal,
    summary:
      '总 12s：旧曲 20kHz→560Hz 浅扫频约 9.6s（共振 0.06→0.30），再低通淡出约 2.4s；末段约 0.5s 与 B 强起拍短重叠。',
    fits: '适合风格：抒情慢歌、氛围、流行、摇滚',
    tags: ['12s = 9.6s扫频 + 2.4s淡出', '低通终点 560Hz', '末段0.5s短重叠'],
  },
  cut_beat: {
    family: 'cut',
    label: '4-1 0.3s直切',
    icon: Scissors,
    summary: '拍点处 0.3s 极短等功率交叉切入 B；B 对齐拍点；A 无可靠拍点回退 1-2 1.4s淡出。',
    fits: '适合风格：说唱、流行、摇滚、EDM Drop',
    tags: ['0.3s 交叉', '拍点对齐', '最少重叠'],
  },
  cut_sweep: {
    family: 'cut',
    label: '4-2 1.5s扫切→720Hz',
    icon: Scissors,
    summary:
      '拍点前总约 1.5s：旧曲 20kHz→720Hz 扫频约 1.2s（共振 0.08→0.32），再 0.3s 淡出；拍点处 B 以 0s 重叠干声切入。',
    fits: '适合风格：电音、舞曲、说唱、Drop 前切换',
    tags: ['1.5s = 1.2s扫频 + 0.3s淡出', '低通终点 720Hz', '0s 重叠'],
  },
}

export default function AutoMixSettingsCard({
  primaryColor,
  disabled = false,
}: AutoMixSettingsCardProps) {
  const automixMode = usePlayerStore((s) => s.automixMode)
  const producerMode = usePlayerStore((s) => s.producerMode)
  const [saving, setSaving] = useState(false)
  const [savingProducer, setSavingProducer] = useState(false)
  const activeFamily = automixMode === 'off' ? null : AUTOMIX_FAMILY_BY_MODE[automixMode]
  const activeMeta = automixMode === 'off' ? null : MODE_META[automixMode]
  const ActiveIcon = activeMeta?.icon
  const activeVariants = activeFamily ? MODE_VARIANTS[activeFamily] : []
  const buttonsDisabled = disabled || saving || savingProducer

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

  const handleProducerToggle = async () => {
    if (disabled || saving || savingProducer) return
    const next = !producerMode
    const startedAt = Date.now()
    setSavingProducer(true)
    try {
      await usePlayerStore.getState().setProducerMode(next)
      useOperationLogStore.getState().log('修改制作人模式', next ? '开启' : '关闭', undefined, {
        fields: { producerMode: next },
        durationMs: Date.now() - startedAt,
      })
      toast.success(next ? '制作人模式已开启' : '制作人模式已关闭')
    } catch (error) {
      useOperationLogStore
        .getState()
        .log(
          '保存制作人模式失败',
          next ? '开启' : '关闭',
          error instanceof Error ? error.message : String(error),
          { fields: { producerMode: next } }
        )
      handleSettingsError(error, '保存制作人模式', '保存制作人模式失败')
    } finally {
      setSavingProducer(false)
    }
  }

  return (
    <SettingCard>
      <div className="p-6">
        <h3 className={settingsSectionTitleClass}>
          <AudioLines size={20} style={{ color: primaryColor }} />
          AutoMix 自动混音
          <span
            className="ml-1 rounded-full border border-[color:var(--hairline)] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-zinc-400"
            data-i18n-ignore
          >
            PRO
          </span>
          <span
            className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-300"
            data-i18n-ignore
          >
            BETA
          </span>
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-zinc-500">
          切歌时让当前歌曲与下一首重叠或淡出过渡。档位名直接写时长、手法和关键频率；适合风格放在说明里，方便测试时快速对比。
        </p>

        <div className="mt-4 space-y-3">
          <SettingRow
            title="过渡家族"
            description="按手法分组：淡出/叠合、拍点/乐句、低通扫频、直切/扫切"
          >
            <div
              role="group"
              aria-label="AutoMix 过渡家族"
              className="flex flex-wrap items-center gap-1 rounded-full border border-[color:var(--hairline)] bg-white/[0.04] p-1"
            >
              <button
                type="button"
                disabled={buttonsDisabled}
                aria-pressed={automixMode === 'off'}
                onClick={() => {
                  if (automixMode !== 'off') void handleChange('off')
                }}
                className={cn(
                  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] h-8 rounded-full px-3 text-xs font-medium disabled:opacity-50',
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
                      'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] h-8 rounded-full px-3 text-xs font-medium disabled:opacity-50',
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
          </SettingRow>

          {activeFamily && (
            <SettingRow
              title="细分档位"
              description="同一手法下的时长与频率细分；所有档位共用安全兜底，异常时自动收紧或回退"
            >
              <div
                role="group"
                aria-label="AutoMix 细分档位"
                className="flex flex-wrap items-center gap-1 rounded-full border border-[color:var(--hairline)] bg-white/[0.04] p-1"
              >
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
                        'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] h-8 rounded-full px-3 text-xs font-medium disabled:opacity-50',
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
            </SettingRow>
          )}

          {activeMeta && ActiveIcon && (
            <div className="rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-1)] p-4">
              <div className="flex items-start gap-3">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${primaryColor} 18%, transparent)`,
                    color: primaryColor,
                  }}
                >
                  <ActiveIcon size={17} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white">
                    {FAMILY_LABELS[activeMeta.family]} · {activeMeta.label}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {activeMeta.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-[color:var(--hairline)] bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-zinc-200"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  <p className="mt-2 text-[13px] leading-relaxed text-zinc-300">
                    {activeMeta.summary}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">{activeMeta.fits}</p>
                </div>
              </div>
            </div>
          )}

          <SettingRow
            title="制作人模式"
            description="仅随机热播生效：按当前曲 BPM 与和声兼容挑选下一首，节奏匹配优先于热度；其他播放模式保持不变。"
          >
            <ToggleSwitch
              checked={producerMode}
              onChange={() => void handleProducerToggle()}
              disabled={buttonsDisabled}
              color={primaryColor}
              label="制作人模式"
            />
          </SettingRow>
        </div>
      </div>
    </SettingCard>
  )
}
