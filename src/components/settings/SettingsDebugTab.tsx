import {
  AlertCircle,
  CheckCircle,
  Copy,
  Download,
  FileText,
  Power,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import type { AppLog, CoverCacheStats } from '../../api/modules/types'
import { getOnPrimary } from '../../config/themes'
import { useBackgroundStore, HIDDEN_FEATURE_OPTIONS } from '../../stores/backgroundStore'
import { useOperationLogStore } from '../../stores/operationLogStore'
import { useUiStore } from '../../stores/uiStore'
import { handleError } from '../../utils/errorHandler'
import { DEFAULT_MAIN_BACKGROUND_MODE } from '../../utils/mainBackground'
import { cn } from '../../utils/cn'
import { isMacOS } from '../../utils/platform'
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
  logs: AppLog[]
  logFilter: 'all' | 'info' | 'error'
  logFilePath: string
  exportingDiagnostics: boolean
  coverCacheStats: CoverCacheStats | null
  coverCacheStatsError: boolean
  onLogFilterChange: (filter: 'all' | 'info' | 'error') => void
  onRefreshLogs: () => void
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
  logFilePath,
  exportingDiagnostics,
  coverCacheStats,
  coverCacheStatsError,
  onLogFilterChange,
  onRefreshLogs,
  onCopyLogs,
  onClearLogs,
  onExportDiagnostics,
  onClearAllData,
  onClearPlayHistory,
}: SettingsDebugTabProps) {
  const developerMode = useUiStore((s) => s.developerMode)
  const setDeveloperMode = useUiStore((s) => s.setDeveloperMode)
  const backgroundMode = useBackgroundStore((s) => s.mode)
  const setBackgroundMode = useBackgroundStore((s) => s.setMode)
  const hiddenFeatures = useBackgroundStore((s) => s.hiddenFeatures)
  const setHiddenFeature = useBackgroundStore((s) => s.setHiddenFeature)
  const operationLogs = useOperationLogStore((s) => s.logs)
  const clearOperationLogs = useOperationLogStore((s) => s.clear)
  // 「macOS 原生材质」只在 macOS 显示；其他平台不暴露无意义开关
  const hiddenFeatureOptions = HIDDEN_FEATURE_OPTIONS.filter(
    (option) => !option.macOSOnly || isMacOS
  )

  const getLogIcon = (level: string) => {
    switch (level.toLowerCase()) {
      case 'error':
        return <AlertCircle size={14} className="text-red-400" />
      default:
        return <CheckCircle size={14} className="text-blue-400" />
    }
  }

  const getLogColor = (level: string) => {
    switch (level.toLowerCase()) {
      case 'error':
        return 'text-red-400'
      default:
        return 'text-blue-400'
    }
  }

  const copyDebugLogs = () => {
    const logs = useOperationLogStore.getState().getAll()
    navigator.clipboard
      .writeText(logs.join('\n'))
      .then(() => toast.success('操作日志已复制'))
      .catch((e) => {
        toast.error('复制失败')
        handleError(e, '复制操作日志')
      })
  }

  const clearDebugLogs = () => {
    clearOperationLogs()
  }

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
                  '默认关闭。开启后可在下方用独立小开关控制隐藏功能（平面 1 / 平面 2 主题、macOS 原生材质）；关闭开发者模式时，若正在使用平面主题会自动切回「渐变 1」，并回退旧材质。'
                }
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={developerMode}
              aria-label="开发者模式"
              onClick={() => {
                const next = !developerMode
                setDeveloperMode(next)
                if (!next && backgroundMode.startsWith('plane-')) {
                  setBackgroundMode(DEFAULT_MAIN_BACKGROUND_MODE)
                }
              }}
              className={cn(
                'hit-expand-y [--hit-expand:8px] relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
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
              data-hidden-feature-switches
              className="mt-4 space-y-2 border-t border-[color:var(--hairline)] pt-4"
            >
              <p className="text-[11px] font-medium text-zinc-400">隐藏功能开关</p>
              {hiddenFeatureOptions.map((option) => {
                const enabled = hiddenFeatures[option.id]
                return (
                  <div
                    key={option.id}
                    className="flex items-center justify-between gap-4 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-zinc-200">{option.label}</p>
                      <p className="mt-0.5 text-[11px] text-zinc-500">{option.description}</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={option.label}
                      onClick={() => {
                        const next = !enabled
                        setHiddenFeature(option.id, next)
                        if (!next && backgroundMode === option.id) {
                          setBackgroundMode(DEFAULT_MAIN_BACKGROUND_MODE)
                        }
                      }}
                      className={cn(
                        'hit-expand-y [--hit-expand:8px] relative h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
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
          )}
          {developerMode && <EffectDiagnosticsPanel />}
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
          <div className="flex items-center justify-between mb-4">
            <h3 className={sectionTitleClass}>
              <FileText size={20} className="text-blue-400" />
              日志管理
            </h3>
            <div className="flex flex-wrap justify-end gap-2">
              <Tooltip
                label="导出当前日志 + 持久化日志 + 最近崩溃报告到桌面，遇到问题发给助手即可定位"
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
          <div className="flex gap-1 p-1 rounded-full bg-[var(--surface-2)] border border-[color:var(--hairline)] mb-4 w-fit">
            {(['all', 'info', 'error'] as const).map((filter) => (
              <button
                key={filter}
                onClick={() => onLogFilterChange(filter)}
                className={cn(
                  'm3-state px-4 h-8 rounded-full text-[12px] font-medium',
                  logFilter === filter ? 'font-semibold' : 'text-zinc-400 hover:text-white'
                )}
                aria-pressed={logFilter === filter}
                style={
                  logFilter === filter
                    ? {
                        backgroundColor: primaryColor,
                        color: getOnPrimary(primaryColor),
                      }
                    : undefined
                }
              >
                {filter === 'all' ? '全部' : filter === 'info' ? '信息' : '错误'}
              </button>
            ))}
          </div>
          {logFilePath && (
            <p className="text-[11px] text-zinc-500 mb-3 break-all">
              {`日志文件：${logFilePath}（重启/崩溃后仍保留，最多轮转一份 5MB 备份）`}
            </p>
          )}
          <div className="bg-[var(--surface-0)] rounded-lg p-4 max-h-96 overflow-y-auto border border-[color:var(--hairline)]">
            {logs.length === 0 ? (
              <div className="text-center py-8 text-zinc-600">暂无日志</div>
            ) : (
              <div className="space-y-2">
                {logs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-start gap-3 p-3 bg-[var(--surface-2)] rounded-md border border-[color:var(--hairline)]"
                  >
                    <div className="mt-0.5">{getLogIcon(log.level)}</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={cn('text-xs font-medium', getLogColor(log.level))}>
                          {log.level}
                        </span>
                        <span className="text-xs text-zinc-600">
                          {new Date(log.created_at).toLocaleString('zh-CN')}
                        </span>
                      </div>
                      <p className="text-sm text-zinc-400 break-words">{log.message}</p>
                      {log.target && (
                        <p className="text-xs text-zinc-600 mt-1">目标: {log.target}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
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

      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <AlertCircle size={20} className="text-yellow-400" />
            操作日志
          </h3>
          <p className="text-xs text-zinc-600 mb-4">记录用户操作和后台执行情况，便于排查问题</p>
          <div className="bg-[var(--surface-0)] rounded-lg p-4 max-h-96 overflow-y-auto border border-[color:var(--hairline)]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-zinc-500">日志记录</span>
              <div className="flex gap-2">
                <button
                  onClick={copyDebugLogs}
                  className="hit-expand-y [--hit-expand:6px] m3-state text-xs px-3 h-7 rounded-full bg-white/[0.06] text-zinc-300"
                >
                  复制记录
                </button>
                <button
                  onClick={clearDebugLogs}
                  className="hit-expand-y [--hit-expand:6px] m3-state text-xs px-3 h-7 rounded-full bg-white/[0.06] text-zinc-300"
                >
                  清空记录
                </button>
              </div>
            </div>
            {operationLogs.length === 0 ? (
              <div className="text-center py-4 text-zinc-600 text-sm">暂无操作记录</div>
            ) : (
              <div className="space-y-1 font-mono text-xs">
                {operationLogs.map((log, index) => (
                  <div key={index} className="text-zinc-500">
                    [{log.timestamp}] {log.action}
                    {log.detail ? ` - ${log.detail}` : ''}
                    {log.error ? ` [错误: ${log.error}]` : ''}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </SettingCard>
    </>
  )
}
