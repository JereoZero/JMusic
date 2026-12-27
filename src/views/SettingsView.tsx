import { useState, useEffect, useCallback, useRef } from 'react'
import { PRIMARY_COLOR_CSS_VAR } from '../config/themes'
import { IS_PRO_EDITION } from '../config/edition'
import { TabButton } from '../components/settings'
import * as api from '../api/modules'
import { confirmDialog } from '../stores/dialogStore'
import { useOperationLogStore } from '../stores/operationLogStore'
import type { AppLog, CoverCacheStats } from '../api/modules/types'
import { handleError } from '../utils/errorHandler'
import { formatOperationLogLine, formatUnifiedLogsText, mergeLogTimeline } from '../utils/logFormat'
import { APP_CONFIG } from '../config'
import { toast } from 'sonner'
import { handleSettingsError } from '../components/settings/settingsError'
import { handleFileExportUnknownOutcome } from '../components/settings/fileWriteOutcome'
import SettingsGeneralTab from '../components/settings/SettingsGeneralTab'
import SettingsInterfaceTab from '../components/settings/SettingsInterfaceTab'
import SettingsAgentTab from '@agent-settings'
import SettingsDebugTab from '../components/settings/SettingsDebugTab'
import SettingsGuideTab from '../components/settings/SettingsGuideTab'
import { motion, AnimatePresence } from 'framer-motion'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import { useSettingsGeneral } from '../hooks/useSettingsGeneral'
import {
  getSettingsViewCache,
  updateSettingsViewCache,
  invalidateSettingsDebugCache,
  isSettingsCacheEntryStale,
  type SettingsLogFilter,
  type SettingsLogSourceFilter,
  type SettingsTab,
} from './settingsViewCache'

function normalizeSettingsTab(tab: SettingsTab): SettingsTab {
  if (!IS_PRO_EDITION && tab === 'agent') return 'general'
  return tab
}

export default function SettingsView({
  onShowShortcuts,
}: {
  onShowShortcuts?: () => void
} = {}) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    normalizeSettingsTab(getSettingsViewCache().activeTab)
  )
  const headingRef = useRef<HTMLHeadingElement>(null)
  const logRequestSeq = useRef(0)
  const pendingLogFilterRef = useRef<SettingsLogFilter | null>(null)

  // 标签与调试页数据在切页/返回设置时恢复，避免每次进入都重置并重新拉取
  const handleTabChange = (tab: SettingsTab) => {
    const next = normalizeSettingsTab(tab)
    setActiveTab(next)
    updateSettingsViewCache({ activeTab: next })
  }

  // 标准版不再提供 Agent 页面：旧缓存若停留在 Agent，进入设置时回退到通用页
  useEffect(() => {
    if (!IS_PRO_EDITION && getSettingsViewCache().activeTab === 'agent') {
      updateSettingsViewCache({ activeTab: 'general' })
    }
  }, [])

  // 设置是主内容区的整页视图（侧栏仍可操作），不设焦点陷阱；进入时把焦点移到标题，
  // 给键盘/读屏用户明确落点，全局热键由 useAppHotkeys 按 currentView==='settings' 隔离。
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])
  const {
    tabProps: generalTabProps,
    loading,
    setLoading,
    finishLoading,
    handleClearAllData,
    handleClearPlayHistory,
  } = useSettingsGeneral()
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const [logs, setLogs] = useState<AppLog[]>(() => getSettingsViewCache().logs)
  const [logFilter, setLogFilter] = useState<SettingsLogFilter>(
    () => getSettingsViewCache().logFilter
  )
  const [logSourceFilter, setLogSourceFilter] = useState<SettingsLogSourceFilter>(
    () => getSettingsViewCache().logSourceFilter
  )
  const [logFilePath, setLogFilePath] = useState(() => getSettingsViewCache().logFilePath)
  const [exportingDiagnostics, setExportingDiagnostics] = useState(false)
  const [coverCacheStats, setCoverCacheStats] = useState<CoverCacheStats | null>(
    () => getSettingsViewCache().coverCacheStats
  )
  const [coverCacheStatsError, setCoverCacheStatsError] = useState(
    () => getSettingsViewCache().coverCacheStatsError
  )
  const [showLogHistory, setShowLogHistory] = useState(false)
  const [logHistoryText, setLogHistoryText] = useState('')
  const [logHistoryLoading, setLogHistoryLoading] = useState(false)

  const handleLogFilterChange = (filter: SettingsLogFilter) => {
    if (filter === logFilter) return
    // 记录切换前筛选；若新筛选请求失败则恢复原筛选，避免高亮与日志列表不一致
    pendingLogFilterRef.current = logFilter
    setLogFilter(filter)
    updateSettingsViewCache({ logFilter: filter })
  }

  const handleLogSourceFilterChange = (filter: SettingsLogSourceFilter) => {
    setLogSourceFilter(filter)
    updateSettingsViewCache({ logSourceFilter: filter })
  }

  // 统一的日志加载函数：刷新按钮、筛选切换、自动轮询与清空后共用
  // signal 用于在 useEffect cleanup 时丢弃过期响应；请求序号避免手动刷新覆盖新筛选结果
  // silent 用于后台自动刷新：失败时不弹错误提示，避免轮询失败刷屏
  const loadLogs = useCallback(
    async (signal?: AbortSignal, options?: { silent?: boolean }) => {
      const requestId = ++logRequestSeq.current
      const filter = logFilter
      try {
        const level = filter === 'all' ? undefined : filter.toUpperCase()
        const data = await api.getLogs(level, APP_CONFIG.ui.logFetchLimit)
        if (signal?.aborted || requestId !== logRequestSeq.current) return
        pendingLogFilterRef.current = null
        setLogs(data)
        updateSettingsViewCache({ logs: data, logsFilter: filter, logsCachedAt: Date.now() })
      } catch (error) {
        if (signal?.aborted || requestId !== logRequestSeq.current) return
        const previousFilter = pendingLogFilterRef.current
        if (previousFilter && getSettingsViewCache().logsFilter !== filter) {
          pendingLogFilterRef.current = null
          setLogFilter(previousFilter)
          updateSettingsViewCache({ logFilter: previousFilter })
        }
        if (!options?.silent) handleError(error, '加载日志')
      }
    },
    [logFilter]
  )

  // 已缓存当前筛选的日志且未过期时直接复用；过期或筛选变化时重新拉取（手动刷新仍会请求）
  useEffect(() => {
    if (activeTab !== 'debug') return
    const cached = getSettingsViewCache()
    if (cached.logsFilter === logFilter && !isSettingsCacheEntryStale(cached.logsCachedAt)) return
    const controller = new AbortController()
    void loadLogs(controller.signal)
    return () => {
      controller.abort()
    }
  }, [activeTab, loadLogs, logFilter])

  const loadLogFilePath = useCallback(async (force = false, signal?: AbortSignal) => {
    const cached = getSettingsViewCache()
    if (
      !force &&
      cached.logFilePathLoaded &&
      !isSettingsCacheEntryStale(cached.logFilePathCachedAt)
    ) {
      return
    }
    try {
      const path = await api.getLogFilePath()
      if (signal?.aborted) return
      setLogFilePath(path)
      updateSettingsViewCache({
        logFilePath: path,
        logFilePathLoaded: true,
        logFilePathCachedAt: Date.now(),
      })
    } catch {
      // 保留旧缓存；下次进入或手动刷新时重试
    }
  }, [])

  const loadCoverCacheStats = useCallback(async (force = false, signal?: AbortSignal) => {
    const cached = getSettingsViewCache()
    if (
      !force &&
      cached.coverCacheStatsLoaded &&
      !isSettingsCacheEntryStale(cached.coverCacheStatsCachedAt)
    ) {
      return
    }
    try {
      const stats = await api.getCoverCacheStats()
      if (signal?.aborted) return
      setCoverCacheStats(stats)
      setCoverCacheStatsError(false)
      updateSettingsViewCache({
        coverCacheStats: stats,
        coverCacheStatsError: false,
        coverCacheStatsLoaded: true,
        coverCacheStatsCachedAt: Date.now(),
      })
    } catch {
      if (signal?.aborted) return
      setCoverCacheStats(null)
      setCoverCacheStatsError(true)
      updateSettingsViewCache({
        coverCacheStats: null,
        coverCacheStatsError: true,
        coverCacheStatsLoaded: false,
        coverCacheStatsCachedAt: null,
      })
    }
  }, [])

  // 日志文件路径与封面缓存统计在缓存过期或未加载时拉取；失败时下次进入重试
  useEffect(() => {
    if (activeTab !== 'debug') return
    const controller = new AbortController()
    void loadLogFilePath(false, controller.signal)
    void loadCoverCacheStats(false, controller.signal)
    return () => {
      controller.abort()
    }
  }, [activeTab, loadLogFilePath, loadCoverCacheStats])

  // 调试页停留期间定时静默刷新 + 切回窗口/标签页时立即刷新，操作后无需手动点刷新
  useEffect(() => {
    if (activeTab !== 'debug') return
    const refreshSilently = () => {
      if (document.visibilityState === 'hidden') return
      void loadLogs(undefined, { silent: true })
    }
    const timer = window.setInterval(refreshSilently, 3000)
    window.addEventListener('focus', refreshSilently)
    document.addEventListener('visibilitychange', refreshSilently)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshSilently)
      document.removeEventListener('visibilitychange', refreshSilently)
    }
  }, [activeTab, loadLogs])

  const handleRefreshDebug = () => {
    void loadLogs()
    void loadLogFilePath(true)
    void loadCoverCacheStats(true)
    if (showLogHistory) void loadPersistentLogs()
  }

  const loadPersistentLogs = useCallback(async () => {
    setLogHistoryLoading(true)
    try {
      const text = await api.getPersistentLogs(1000)
      setLogHistoryText(text)
    } catch (error) {
      handleError(error, '读取持久化日志')
    } finally {
      setLogHistoryLoading(false)
    }
  }, [])

  const handleTogglePersistentLogs = () => {
    if (showLogHistory) {
      setShowLogHistory(false)
      return
    }
    setShowLogHistory(true)
    void loadPersistentLogs()
  }

  const handleCopyLogs = async () => {
    try {
      const operationLogs = useOperationLogStore.getState().logs
      const entries = mergeLogTimeline(logs, operationLogs, 'all', 'all')
      await navigator.clipboard.writeText(formatUnifiedLogsText(entries))
      toast.success('日志已复制到剪贴板')
    } catch (error) {
      handleSettingsError(error, '复制日志', '复制失败')
    }
  }

  const handleExportDiagnostics = async () => {
    setExportingDiagnostics(true)
    try {
      const operationLogs = useOperationLogStore.getState().logs.map(formatOperationLogLine)
      const filePath = await api.exportDiagnostics(operationLogs)
      toast.success('诊断信息已导出到桌面', { description: filePath, duration: 6000 })
    } catch (error) {
      // 导出是写命令：20s 超时后端可能已把文件写到桌面，不能按普通失败误导用户重试
      if (handleFileExportUnknownOutcome(error, '导出诊断信息', '请检查桌面是否已生成诊断文件')) {
        return
      }
      handleSettingsError(error, '导出诊断信息', '导出诊断信息失败')
    } finally {
      setExportingDiagnostics(false)
    }
  }

  const handleClearLogs = async () => {
    if (
      !(await confirmDialog({
        title: '清空所有日志？',
        description:
          '将清空当前会话的系统日志与操作日志，并截断磁盘上的持久化日志文件（含轮转备份）。',
        variant: 'danger',
        confirmText: '清空',
      }))
    )
      return
    setLoading(true)
    try {
      await api.clearLogs()
      useOperationLogStore.getState().clear()
      toast.success('日志已清空')
      // 先清掉页内、历史面板与缓存中的旧日志，再按当前筛选重拉；重拉失败时下次进入会自动重试
      setLogs([])
      setLogHistoryText('')
      updateSettingsViewCache({ logs: [], logsFilter: null, logsCachedAt: null })
      await loadLogs()
    } catch (error) {
      handleSettingsError(error, '清空日志', '清空失败')
    } finally {
      finishLoading()
    }
  }

  return (
    <div
      className="h-full flex flex-col select-none"
      role="region"
      aria-labelledby="settings-heading"
    >
      {/* 头部 */}
      <div
        className="view-settings-header window-controls-safe px-6 py-5 flex items-center justify-between hairline-b"
        data-drag-region
      >
        <div className="flex items-center gap-5">
          <h2
            ref={headingRef}
            id="settings-heading"
            tabIndex={-1}
            className="view-header-title text-2xl font-bold text-white tracking-[-0.03em] outline-hidden"
          >
            设置
          </h2>
          <div className="flex gap-1 p-1 rounded-full bg-[var(--surface-2)] border border-[color:var(--hairline)]">
            <TabButton
              active={activeTab === 'general'}
              onClick={() => handleTabChange('general')}
              primaryColor={primaryColor}
            >
              通用
            </TabButton>
            <TabButton
              active={activeTab === 'interface'}
              onClick={() => handleTabChange('interface')}
              primaryColor={primaryColor}
            >
              界面
            </TabButton>
            {IS_PRO_EDITION && (
              <TabButton
                active={activeTab === 'agent'}
                onClick={() => handleTabChange('agent')}
                primaryColor={primaryColor}
              >
                Agent
              </TabButton>
            )}
            <TabButton
              active={activeTab === 'guide'}
              onClick={() => handleTabChange('guide')}
              primaryColor={primaryColor}
            >
              介绍
            </TabButton>
            <TabButton
              active={activeTab === 'debug'}
              onClick={() => handleTabChange('debug')}
              primaryColor={primaryColor}
            >
              调试
            </TabButton>
          </div>
        </div>
      </div>

      {/* 设置内容 */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-2xl space-y-6">
          <AnimatePresence mode="wait">
            {activeTab === 'general' && (
              <motion.div
                key="general"
                initial={{ opacity: 0, y: 12, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                className="space-y-6"
              >
                <SettingsGeneralTab
                  primaryColor={primaryColor}
                  onShowShortcuts={onShowShortcuts}
                  {...generalTabProps}
                />
              </motion.div>
            )}

            {activeTab === 'interface' && (
              <motion.div
                key="interface"
                initial={{ opacity: 0, y: 12, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                className="space-y-6"
              >
                <SettingsInterfaceTab />
              </motion.div>
            )}

            {IS_PRO_EDITION && activeTab === 'agent' && (
              <motion.div
                key="agent"
                initial={{ opacity: 0, y: 12, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                className="space-y-6"
              >
                <SettingsAgentTab primaryColor={primaryColor} />
              </motion.div>
            )}

            {activeTab === 'debug' && (
              <motion.div
                key="debug"
                initial={{ opacity: 0, y: 12, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                className="space-y-6"
              >
                <SettingsDebugTab
                  loading={loading}
                  primaryColor={primaryColor}
                  logs={logs}
                  logFilter={logFilter}
                  logSourceFilter={logSourceFilter}
                  logFilePath={logFilePath}
                  exportingDiagnostics={exportingDiagnostics}
                  coverCacheStats={coverCacheStats}
                  coverCacheStatsError={coverCacheStatsError}
                  logHistoryText={logHistoryText}
                  logHistoryLoading={logHistoryLoading}
                  showLogHistory={showLogHistory}
                  onLogFilterChange={handleLogFilterChange}
                  onLogSourceFilterChange={handleLogSourceFilterChange}
                  onRefreshLogs={handleRefreshDebug}
                  onToggleLogHistory={handleTogglePersistentLogs}
                  onCopyLogs={() => void handleCopyLogs()}
                  onClearLogs={() => void handleClearLogs()}
                  onExportDiagnostics={() => void handleExportDiagnostics()}
                  onClearAllData={() => {
                    void handleClearAllData().then(() => invalidateSettingsDebugCache())
                  }}
                  onClearPlayHistory={() => void handleClearPlayHistory()}
                />
              </motion.div>
            )}

            {activeTab === 'guide' && (
              <motion.div
                key="guide"
                initial={{ opacity: 0, y: 12, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                className="space-y-6"
              >
                <SettingsGuideTab primaryColor={primaryColor} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}
