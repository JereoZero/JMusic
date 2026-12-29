import { Copy, FileText, Power, Trash2 } from 'lucide-react'
import type { CoverCacheStats } from '../../api/modules/types'
import { useBackgroundStore, HIDDEN_FEATURE_OPTIONS } from '../../stores/backgroundStore'
import { useUiStore } from '../../stores/uiStore'
import { DEFAULT_MAIN_BACKGROUND_MODE } from '../../utils/mainBackground'
import { cn } from '../../utils/cn'
import { isMacOS } from '../../utils/platform'
import Tooltip from '../Tooltip'
import StandardHiddenFeatureSwitches, {
  HiddenFeatureSwitchRow,
} from './StandardHiddenFeatureSwitches'
import ProFormatSwitches from './ProFormatSwitches'
import { SettingCard, SettingRow } from './index'
import { IS_PRO_EDITION } from '../../config/edition'

const sectionTitleClass =
  'text-[16px] font-semibold text-white mb-4 flex items-center gap-2 tracking-[-0.01em]'
const buttonSecondaryClass = cn(
  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex shrink-0 items-center gap-2 whitespace-nowrap px-4 h-10 rounded-full text-[13px] font-medium',
  'bg-white/[0.06] text-zinc-200 hover:text-white'
)
const buttonDangerClass = cn(
  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex shrink-0 items-center justify-center gap-2 whitespace-nowrap px-4 h-10 rounded-full text-[13px] font-medium bg-red-500/10 text-red-400'
)

function formatCacheBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[unit]}`
}

interface SettingsDebugTabProps {
  loading: boolean
  primaryColor: string
  coverCacheStats: CoverCacheStats | null
  coverCacheStatsError: boolean
  onCopyLogs: () => void
  onClearAllData: () => void
  onClearPlayHistory: () => void
}

export default function SettingsDebugTab({
  loading,
  primaryColor,
  coverCacheStats,
  coverCacheStatsError,
  onCopyLogs,
  onClearAllData,
  onClearPlayHistory,
}: SettingsDebugTabProps) {
  const developerMode = useUiStore((s) => s.developerMode)
  const setDeveloperMode = useUiStore((s) => s.setDeveloperMode)
  const advancedSwitch = useUiStore((s) => s.advancedSwitch)
  const setAdvancedSwitch = useUiStore((s) => s.setAdvancedSwitch)
  const backgroundMode = useBackgroundStore((s) => s.mode)
  const setBackgroundMode = useBackgroundStore((s) => s.setMode)
  const hiddenFeatures = useBackgroundStore((s) => s.hiddenFeatures)
  const setHiddenFeature = useBackgroundStore((s) => s.setHiddenFeature)
  // 「macOS 原生材质」只在 macOS 显示；其他平台不暴露无意义开关
  const hiddenFeatureOptions = HIDDEN_FEATURE_OPTIONS.filter(
    (option) => !option.macOSOnly || isMacOS
  )

  return (
    <>
      <SettingCard>
        <div className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className={cn(sectionTitleClass, '!mb-1')}>
                <Power size={20} className="text-amber-400" />
                开发者模式
              </h3>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                {
                  '默认关闭。此开关只是显示/隐藏下方开发者选项的门，不改变内部子开关的当前状态与生效；关闭后平面主题、原生材质、液态玻璃主题与 Pro 扩展格式等仍按子开关原状态工作。'
                }
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={developerMode}
              aria-label="开发者模式"
              onClick={() => setDeveloperMode(!developerMode)}
              className={cn(
                'hit-expand-y [--hit-expand:8px] dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60',
                !developerMode && 'bg-[var(--surface-3)]'
              )}
              style={developerMode ? { backgroundColor: primaryColor } : undefined}
            >
              <span
                className={cn(
                  'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                  developerMode && 'translate-x-5'
                )}
              />
            </button>
          </div>
          {developerMode && (
            <div
              data-developer-options
              className="mt-4 space-y-4 border-t border-[color:var(--hairline)] pt-4"
            >
              <div className="flex items-center justify-between gap-4 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-zinc-200">高级开关</p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    锁定/解锁下方内部子开关；默认开启。锁定后仅禁止调节，不改变任何子开关状态与功能生效。
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={advancedSwitch}
                  aria-label="高级开关"
                  onClick={() => setAdvancedSwitch(!advancedSwitch)}
                  className={cn(
                    'hit-expand-y [--hit-expand:8px] dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60',
                    !advancedSwitch && 'bg-[var(--surface-3)]'
                  )}
                  style={advancedSwitch ? { backgroundColor: primaryColor } : undefined}
                >
                  <span
                    className={cn(
                      'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                      advancedSwitch && 'translate-x-5'
                    )}
                  />
                </button>
              </div>
              <div data-hidden-feature-switches className="space-y-2">
                <p className="text-[11px] font-medium text-zinc-400">隐藏功能开关</p>
                {hiddenFeatureOptions.map((option) => {
                  const enabled = hiddenFeatures[option.id]
                  // macOS 原生 Mini 在非 macOS 端（Windows）可见但始终禁用并标注不可用
                  const unavailableOnPlatform = option.id === 'native-mini' && !isMacOS
                  const switchDisabled = !advancedSwitch || unavailableOnPlatform
                  return (
                    <HiddenFeatureSwitchRow
                      key={option.id}
                      featureId={option.id}
                      label={option.label}
                      description={option.description}
                      checked={enabled}
                      disabled={switchDisabled}
                      badge={unavailableOnPlatform ? 'Windows 端不可用' : undefined}
                      primaryColor={primaryColor}
                      onChange={() => {
                        const next = !enabled
                        setHiddenFeature(option.id, next)
                        if (!next && backgroundMode === option.id) {
                          setBackgroundMode(DEFAULT_MAIN_BACKGROUND_MODE)
                        }
                      }}
                    />
                  )
                })}
                {!IS_PRO_EDITION && (
                  <StandardHiddenFeatureSwitches
                    advancedSwitch={advancedSwitch}
                    primaryColor={primaryColor}
                  />
                )}
              </div>
              {IS_PRO_EDITION && (
                <ProFormatSwitches advancedSwitch={advancedSwitch} primaryColor={primaryColor} />
              )}
            </div>
          )}
        </div>
      </SettingCard>
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <Trash2 size={20} className="text-emerald-400" />
            封面原图缓存
          </h3>
          <p className="text-xs text-zinc-600 mb-4">
            原图封面按内容哈希缓存在本地数据目录的 covers/ 下，缩略图走独立目录，不计入此处。
          </p>
          <div className="rounded-lg border border-[color:var(--hairline)] bg-[var(--surface-0)] p-4">
            {coverCacheStats ? (
              <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
                <div>
                  <span className="text-zinc-500">占用空间：</span>
                  <span className="font-medium text-zinc-200">
                    {formatCacheBytes(coverCacheStats.totalBytes)}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-500">文件数量：</span>
                  <span className="font-medium text-zinc-200">
                    {coverCacheStats.fileCount} 个文件
                  </span>
                </div>
              </div>
            ) : coverCacheStatsError ? (
              <p className="text-sm text-red-400">读取封面缓存占用失败</p>
            ) : (
              <p className="text-sm text-zinc-500">正在统计缓存占用...</p>
            )}
          </div>
        </div>
      </SettingCard>
      <SettingCard>
        <div className="p-6">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h3 className={cn(sectionTitleClass, '!mb-1')}>
                <FileText size={20} className="text-blue-400" />
                日志与诊断
              </h3>
              <p className="text-xs text-zinc-600">遇到问题时复制诊断日志发给助手，便于定位问题</p>
            </div>
            <Tooltip
              label="复制系统日志、持久化日志、操作日志与最近崩溃报告到剪贴板，遇到问题发给助手即可定位"
              side="bottom"
              align="center"
            >
              <button onClick={onCopyLogs} className={buttonSecondaryClass}>
                <Copy size={14} />
                复制日志
              </button>
            </Tooltip>
          </div>
        </div>
      </SettingCard>
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <Trash2 size={20} className="text-red-400" />
            数据清除
          </h3>
          <p className="text-xs text-zinc-600 mb-4">
            清除所有历史数据，包括播放历史、喜欢列表、隐藏列表等
          </p>
          <div className="space-y-3">
            <SettingRow
              title="清除全部历史数据"
              description="清空播放历史、喜欢列表、隐藏列表、操作日志"
            >
              <button
                onClick={onClearAllData}
                disabled={loading}
                className={cn(buttonDangerClass, 'bg-red-500 hover:bg-red-600 text-white')}
              >
                清除全部
              </button>
            </SettingRow>
            <SettingRow title="仅清除播放历史" description="保留喜欢列表和隐藏列表">
              <button onClick={onClearPlayHistory} disabled={loading} className={buttonDangerClass}>
                清除
              </button>
            </SettingRow>
          </div>
        </div>
      </SettingCard>
    </>
  )
}
