import { useState, useEffect, useCallback, useRef } from 'react'
import { PRIMARY_COLOR_CSS_VAR } from '../config/themes'
import { IS_PRO_EDITION } from '../config/edition'
import { AGENT_CONTROL_ENABLED } from '../config/agentFeature'
import { TabButton } from '../components/settings'
import { SlidingTabIndicator } from '../components/SlidingTabIndicator'
import * as api from '../api/modules'
import { useOperationLogStore } from '../stores/operationLogStore'
import type { CoverCacheStats } from '../api/modules/types'
import { toast } from 'sonner'
import { handleSettingsError } from '../components/settings/settingsError'
import SettingsGeneralTab from '../components/settings/SettingsGeneralTab'
import SettingsInterfaceTab from '../components/settings/SettingsInterfaceTab'
import SettingsAgentTab from '@agent-settings'
import SettingsDebugTab from '../components/settings/SettingsDebugTab'
import { motion, AnimatePresence } from 'framer-motion'
import { GRAVITY_IN_EASE } from '../utils/motion'
import OneShotEntranceDiv from '../components/OneShotEntranceDiv'
import { useSettingsGeneral } from '../hooks/useSettingsGeneral'
import {
  getSettingsViewCache,
  updateSettingsViewCache,
  isSettingsCacheEntryStale,
  type SettingsTab,
} from './settingsViewCache'

function normalizeSettingsTab(tab: SettingsTab | 'guide'): SettingsTab {
  if (tab === 'guide') return 'general'
  if (!IS_PRO_EDITION && (tab === 'agent' || tab === 'debug')) return 'general'
  if (!AGENT_CONTROL_ENABLED && tab === 'agent') return 'general'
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

  // 标签与调试页数据在切页/返回设置时恢复，避免每次进入都重置并重新拉取
  const handleTabChange = (tab: SettingsTab) => {
    const next = normalizeSettingsTab(tab)
    setActiveTab(next)
    updateSettingsViewCache({ activeTab: next })
  }

  // 标准版不提供 Agent / 调试页面；Agent 临时停用时 Pro 也隐藏 Agent 页签：旧缓存停留在隐藏标签时回退到通用页
  useEffect(() => {
    const cached = getSettingsViewCache().activeTab
    const normalized = normalizeSettingsTab(cached)
    if (normalized !== cached) {
      updateSettingsViewCache({ activeTab: normalized })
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
    handleClearAllData,
    handleClearPlayHistory,
  } = useSettingsGeneral()
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const hasAvailableUpdate = Boolean(generalTabProps.updateInfo?.hasUpdate)
  const [coverCacheStats, setCoverCacheStats] = useState<CoverCacheStats | null>(
    () => getSettingsViewCache().coverCacheStats
  )
  const [coverCacheStatsError, setCoverCacheStatsError] = useState(
    () => getSettingsViewCache().coverCacheStatsError
  )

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

  // 调试页只在缓存过期或未加载时拉取封面缓存统计；失败时下次进入重试
  useEffect(() => {
    if (activeTab !== 'debug') return
    const controller = new AbortController()
    void loadCoverCacheStats(false, controller.signal)
    return () => {
      controller.abort()
    }
  }, [activeTab, loadCoverCacheStats])

  const handleCopyLogs = async () => {
    try {
      const operationLogs = useOperationLogStore.getState().getAll()
      const diagnostics = await api.getDiagnosticsReport(operationLogs)
      await navigator.clipboard.writeText(diagnostics)
      toast.success('日志已复制到剪贴板')
    } catch (error) {
      handleSettingsError(error, '复制日志', '复制失败')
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
          <div className="relative isolate flex gap-1 p-1 rounded-full bg-[var(--surface-2)] border border-[color:var(--hairline)]">
            <SlidingTabIndicator activeKey={activeTab} background={primaryColor} />
            <TabButton
              active={activeTab === 'general'}
              onClick={() => handleTabChange('general')}
              primaryColor={primaryColor}
              badge={hasAvailableUpdate}
            >
              通用
            </TabButton>
            <TabButton
              active={activeTab === 'interface'}
              onClick={() => handleTabChange('interface')}
              primaryColor={primaryColor}
            >
              视听
            </TabButton>
            {IS_PRO_EDITION && AGENT_CONTROL_ENABLED && (
              <TabButton
                active={activeTab === 'agent'}
                onClick={() => handleTabChange('agent')}
                primaryColor={primaryColor}
              >
                Agent
              </TabButton>
            )}
            {IS_PRO_EDITION && (
              <TabButton
                active={activeTab === 'debug'}
                onClick={() => handleTabChange('debug')}
                primaryColor={primaryColor}
              >
                调试
              </TabButton>
            )}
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
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
              >
                <OneShotEntranceDiv
                  className="space-y-6"
                  entranceClassName="animate-settings-tab-in"
                >
                  <SettingsGeneralTab
                    primaryColor={primaryColor}
                    onShowShortcuts={onShowShortcuts}
                    {...generalTabProps}
                  />
                </OneShotEntranceDiv>
              </motion.div>
            )}

            {activeTab === 'interface' && (
              <motion.div
                key="interface"
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
              >
                <OneShotEntranceDiv
                  className="space-y-6"
                  entranceClassName="animate-settings-tab-in"
                >
                  <SettingsInterfaceTab
                    primaryColor={primaryColor}
                    playbackBusy={generalTabProps.playbackBusy}
                  />
                </OneShotEntranceDiv>
              </motion.div>
            )}

            {IS_PRO_EDITION && AGENT_CONTROL_ENABLED && activeTab === 'agent' && (
              <motion.div
                key="agent"
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
              >
                <OneShotEntranceDiv
                  className="space-y-6"
                  entranceClassName="animate-settings-tab-in"
                >
                  <SettingsAgentTab primaryColor={primaryColor} />
                </OneShotEntranceDiv>
              </motion.div>
            )}

            {IS_PRO_EDITION && activeTab === 'debug' && (
              <motion.div
                key="debug"
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
              >
                <OneShotEntranceDiv
                  className="space-y-6"
                  entranceClassName="animate-settings-tab-in"
                >
                  <SettingsDebugTab
                    loading={loading}
                    primaryColor={primaryColor}
                    coverCacheStats={coverCacheStats}
                    coverCacheStatsError={coverCacheStatsError}
                    onCopyLogs={() => void handleCopyLogs()}
                    onClearAllData={() => void handleClearAllData()}
                    onClearPlayHistory={() => void handleClearPlayHistory()}
                  />
                </OneShotEntranceDiv>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}
