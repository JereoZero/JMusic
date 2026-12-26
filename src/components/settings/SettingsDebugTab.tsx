import { useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle,
  Copy,
  Download,
  FileText,
  History,
  Power,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import type { AppLog, CoverCacheStats } from '../../api/modules/types'
import { getOnPrimary } from '../../config/themes'
import { useBackgroundStore, HIDDEN_FEATURE_OPTIONS } from '../../stores/backgroundStore'
import { useOperationLogStore } from '../../stores/operationLogStore'
import { useUiStore } from '../../stores/uiStore'
import { DEFAULT_MAIN_BACKGROUND_MODE } from '../../utils/mainBackground'
import { cn } from '../../utils/cn'
import { isMacOS } from '../../utils/platform'
import {
  filterUnifiedLogs,
  formatLogDateTime,
  formatLogDuration,
  mergeLogTimeline,
} from '../../utils/logFormat'
import Tooltip from '../Tooltip'
import EffectDiagnosticsPanel from './EffectDiagnosticsPanel'
import { SettingCard, SettingRow } from './index'

const sectionTitleClass =
  'text-[16px] font-semibold text-white mb-4 flex items-center gap-2 tracking-[-0.01em]'
const buttonSecondaryClass = cn(
  'm3-state gravity-press-soft flex flex-shrink-0 items-center gap-2 whitespace-nowrap px-4 h-10 rounded-full text-[13px] font-medium',
  'bg-white/[0.06] text-zinc-200 hover:text-white'
)
const buttonDangerClass = cn(
  'm3-state gravity-press-soft flex flex-shrink-0 items-center justify-center gap-2 whitespace-nowrap px-4 h-10 rounded-full text-[13px] font-medium bg-red-500/10 text-red-400'
)

const LOG_LEVEL_FILTERS = ['all', 'info', 'debug', 'warn', 'error'] as const
const LOG_SOURCE_FILTERS = ['all', 'system', 'operation'] as const

const LOG_LEVEL_LABELS: Record<(typeof LOG_LEVEL_FILTERS)[number], string> = {
  all: '全部级别',
  info: '信息',
  debug: '调试',
  warn: '警告',
  error: '错误',
}
type DebugLogLevelFilter = (typeof LOG_LEVEL_FILTERS)[number]
const LOG_SOURCE_LABELS: Record<(typeof LOG_SOURCE_FILTERS)[number], string> = {
  all: '全部来源',
  system: '系统',
  operation: '操作',
}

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

function getLogColor(level: string): string {
  switch (level.toUpperCase()) {
    case 'ERROR':
    case 'PANIC':
      return 'text-red-400'
    case 'WARN':
      return 'text-amber-400'
    default:
      return 'text-blue-400'
  }
}

function getLogIcon(level: string) {
  const normalized = level.toUpperCase()
  if (normalized === 'ERROR' || normalized === 'PANIC') {
    return <AlertCircle size={14} className="text-red-400" />
  }
  if (normalized === 'WARN') {
    return <AlertCircle size={14} className="text-amber-400" />
  }
  return <CheckCircle size={14} className="text-blue-400" />
}

interface SettingsDebugTabProps {
  loading: boolean
  primaryColor: string
  logs: AppLog[]
  logFilter: DebugLogLevelFilter
  logSourceFilter: 'all' | 'system' | 'operation'
  logFilePath: string
  exportingDiagnostics: boolean
  coverCacheStats: CoverCacheStats | null
  coverCacheStatsError: boolean
  logHistoryText: string
  logHistoryLoading: boolean
  showLogHistory: boolean
  onLogFilterChange: (filter: DebugLogLevelFilter) => void
  onLogSourceFilterChange: (filter: 'all' | 'system' | 'operation') => void
  onRefreshLogs: () => void
  onToggleLogHistory: () => void
  onCopyLogs: () => void
  onClearLogs: () => void
  onExportDiagnostics: () => void
  onClearAllData: () => void
  onClearPlayHistory: () => void
}

export default function SettingsDebugTab({
  loading,
  primaryColor,
  logs,
  logFilter,
  logSourceFilter,
  logFilePath,
  exportingDiagnostics,
  coverCacheStats,
  coverCacheStatsError,
  logHistoryText,
  logHistoryLoading,
  showLogHistory,
  onLogFilterChange,
  onLogSourceFilterChange,
  onRefreshLogs,
  onToggleLogHistory,
  onCopyLogs,
  onClearLogs,
  onExportDiagnostics,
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
  const operationLogs = useOperationLogStore((s) => s.logs)
  // 「macOS 原生材质」只在 macOS 显示；其他平台不暴露无意义开关
  const hiddenFeatureOptions = HIDDEN_FEATURE_OPTIONS.filter(
    (option) => !option.macOSOnly || isMacOS
  )
  const [logSearch, setLogSearch] = useState('')
  const unifiedLogs = useMemo(
    () => mergeLogTimeline(logs, operationLogs, logSourceFilter, logFilter),
    [logs, operationLogs, logSourceFilter, logFilter]
  )
  const visibleLogs = useMemo(
    () => filterUnifiedLogs(unifiedLogs, logSearch),
    [unifiedLogs, logSearch]
  )

  const renderFilterPills = <T extends string>(
    options: readonly T[],
    labels: Record<T, string>,
    active: T,
    onChange: (value: T) => void,
    ariaLabel: string
  ) => (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex gap-1 p-1 rounded-full bg-[var(--surface-2)] border border-[color:var(--hairline)] w-fit"
    >
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          className={cn(
            'm3-state px-3.5 h-8 rounded-full text-[12px] font-medium whitespace-nowrap',
            active === option ? 'font-semibold' : 'text-zinc-400 hover:text-white'
          )}
          aria-pressed={active === option}
          style={
            active === option
              ? {
                  backgroundColor: primaryColor,
                  color: getOnPrimary(primaryColor),
                }
              : undefined
          }
        >
          {labels[option]}
        </button>
      ))}
    </div>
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
                  '默认关闭。此开关只是显示/隐藏下方开发者选项的门，不改变内部子开关的当前状态与生效；关闭后平面主题、原生材质、液态玻璃主题等仍按子开关原状态工作。'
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
                'hit-expand-y [--hit-expand:8px] relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60',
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
                    'hit-expand-y [--hit-expand:8px] relative h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60',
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
                    <div
                      key={option.id}
                      data-hidden-feature={option.id}
                      className={cn(
                        'flex items-center justify-between gap-4 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3 transition-opacity',
                        switchDisabled && 'opacity-55'
                      )}
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-zinc-200">
                          {option.label}
                          {unavailableOnPlatform && (
                            <span className="ml-2 inline-flex items-center rounded-full border border-[color:var(--hairline)] px-1.5 py-0.5 align-middle text-[10px] font-normal text-zinc-500">
                              Windows 端不可用
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-500">{option.description}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label={option.label}
                        aria-disabled={unavailableOnPlatform || undefined}
                        disabled={switchDisabled}
                        onClick={() => {
                          if (switchDisabled) return
                          const next = !enabled
                          setHiddenFeature(option.id, next)
                          if (!next && backgroundMode === option.id) {
                            setBackgroundMode(DEFAULT_MAIN_BACKGROUND_MODE)
                          }
                        }}
                        className={cn(
                          'hit-expand-y [--hit-expand:8px] relative h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 disabled:cursor-not-allowed',
                          !enabled && 'bg-[var(--surface-3)]'
                        )}
                        style={enabled ? { backgroundColor: primaryColor } : undefined}
                      >
                        <span
                          className={cn(
                            'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                            enabled && 'translate-x-5'
                          )}
                        />
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          {developerMode && <EffectDiagnosticsPanel locked={!advancedSwitch} />}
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
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h3 className={sectionTitleClass}>
                <FileText size={20} className="text-blue-400" />
                日志与诊断
              </h3>
              <p className="text-xs text-zinc-600 -mt-3">
                统一展示系统日志与操作日志，按时间倒序排列，便于排查问题
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Tooltip
                label="导出当前日志 + 持久化日志 + 操作日志 + 最近崩溃报告到桌面，遇到问题发给助手即可定位"
                side="bottom"
                align="center"
              >
                <button
                  onClick={onExportDiagnostics}
                  disabled={exportingDiagnostics}
                  className={buttonSecondaryClass}
                >
                  <Download size={14} />
                  {exportingDiagnostics ? '导出中...' : '导出诊断'}
                </button>
              </Tooltip>
              <button onClick={onCopyLogs} className={buttonSecondaryClass}>
                <Copy size={14} />
                复制
              </button>
              <button
                onClick={onToggleLogHistory}
                disabled={logHistoryLoading}
                className={buttonSecondaryClass}
              >
                <History size={14} />
                {logHistoryLoading ? '读取中...' : showLogHistory ? '收起历史' : '历史日志'}
              </button>
              <button onClick={onRefreshLogs} className={buttonSecondaryClass}>
                <RefreshCw size={14} />
                刷新
              </button>
              <button onClick={onClearLogs} disabled={loading} className={buttonDangerClass}>
                <Trash2 size={14} />
                清空
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {renderFilterPills(
              LOG_SOURCE_FILTERS,
              LOG_SOURCE_LABELS,
              logSourceFilter,
              onLogSourceFilterChange,
              '日志来源筛选'
            )}
            {renderFilterPills(
              LOG_LEVEL_FILTERS,
              LOG_LEVEL_LABELS,
              logFilter,
              onLogFilterChange,
              '日志级别筛选'
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <div className="relative flex-1 min-w-[220px]">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none"
              />
              <input
                type="search"
                value={logSearch}
                onChange={(event) => setLogSearch(event.target.value)}
                placeholder="搜索动作、目标、字段、错误..."
                aria-label="搜索日志"
                className="w-full h-9 pl-9 pr-3 rounded-full bg-[var(--surface-0)] border border-[color:var(--hairline)] text-xs text-zinc-200 placeholder:text-zinc-600 outline-hidden focus:border-white/25 select-text"
              />
            </div>
            <span className="text-[11px] text-zinc-500 whitespace-nowrap">
              {`显示 ${visibleLogs.length} / ${unifiedLogs.length} 条 · 每 3 秒自动刷新`}
            </span>
          </div>
          {logFilePath && (
            <p className="text-[11px] text-zinc-500 mb-3 break-all">
              {`日志文件：${logFilePath}（重启/崩溃后仍保留，最多轮转一份 5MB 备份）`}
            </p>
          )}
          <div
            data-testid="unified-log-timeline"
            className="bg-[var(--surface-0)] rounded-lg p-4 max-h-[32rem] overflow-y-auto border border-[color:var(--hairline)]"
          >
            {unifiedLogs.length === 0 ? (
              <div className="text-center py-8 text-zinc-600">暂无日志</div>
            ) : visibleLogs.length === 0 ? (
              <div className="text-center py-8 text-zinc-600">没有匹配的日志</div>
            ) : (
              <div className="space-y-2">
                {visibleLogs.map((entry) => {
                  const isError = entry.level === 'ERROR' || entry.level === 'PANIC'
                  return (
                    <div
                      key={entry.id}
                      data-log-source={entry.source}
                      data-log-level={entry.level}
                      className={cn(
                        'flex items-start gap-3 p-3 rounded-md border',
                        isError
                          ? 'bg-red-500/[0.06] border-red-500/25'
                          : 'bg-[var(--surface-2)] border-[color:var(--hairline)]'
                      )}
                    >
                      <div className="mt-0.5">{getLogIcon(entry.level)}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span
                            className={cn(
                              'text-[10px] px-1.5 py-0.5 rounded-full border',
                              entry.source === 'system'
                                ? 'text-sky-300 border-sky-400/25 bg-sky-400/10'
                                : 'text-violet-300 border-violet-400/25 bg-violet-400/10'
                            )}
                          >
                            {entry.source === 'system' ? '系统' : '操作'}
                          </span>
                          <span className={cn('text-xs font-medium', getLogColor(entry.level))}>
                            {entry.level}
                          </span>
                          <span className="text-xs text-zinc-600">
                            {formatLogDateTime(entry.createdAt)}
                          </span>
                        </div>
                        {entry.context && (
                          <p className="text-xs text-zinc-500 break-all">
                            <span className="text-zinc-600">
                              {entry.source === 'system' ? '目标' : '操作'}:{' '}
                            </span>
                            <span>{entry.context}</span>
                          </p>
                        )}
                        {entry.message && (
                          <p className="text-sm text-zinc-400 break-words whitespace-pre-wrap mt-1">
                            {entry.message}
                          </p>
                        )}
                        {(entry.fields || typeof entry.durationMs === 'number') && (
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {entry.fields &&
                              Object.entries(entry.fields).map(([key, value]) => (
                                <span
                                  key={key}
                                  data-log-field={key}
                                  className="max-w-full break-all text-[11px] px-2 py-0.5 rounded bg-white/[0.04] border border-[color:var(--hairline)] text-zinc-400"
                                >
                                  <span className="text-zinc-500">{key}=</span>
                                  {value}
                                </span>
                              ))}
                            {typeof entry.durationMs === 'number' && (
                              <span className="text-[11px] px-2 py-0.5 rounded bg-white/[0.04] border border-[color:var(--hairline)] text-zinc-400">
                                耗时 {formatLogDuration(entry.durationMs)}
                              </span>
                            )}
                          </div>
                        )}
                        {entry.error && (
                          <p className="text-xs text-red-400 break-words whitespace-pre-wrap mt-1">
                            错误: {entry.error}
                          </p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          {showLogHistory && (
            <div
              data-testid="persistent-log-panel"
              className="mt-4 rounded-lg border border-[color:var(--hairline)] bg-[var(--surface-0)] p-4"
            >
              <div className="flex items-center justify-between gap-3 mb-2">
                <p className="text-xs text-zinc-400">
                  持久化日志（末尾约 1000 行，含上一轮轮转备份；不会因重启丢失）
                </p>
              </div>
              {logHistoryLoading ? (
                <div className="py-6 text-center text-sm text-zinc-600">正在读取历史日志...</div>
              ) : logHistoryText ? (
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-zinc-400 font-mono select-text">
                  {logHistoryText}
                </pre>
              ) : (
                <div className="py-6 text-center text-sm text-zinc-600">暂无持久化日志</div>
              )}
            </div>
          )}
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
