import { Activity, AudioLines, Blend, SlidersHorizontal } from 'lucide-react'
import { useState, type ComponentType } from 'react'
import { toast } from 'sonner'
import { setAutoMixMode } from '../../api/modules/automix'
import type { AutoMixMode } from '../../config/automix'
import { getOnPrimary } from '../../config/themes'
import type { AutoMixSettingsCardProps } from '../../editions/automixTypes'
import { useOperationLogStore } from '../../stores/operationLogStore'
import { usePlayerStore } from '../../stores/playerStore'
import { cn } from '../../utils/cn'
import { SettingCard, SettingRow } from './index'
import { handleSettingsError } from './settingsError'
import { settingsSectionTitleClass } from './settingsCardStyles'

const MODE_OPTIONS: Array<{ value: AutoMixMode; label: string }> = [
  { value: 'off', label: '关闭' },
  { value: 'smooth', label: '柔滑渐变' },
  { value: 'beat', label: '节拍融合' },
  { value: 'filter', label: '滤波冲切' },
]

const MODE_META: Record<
  Exclude<AutoMixMode, 'off'>,
  { icon: ComponentType<{ size?: number; className?: string }>; summary: string; tags: string[] }
> = {
  smooth: {
    icon: Blend,
    summary: '约 8 秒等功率长交叉：当前歌曲逐渐淡出，下一首从曲首缓缓叠入，不改变速度与音高。',
    tags: ['约 8 秒重叠', '等功率曲线', '保持原速'],
  },
  beat: {
    icon: Activity,
    summary:
      '分析两首歌的 BPM 与节拍，在拍点处进入下一首并在 ±6% 内匹配速度，重叠结束后平滑恢复原速。',
    tags: ['BPM 匹配', '拍点切入', '重叠后回速'],
  },
  filter: {
    icon: SlidersHorizontal,
    summary:
      '当前歌曲尾段先用低通滤波收紧，再在下一首的强起拍处打开滤波并快速交接旧歌，切换感更鲜明。',
    tags: ['低通扫频', '强起拍切入', '快速交接'],
  },
}

export default function AutoMixSettingsCard({
  primaryColor,
  disabled = false,
}: AutoMixSettingsCardProps) {
  const automixMode = usePlayerStore((s) => s.automixMode)
  const [saving, setSaving] = useState(false)
  const activeMeta = automixMode === 'off' ? null : MODE_META[automixMode]
  const ActiveIcon = activeMeta?.icon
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
          切歌时让当前歌曲与下一首重叠过渡。选择一档混音方式，或关闭恢复普通换歌。
        </p>

        <div className="mt-4">
          <SettingRow
            title="过渡方式"
            description="仅在切歌时生效；手动点上一首 / 下一首仍按原有方式切换"
          >
            <div
              role="group"
              aria-label="AutoMix 过渡方式"
              className="flex flex-wrap items-center gap-1 rounded-full border border-[color:var(--hairline)] bg-white/[0.04] p-1"
            >
              {MODE_OPTIONS.map((option) => {
                const active = automixMode === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    disabled={buttonsDisabled}
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) void handleChange(option.value)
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
                    {option.label}
                  </button>
                )
              })}
            </div>
          </SettingRow>

          {activeMeta && ActiveIcon && (
            <div className="mt-3 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-1)] p-4">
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
                    {MODE_OPTIONS.find((option) => option.value === automixMode)?.label}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">{activeMeta.summary}</p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {activeMeta.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-[color:var(--hairline)] bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-300"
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
      </div>
    </SettingCard>
  )
}
