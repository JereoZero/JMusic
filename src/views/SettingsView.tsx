import { useState, useEffect, useCallback, useRef } from 'react'
import { TabButton } from '../components/settings'
import * as api from '../api/modules'
import { confirmDialog } from '../stores/dialogStore'
import { useOperationLogStore } from '../stores/operationLogStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import type { AppLog, CoverCacheStats } from '../api/modules/types'
import { handleError } from '../utils/errorHandler'
import { APP_CONFIG } from '../config'
import { toast } from 'sonner'
import SettingsGeneralTab from '../components/settings/SettingsGeneralTab'
import SettingsInterfaceTab from '../components/settings/SettingsInterfaceTab'
import SettingsAgentTab from '../components/settings/SettingsAgentTab'
import SettingsDebugTab from '../components/settings/SettingsDebugTab'
import SettingsGuideTab from '../components/settings/SettingsGuideTab'
import { motion, AnimatePresence } from 'framer-motion'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import { useSettingsGeneral } from '../hooks/useSettingsGeneral'

export default function SettingsView({
  onShowShortcuts,
}: {
  onShowShortcuts?: () => void
} = {}) {
  const [activeTab, setActiveTab] = useState<'general' | 'interface' | 'agent' | 'guide' | 'debug'>(
    'general'
  )
  const headingRef = useRef<HTMLHeadingElement>(null)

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
  const primaryColor = useThemeStore(selectPrimaryColor)
  const [logs, setLogs] = useState<AppLog[]>([])
  const [logFilter, setLogFilter] = useState<'all' | 'info' | 'error'>('all')
  const [logFilePath, setLogFilePath] = useState('')
  const [exportingDiagnostics, setExportingDiagnostics] = useState(false)
  const [coverCacheStats, setCoverCacheStats] = useState<CoverCacheStats | null>(null)
  const [coverCacheStatsError, setCoverCacheStatsError] = useState(false)

  // 统一的日志加载函数：刷新按钮和 useEffect 共用
  // signal 用于在 useEffect cleanup 时丢弃过期响应
  const loadLogs = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const level = logFilter === 'all' ? undefined : logFilter.toUpperCase()
        const data = await api.getLogs(level, APP_CONFIG.ui.logFetchLimit)
        if (signal?.aborted) return
        setLogs(data)
      } catch (error) {
        if (signal?.aborted) return
        handleError(error, '加载日志')
      }
    },
    [logFilter]
  )

  useEffect(() => {
    if (activeTab !== 'debug') return
    const controller = new AbortController()
    void loadLogs(controller.signal)
    void api
      .getLogFilePath()
      .then((path) => {
        if (!controller.signal.aborted) setLogFilePath(path)
      })
      .catch(() => {})
    void api
      .getCoverCacheStats()
      .then((stats) => {
        if (!controller.signal.aborted) {
          setCoverCacheStats(stats)
          setCoverCacheStatsError(false)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setCoverCacheStatsError(true)
      })
    return () => {
      controller.abort()
    }
  }, [activeTab, loadLogs])

  const handleCopyLogs = async () => {
    try {
      const text = await api.getLogsAsText()
      await navigator.clipboard.writeText(text)
      toast.success('日志已复制到剪贴板')
    } catch (error) {
      toast.error('复制失败')
      handleError(error, '复制日志')
    }
  }

  const handleExportDiagnostics = async () => {
    setExportingDiagnostics(true)
    try {
      const operationLogs = useOperationLogStore.getState().getAll()
      const filePath = await api.exportDiagnostics(operationLogs)
      toast.success('诊断信息已导出到桌面', { description: filePath, duration: 6000 })
    } catch (error) {
      toast.error('导出诊断信息失败')
      handleError(error, '导出诊断信息')
    } finally {
      setExportingDiagnostics(false)
    }
  }

  const handleClearLogs = async () => {
    if (!(await confirmDialog({ title: '清空所有日志？', variant: 'danger', confirmText: '清空' })))
      return
    setLoading(true)
    try {
      const count = await api.clearLogs()
      toast.success(`已清空 ${count} 条日志`)
      await loadLogs()
    } catch (error) {
      toast.error('清空失败')
      handleError(error, '清空日志')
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
            className="view-header-title text-2xl font-bold text-white tracking-[-0.03em] outline-none"
          >
            设置
          </h2>
          <div className="flex gap-1 p-1 rounded-full bg-[var(--surface-2)] border border-[color:var(--hairline)]">
            <TabButton
              active={activeTab === 'general'}
              onClick={() => setActiveTab('general')}
              primaryColor={primaryColor}
            >
              通用
            </TabButton>
            <TabButton
              active={activeTab === 'interface'}
              onClick={() => setActiveTab('interface')}
              primaryColor={primaryColor}
            >
              界面
            </TabButton>
            <TabButton
              active={activeTab === 'agent'}
              onClick={() => setActiveTab('agent')}
              primaryColor={primaryColor}
            >
              Agent
            </TabButton>
            <TabButton
              active={activeTab === 'guide'}
              onClick={() => setActiveTab('guide')}
              primaryColor={primaryColor}
            >
              介绍
            </TabButton>
            <TabButton
              active={activeTab === 'debug'}
              onClick={() => setActiveTab('debug')}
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

            {activeTab === 'agent' && (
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
                  logFilePath={logFilePath}
                  exportingDiagnostics={exportingDiagnostics}
                  coverCacheStats={coverCacheStats}
                  coverCacheStatsError={coverCacheStatsError}
                  onLogFilterChange={setLogFilter}
                  onRefreshLogs={() => void loadLogs()}
                  onCopyLogs={() => void handleCopyLogs()}
                  onClearLogs={() => void handleClearLogs()}
                  onExportDiagnostics={() => void handleExportDiagnostics()}
                  onClearAllData={() => void handleClearAllData()}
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
