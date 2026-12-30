import { Copy, Database, FileText, Power, Trash2 } from 'lucide-react'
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
import {
  SettingsCardHeader,
  SettingsInfoRow,
  SettingsPanel,
  SettingsRows,
} from './SettingsContent'
import { s1ButtonDangerClass } from './settingsContentClasses'
import { IS_PRO_EDITION } from '../../config/edition'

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
      <SettingsPanel>
        <div data-testid="developer-card">
          <SettingsCardHeader
            icon={Power}
            title="开发者模式"
            hint="只控制下方选项显示"
          />
          <div className="mt-4">
            <button
              type="button"
              role="switch"
              aria-checked={developerMode}
              aria-label="开发者模式"
              onClick={() => setDeveloperMode(!developerMode)}
              className={cn(
                'hit-expand-y [--hit-expand:8px] dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] relative h-8 w-14 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60',
                !developerMode && 'bg-[var(--surface-3)]'
              )}
              style={developerMode ? { backgroundColor: primaryColor } : undefined}
            >
              <span
                className={cn(
                  'absolute left-0.5 top-0.5 h-7 w-7 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                  developerMode && 'translate-x-6'
                )}
              />
            </button>
          </div>
          {developerMode && (
            <div
              data-developer-options
              className="mt-4 space-y-3 border-t border-white/[0.07] pt-4"
            >
              <div className="flex flex-col items-start gap-3 rounded-[16px] border border-white/[0.07] bg-white/[0.025] px-4 py-4">
                <div className="min-w-0">
                  <Tooltip
                    label="锁定后仅禁止调节下方开关。"
                    side="right"
                    align="left"
                    className="max-w-full cursor-help"
                  >
                    <p className="text-[13px] font-medium text-zinc-200">高级开关</p>
                  </Tooltip>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={advancedSwitch}
                  aria-label="高级开关"
                  onClick={() => setAdvancedSwitch(!advancedSwitch)}
                  className={cn(
                    'hit-expand-y [--hit-expand:8px] dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] relative h-8 w-14 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60',
                    !advancedSwitch && 'bg-[var(--surface-3)]'
                  )}
                  style={advancedSwitch ? { backgroundColor: primaryColor } : undefined}
                >
                  <span
                    className={cn(
                      'absolute left-0.5 top-0.5 h-7 w-7 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                      advancedSwitch && 'translate-x-6'
                    )}
                  />
                </button>
              </div>
              <div data-hidden-feature-switches className="space-y-1.5">
                <p className="mb-1 text-[10.5px] font-medium text-zinc-500">隐藏功能开关</p>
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
      </SettingsPanel>

      <SettingsPanel>
        <div data-testid="cover-cache-card">
          <SettingsCardHeader
            icon={Database}
            title="封面原图缓存"
            hint="不含缩略图"
          />
          <div className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-2 rounded-[16px] border border-white/[0.065] bg-white/[0.025] px-4 py-3.5 text-[12.5px]">
            {coverCacheStats ? (
              <>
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
              </>
            ) : coverCacheStatsError ? (
              <p className="text-red-400">读取封面缓存占用失败</p>
            ) : (
              <p className="text-zinc-500">正在统计缓存占用...</p>
            )}
          </div>
        </div>
      </SettingsPanel>

      <SettingsPanel>
        <div data-testid="logs-card">
          <SettingsCardHeader
            icon={FileText}
            title="日志与诊断"
            hint="系统日志与崩溃报告"
          />
          <div className="mt-4">
            <Tooltip
              label="复制系统日志、持久化日志、操作日志与最近崩溃报告到剪贴板，遇到问题发给助手即可定位"
              side="bottom"
              align="center"
            >
              <button
                type="button"
                onClick={onCopyLogs}
                className="flex shrink-0 items-center gap-2 whitespace-nowrap h-10 rounded-full px-4 text-[13px] font-medium bg-white/[0.06] text-zinc-200 hover:text-white m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]"
              >
                <Copy size={15} />
                复制日志
              </button>
            </Tooltip>
          </div>
        </div>
      </SettingsPanel>

      <SettingsPanel>
        <div data-testid="data-clear-card">
          <SettingsCardHeader
            icon={Trash2}
            title="数据清除"
          />
          <SettingsRows className="mt-4 border-t border-white/[0.07] pt-2">
            <SettingsInfoRow
              title="清除全部历史数据"
              description="含喜欢、隐藏与操作日志"
            >
              <button
                type="button"
                onClick={onClearAllData}
                disabled={loading}
                className={cn(
                  s1ButtonDangerClass,
                  'bg-red-500 text-white hover:bg-red-600'
                )}
              >
                清除全部
              </button>
            </SettingsInfoRow>
            <SettingsInfoRow title="仅清除播放历史" description="保留喜欢与隐藏">
              <button
                type="button"
                onClick={onClearPlayHistory}
                disabled={loading}
                className={s1ButtonDangerClass}
              >
                清除
              </button>
            </SettingsInfoRow>
          </SettingsRows>
        </div>
      </SettingsPanel>
    </>
  )
}
