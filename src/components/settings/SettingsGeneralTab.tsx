import { Languages, Keyboard, Volume2, Monitor, Power, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'
import { useUpdateCheck } from '../../hooks'
import * as api from '../../api/modules'
import { SettingCard, SettingRow } from './index'
import ToggleSwitch from './ToggleSwitch'
import Tooltip from '../Tooltip'
import SettingsFolderSection from './SettingsFolderSection'
import SettingsMaintenanceCard from './SettingsMaintenanceCard'
import SettingsAboutSection from './SettingsAboutSection'
import SettingsGuideTab from './SettingsGuideTab'
import SettingsAutoMixCard from '@automix-settings'
import type { AutoMixMode } from '../../config/automix'
import { settingsButtonSecondaryClass, settingsSectionTitleClass } from './settingsCardStyles'
import type { LibraryPromptItem } from '../../config/libraryPrompts'

export interface SettingsGeneralTabProps {
  primaryColor: string
  musicFolder: string
  secondaryFolders: Array<{ name: string; target: string }>
  loading: boolean
  progressText: string | null
  percent: number
  cancellingScan: boolean
  libraryPromptItems: readonly LibraryPromptItem[]
  copiedLibraryPromptId: LibraryPromptItem['id'] | null
  language: 'zh' | 'en'
  gaplessEnabled: boolean
  playbackBusy: boolean
  replayGainMode: 'off' | 'track' | 'album'
  automixMode: AutoMixMode
  outputDevice: string
  outputDevices: api.OutputDeviceInfo[]
  closeToTray: boolean
  autostart: boolean
  systemBusy: string | null
  folderWatch: boolean
  backupBusy: boolean
  backupPreview: api.BackupRestorePreview | null
  restorePrimary: string
  restoreSecondaries: Array<{ name: string; oldTarget: string; target: string }>
  missingSongs: api.MissingSong[] | null
  missingBusy: boolean
  dataStatus: api.DataProtectionStatus | null
  latestDataBackup: api.DataProtectionStatus['backups'][number] | null
  dataBackupBusy: boolean
  dataFolderBusy: boolean
  updateInfo: ReturnType<typeof useUpdateCheck>['updateInfo']
  isChecking: boolean
  updateError: ReturnType<typeof useUpdateCheck>['error']
  checkUpdate: ReturnType<typeof useUpdateCheck>['checkUpdate']
  clearUpdateInfo: ReturnType<typeof useUpdateCheck>['clearUpdateInfo']
  onShowShortcuts?: () => void
  setLanguage: (language: 'zh' | 'en') => void
  handleRemoveSecondaryFolder: (index: number) => void
  handleSelectPrimaryFolder: () => void
  handleAddSecondaryFolder: () => void
  handleRescan: () => void
  handleCancelScan: () => void
  handleCopyLibraryPrompt: (item: LibraryPromptItem) => void
  handleToggleGapless: () => void
  handleChangeReplayGain: (mode: 'off' | 'track' | 'album') => void
  handleChangeAutoMix: (mode: AutoMixMode) => void
  handleChangeOutputDevice: (value: string) => void
  handleRefreshOutputDevices: () => void
  handleToggleCloseToTray: () => void
  handleToggleAutostart: () => void
  handleToggleFolderWatch: () => void
  handleExportBackup: () => void
  handlePickBackup: () => void
  closeBackupPreview: () => void
  handlePickRestorePrimary: () => void
  handlePickRestoreSecondary: (index: number) => void
  handleConfirmRestore: () => void
  handleRelocateMissingSongs: () => void
  handleCheckMissingSongs: () => void
  handleClearPlayHistory: () => void
  handleClearHiddenSongs: () => void
  handleBackupDatabaseNow: () => void
  handleOpenBackupFolder: () => void
}

export default function SettingsGeneralTab({
  primaryColor,
  musicFolder,
  secondaryFolders,
  loading,
  progressText,
  percent,
  cancellingScan,
  libraryPromptItems,
  copiedLibraryPromptId,
  language,
  gaplessEnabled,
  playbackBusy,
  replayGainMode,
  automixMode,
  outputDevice,
  outputDevices,
  closeToTray,
  autostart,
  systemBusy,
  folderWatch,
  backupBusy,
  backupPreview,
  restorePrimary,
  restoreSecondaries,
  missingSongs,
  missingBusy,
  dataStatus,
  latestDataBackup,
  dataBackupBusy,
  dataFolderBusy,
  updateInfo,
  isChecking,
  updateError,
  checkUpdate,
  clearUpdateInfo,
  onShowShortcuts,
  setLanguage,
  handleRemoveSecondaryFolder,
  handleSelectPrimaryFolder,
  handleAddSecondaryFolder,
  handleRescan,
  handleCancelScan,
  handleCopyLibraryPrompt,
  handleToggleGapless,
  handleChangeReplayGain,
  handleChangeAutoMix,
  handleChangeOutputDevice,
  handleRefreshOutputDevices,
  handleToggleCloseToTray,
  handleToggleAutostart,
  handleToggleFolderWatch,
  handleExportBackup,
  handlePickBackup,
  closeBackupPreview,
  handlePickRestorePrimary,
  handlePickRestoreSecondary,
  handleConfirmRestore,
  handleRelocateMissingSongs,
  handleCheckMissingSongs,
  handleClearPlayHistory,
  handleClearHiddenSongs,
  handleBackupDatabaseNow,
  handleOpenBackupFolder,
}: SettingsGeneralTabProps) {
  const sectionTitleClass = settingsSectionTitleClass
  const buttonSecondaryClass = settingsButtonSecondaryClass
  return (
    <>
      <SettingsFolderSection
        primaryColor={primaryColor}
        musicFolder={musicFolder}
        secondaryFolders={secondaryFolders}
        loading={loading}
        progressText={progressText}
        percent={percent}
        cancellingScan={cancellingScan}
        libraryPromptItems={libraryPromptItems}
        copiedLibraryPromptId={copiedLibraryPromptId}
        handleRemoveSecondaryFolder={handleRemoveSecondaryFolder}
        handleSelectPrimaryFolder={handleSelectPrimaryFolder}
        handleAddSecondaryFolder={handleAddSecondaryFolder}
        handleRescan={handleRescan}
        handleCancelScan={handleCancelScan}
        handleCopyLibraryPrompt={handleCopyLibraryPrompt}
      />

      {/* 语言：中文 / English，立即切换并记住选择 */}
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <Languages size={20} style={{ color: primaryColor }} />
            语言
          </h3>
          <SettingRow title="界面语言" description="切换界面显示语言，立即生效并记住选择">
            <div
              data-i18n-ignore
              role="group"
              aria-label="界面语言"
              className="flex items-center gap-1 rounded-full border border-[color:var(--hairline)] bg-white/[0.04] p-1"
            >
              <button
                type="button"
                aria-pressed={language === 'zh'}
                onClick={() => {
                  if (language === 'zh') return
                  setLanguage('zh')
                  toast('已切换为中文界面')
                }}
                className={cn(
                  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] h-8 rounded-full px-3 text-xs font-medium',
                  language === 'zh'
                    ? 'bg-white text-black shadow'
                    : 'text-zinc-300 hover:text-white'
                )}
              >
                中文
              </button>
              <button
                type="button"
                aria-pressed={language === 'en'}
                onClick={() => {
                  if (language === 'en') return
                  setLanguage('en')
                  toast('已切换为英文界面')
                }}
                className={cn(
                  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] h-8 rounded-full px-3 text-xs font-semibold tracking-[0.02em]',
                  language === 'en'
                    ? 'bg-white text-black shadow'
                    : 'text-zinc-300 hover:text-white'
                )}
              >
                English
              </button>
            </div>
          </SettingRow>
        </div>
      </SettingCard>

      {/* 快捷键：从主界面侧栏移入设置，作为设置里的一个入口 */}
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <Keyboard size={20} style={{ color: primaryColor }} />
            快捷键
          </h3>
          <SettingRow title="键盘快捷键" description="查看全局快捷键与操作说明">
            <button
              type="button"
              onClick={() => onShowShortcuts?.()}
              className={buttonSecondaryClass}
            >
              <Keyboard size={15} />
              查看快捷键
            </button>
          </SettingRow>
        </div>
      </SettingCard>

      {/* 播放选项：Gapless / ReplayGain / 输出设备 */}
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <Volume2 size={20} style={{ color: primaryColor }} />
            播放
          </h3>
          <div className="space-y-3">
            <SettingRow
              title="无缝播放（Gapless）"
              description="下一首提前解码并在当前曲目结束时无缝接上；暂停后恢复会自动重新预解码"
            >
              <ToggleSwitch
                checked={gaplessEnabled}
                onChange={handleToggleGapless}
                disabled={playbackBusy}
                color={primaryColor}
                label="无缝播放"
              />
            </SettingRow>
            <SettingRow
              title="ReplayGain 响度对齐"
              description="读取歌曲的 ReplayGain 标签自动修正音量差异（无标签的歌曲保持原音量）"
            >
              <div className="flex items-center gap-1.5">
                {(['off', 'track', 'album'] as const).map((mode) => {
                  const active = replayGainMode === mode
                  const label = mode === 'off' ? '关闭' : mode === 'track' ? '按曲目' : '按专辑'
                  return (
                    <button
                      key={mode}
                      type="button"
                      disabled={playbackBusy}
                      aria-pressed={active}
                      onClick={() => handleChangeReplayGain(mode)}
                      className={cn(
                        'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] px-3 h-7 rounded-full text-xs',
                        active
                          ? 'font-semibold'
                          : 'bg-[var(--surface-1)] text-zinc-400 border border-[color:var(--hairline)] hover:text-white'
                      )}
                      style={
                        active
                          ? {
                              backgroundColor: primaryColor,
                              color: getOnPrimary(primaryColor),
                            }
                          : undefined
                      }
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </SettingRow>
            <SettingRow
              title="音频输出设备"
              description="切换后正在播放的歌曲会从当前位置在新设备上继续"
            >
              <div className="flex items-center gap-2">
                <select
                  aria-label="音频输出设备"
                  value={outputDevice}
                  disabled={playbackBusy}
                  onChange={(e) => void handleChangeOutputDevice(e.target.value)}
                  className="bg-[var(--surface-1)] text-white text-xs rounded-[10px] border border-[color:var(--hairline)] px-2.5 py-1.5 max-w-[190px] outline-hidden transition-colors duration-200 hover:border-white/25 hover:bg-[var(--surface-2)] focus:border-white/30 disabled:opacity-50"
                >
                  <option value="">系统默认</option>
                  {outputDevices.map((device) => (
                    <option key={device.id} value={device.id}>
                      {device.name}
                      {device.is_default ? '（默认）' : ''}
                    </option>
                  ))}
                </select>
                <Tooltip label="刷新输出设备列表" side="top" align="right">
                  <button
                    type="button"
                    onClick={() => void handleRefreshOutputDevices()}
                    disabled={playbackBusy}
                    aria-label="刷新输出设备列表"
                    className={cn(buttonSecondaryClass, '!px-2.5 !py-1.5')}
                  >
                    <RefreshCw size={14} />
                  </button>
                </Tooltip>
              </div>
            </SettingRow>
          </div>
        </div>
      </SettingCard>

      <SettingsAutoMixCard
        primaryColor={primaryColor}
        automixMode={automixMode}
        disabled={playbackBusy}
        onChange={(mode) => void handleChangeAutoMix(mode)}
      />

      {/* 系统集成：托盘 / 开机自启 */}
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <Monitor size={20} style={{ color: primaryColor }} />
            系统集成
          </h3>
          <div className="space-y-3">
            <SettingRow
              title="关闭窗口时最小化到托盘"
              description="开启后点关闭按钮只隐藏主窗口；从系统托盘菜单可重新显示、控制播放或彻底退出"
            >
              <ToggleSwitch
                checked={closeToTray}
                onChange={() => void handleToggleCloseToTray()}
                disabled={systemBusy !== null}
                color={primaryColor}
                label="关闭到托盘"
              />
            </SettingRow>
            <SettingRow
              title="开机自动启动"
              description="登录系统后自动启动 JlocalMusic（macOS 写入用户 LaunchAgents，Windows 写入当前用户启动项）"
            >
              <ToggleSwitch
                checked={autostart}
                onChange={() => void handleToggleAutostart()}
                disabled={systemBusy !== null}
                color={primaryColor}
                label="开机自启"
              />
            </SettingRow>
            <p className="text-[11px] text-zinc-600 flex items-center gap-1.5">
              <Power size={12} />
              系统媒体键（播放 / 暂停、上一首、下一首）与锁屏 / 控制中心「正在播放」默认开启
            </p>
          </div>
        </div>
      </SettingCard>

      <SettingsMaintenanceCard
        primaryColor={primaryColor}
        folderWatch={folderWatch}
        systemBusy={systemBusy}
        loading={loading}
        backupBusy={backupBusy}
        backupPreview={backupPreview}
        restorePrimary={restorePrimary}
        restoreSecondaries={restoreSecondaries}
        missingSongs={missingSongs}
        missingBusy={missingBusy}
        handleToggleFolderWatch={handleToggleFolderWatch}
        handleExportBackup={handleExportBackup}
        handlePickBackup={handlePickBackup}
        closeBackupPreview={closeBackupPreview}
        handlePickRestorePrimary={handlePickRestorePrimary}
        handlePickRestoreSecondary={handlePickRestoreSecondary}
        handleConfirmRestore={handleConfirmRestore}
        handleRelocateMissingSongs={handleRelocateMissingSongs}
        handleCheckMissingSongs={handleCheckMissingSongs}
        handleClearPlayHistory={handleClearPlayHistory}
        handleClearHiddenSongs={handleClearHiddenSongs}
      />

      <SettingsAboutSection
        primaryColor={primaryColor}
        language={language}
        updateInfo={updateInfo}
        isChecking={isChecking}
        updateError={updateError}
        checkUpdate={checkUpdate}
        clearUpdateInfo={clearUpdateInfo}
        dataStatus={dataStatus}
        latestDataBackup={latestDataBackup}
        dataBackupBusy={dataBackupBusy}
        dataFolderBusy={dataFolderBusy}
        handleBackupDatabaseNow={handleBackupDatabaseNow}
        handleOpenBackupFolder={handleOpenBackupFolder}
      />

      {/* 原「介绍」页内容：并入通用页最底部 */}
      <SettingsGuideTab primaryColor={primaryColor} />
    </>
  )
}
