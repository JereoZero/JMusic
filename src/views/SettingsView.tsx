import { useState, useEffect, useCallback, useRef } from 'react'
import type { LucideIcon } from 'lucide-react'
import {
  BookOpen,
  Bot,
  Bug,
  Palette,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react'
import { PRIMARY_COLOR_CSS_VAR, getOnPrimary } from '../config/themes'
import { IS_PRO_EDITION } from '../config/edition'
import { AGENT_CONTROL_ENABLED } from '../config/agentFeature'
import { APP_CONFIG } from '../config'
import { isMacOS } from '../utils/platform'
import { cn } from '../utils/cn'
import * as api from '../api/modules'
import { useOperationLogStore } from '../stores/operationLogStore'
import type { CoverCacheStats } from '../api/modules/types'
import { toast } from 'sonner'
import { handleSettingsError } from '../components/settings/settingsError'
import SettingsGeneralTab from '../components/settings/SettingsGeneralTab'
import SettingsInterfaceTab from '../components/settings/SettingsInterfaceTab'
import SettingsPlaybackTab from '../components/settings/SettingsPlaybackTab'
import SettingsAboutHelpTab from '../components/settings/SettingsAboutHelpTab'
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

interface SettingsNavItem {
  id: SettingsTab
  label: string
  icon: LucideIcon
}

const SETTINGS_PAGE_META: Record<SettingsTab, { title: string; subtitle: string }> = {
  general: { title: '通用', subtitle: '音乐文件夹、日常偏好与曲库维护' },
  interface: { title: '界面', subtitle: '背景主题、主题色与界面缩放' },
  playback: { title: '播放', subtitle: '播放方式、输出设备与 AutoMix 自动混音' },
  updates: { title: '软件更新', subtitle: '版本检查、AI 更新、数据保护与版本历史' },
  about: { title: '关于与帮助', subtitle: '应用信息、项目地址与使用指南' },
  agent: { title: 'Agent', subtitle: '本机 Agent 控制与 Skill' },
  debug: { title: '调试', subtitle: '开发者模式、隐藏功能、缓存与诊断' },
}

function normalizeSettingsTab(tab: SettingsTab | 'guide'): SettingsTab {
  if (tab === 'guide') return 'general'
  // 软件更新已并入关于与帮助，旧缓存里的独立页签回退到帮助页
  if (tab === 'updates') return 'about'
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

  const mainNavItems: SettingsNavItem[] = [
    { id: 'general', label: '通用', icon: SlidersHorizontal },
    { id: 'interface', label: '界面', icon: Palette },
    { id: 'playback', label: '播放', icon: Volume2 },
  ]

  // 底部入口自下而上点击：关于与帮助在最下方，往上依次是调试 / Agent
  const bottomNavItems: SettingsNavItem[] = []
  if (IS_PRO_EDITION && AGENT_CONTROL_ENABLED) {
    bottomNavItems.push({ id: 'agent', label: 'Agent', icon: Bot })
  }
  if (IS_PRO_EDITION) {
    bottomNavItems.push({ id: 'debug', label: '调试', icon: Bug })
  }
  bottomNavItems.push({ id: 'about', label: '关于与帮助', icon: BookOpen })

  const pageMeta = SETTINGS_PAGE_META[activeTab]
  const editionLabel = IS_PRO_EDITION ? 'Pro 版' : '标准版'
  const platformLabel = isMacOS ? 'macOS' : 'Windows'

  const renderNavItem = (item: SettingsNavItem) => {
    const Icon = item.icon
    const active = activeTab === item.id
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleTabChange(item.id)}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.03] [--dock-press-scale:0.97] flex h-11 w-full items-center gap-3 rounded-full px-[18px] text-left text-[15px] font-medium transition-colors duration-150',
          active
            ? 'font-semibold'
            : 'text-zinc-400 hover:bg-white/[0.055] hover:text-white'
        )}
        style={
          active
            ? {
                backgroundColor: primaryColor,
                color: getOnPrimary(primaryColor),
                boxShadow: `0 8px 22px color-mix(in srgb, ${primaryColor} 28%, transparent)`,
              }
            : undefined
        }
      >
        <Icon size={20} className="shrink-0" />
        <span className="whitespace-nowrap">{item.label}</span>
        {item.id === 'about' && hasAvailableUpdate && (
          <span
            className="ml-1 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500 ring-2 ring-black/20"
            aria-hidden="true"
            data-update-badge
          />
        )}
      </button>
    )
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
        </div>
      </div>

      {/* S1 布局：左侧目录 + 720px 单列内容 + 右侧留白 */}
      <div className="flex-1 min-h-0 min-w-0 flex">
        <aside className="flex w-fit shrink-0 flex-col border-r border-[color:var(--hairline)]">
          <nav
            aria-label="设置导航"
            className="flex min-h-0 flex-1 flex-col px-2 py-3.5 overflow-y-auto"
          >
            <div data-settings-nav-group="main" className="space-y-1.5">
              {mainNavItems.map(renderNavItem)}
            </div>
            <div
              data-settings-nav-group="bottom"
              className="mt-auto space-y-1.5 border-t border-[color:var(--hairline)] pt-3"
            >
              {bottomNavItems.map(renderNavItem)}
            </div>
          </nav>
        </aside>

        <div key={activeTab} className="min-w-0 flex-1 overflow-y-auto px-8 py-6">
          <div className="w-full max-w-[720px]">
            <div className="mb-6 flex items-end justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-[20px] font-bold tracking-[-0.02em] text-white">
                  {pageMeta.title}
                </h2>
                <p className="mt-1 text-[12px] text-zinc-500">{pageMeta.subtitle}</p>
              </div>
              {activeTab === 'general' && (
                <div className="shrink-0 pb-0.5 text-right text-[11px] leading-[1.55] text-zinc-600">
                  <p className="font-medium text-zinc-400">
                    JlocalMusic{IS_PRO_EDITION ? ' Pro' : ''} v{APP_CONFIG.version}
                  </p>
                  <p>
                    {editionLabel} · {platformLabel}
                  </p>
                </div>
              )}
            </div>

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
                    className="space-y-7"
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
                    className="space-y-7"
                    entranceClassName="animate-settings-tab-in"
                  >
                    <SettingsInterfaceTab />
                  </OneShotEntranceDiv>
                </motion.div>
              )}

              {activeTab === 'playback' && (
                <motion.div
                  key="playback"
                  exit={{
                    opacity: 0,
                    y: -8,
                    transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                  }}
                >
                  <OneShotEntranceDiv
                    className="space-y-7"
                    entranceClassName="animate-settings-tab-in"
                  >
                    <SettingsPlaybackTab
                      primaryColor={primaryColor}
                      playbackBusy={generalTabProps.playbackBusy}
                      replayGainMode={generalTabProps.replayGainMode}
                      outputDevice={generalTabProps.outputDevice}
                      outputDevices={generalTabProps.outputDevices}
                      handleChangeReplayGain={generalTabProps.handleChangeReplayGain}
                      handleChangeOutputDevice={generalTabProps.handleChangeOutputDevice}
                      handleRefreshOutputDevices={generalTabProps.handleRefreshOutputDevices}
                    />
                  </OneShotEntranceDiv>
                </motion.div>
              )}

              {activeTab === 'about' && (
                <motion.div
                  key="about"
                  exit={{
                    opacity: 0,
                    y: -8,
                    transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                  }}
                >
                  <OneShotEntranceDiv
                    className="space-y-7"
                    entranceClassName="animate-settings-tab-in"
                  >
                    <SettingsAboutHelpTab
                      primaryColor={primaryColor}
                      libraryPromptItems={generalTabProps.libraryPromptItems}
                      copiedLibraryPromptId={generalTabProps.copiedLibraryPromptId}
                      handleCopyLibraryPrompt={generalTabProps.handleCopyLibraryPrompt}
                      language={generalTabProps.language}
                      updateInfo={generalTabProps.updateInfo}
                      isChecking={generalTabProps.isChecking}
                      updateError={generalTabProps.updateError}
                      checkUpdate={generalTabProps.checkUpdate}
                      dataStatus={generalTabProps.dataStatus}
                      latestDataBackup={generalTabProps.latestDataBackup}
                      dataBackupBusy={generalTabProps.dataBackupBusy}
                      dataFolderBusy={generalTabProps.dataFolderBusy}
                      handleBackupDatabaseNow={generalTabProps.handleBackupDatabaseNow}
                      handleOpenBackupFolder={generalTabProps.handleOpenBackupFolder}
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
                    className="space-y-7"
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
                    className="space-y-7"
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
    </div>
  )
}
