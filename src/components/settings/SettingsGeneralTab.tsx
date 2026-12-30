import { useState } from 'react'
import {
  ChevronDown,
  Keyboard,
  Library,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '../../utils/cn'
import type { useUpdateCheck } from '../../hooks'
import * as api from '../../api/modules'
import ToggleSwitch from './ToggleSwitch'
import SettingsFolderSection from './SettingsFolderSection'
import SettingsMaintenanceCard from './SettingsMaintenanceCard'
import {
  SettingsCardHeader,
  SettingsInfoRow,
  SettingsPanel,
  SettingsRows,
} from './SettingsContent'
import {
  s1ButtonSecondaryClass,
  s1SegmentButtonClass,
  s1SegmentedClass,
} from './settingsContentClasses'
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
  playbackBusy: boolean
  replayGainMode: 'off' | 'track' | 'album'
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
  handleChangeReplayGain: (mode: 'off' | 'track' | 'album') => void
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
  language,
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
  onShowShortcuts,
  setLanguage,
  handleRemoveSecondaryFolder,
  handleSelectPrimaryFolder,
  handleAddSecondaryFolder,
  handleRescan,
  handleCancelScan,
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
}: SettingsGeneralTabProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false)

  return (
    <>
      <SettingsPanel>
        <div data-testid="settings-library-card">
          <SettingsCardHeader
            icon={Library}
            title="音乐与曲库"
            hint="主文件夹与副文件夹"
          />
          <SettingsFolderSection
            primaryColor={primaryColor}
            musicFolder={musicFolder}
            secondaryFolders={secondaryFolders}
            loading={loading}
            progressText={progressText}
            percent={percent}
            cancellingScan={cancellingScan}
            handleRemoveSecondaryFolder={handleRemoveSecondaryFolder}
            handleSelectPrimaryFolder={handleSelectPrimaryFolder}
            handleAddSecondaryFolder={handleAddSecondaryFolder}
            handleRescan={handleRescan}
            handleCancelScan={handleCancelScan}
          />
        </div>
      </SettingsPanel>

      <SettingsPanel>
        <div data-testid="settings-general-common-card">
          <SettingsCardHeader
            icon={SlidersHorizontal}
            title="常规"
            hint="语言与系统"
          />
          <SettingsRows>
            {/* 语言：中文 / English，立即切换并记住选择 */}
            <SettingsInfoRow title="界面语言">
              <div
                data-i18n-ignore
                role="group"
                aria-label="界面语言"
                className={s1SegmentedClass}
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
                    s1SegmentButtonClass,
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
                    s1SegmentButtonClass,
                    language === 'en'
                      ? 'bg-white text-black shadow'
                      : 'text-zinc-300 hover:text-white'
                  )}
                >
                  English
                </button>
              </div>
            </SettingsInfoRow>

            {/* 快捷键：从主界面侧栏移入设置，作为设置里的一个入口 */}
            <SettingsInfoRow title="键盘快捷键">
              <button
                type="button"
                onClick={() => onShowShortcuts?.()}
                className={s1ButtonSecondaryClass}
              >
                <Keyboard size={15} />
                查看快捷键
              </button>
            </SettingsInfoRow>

            {/* 系统集成：托盘 / 开机自启 */}
            <SettingsInfoRow
              title="关闭窗口时最小化到托盘"
              description="关闭后继续在托盘运行"
            >
              <ToggleSwitch
                checked={closeToTray}
                onChange={() => void handleToggleCloseToTray()}
                disabled={systemBusy !== null}
                color={primaryColor}
                label="关闭到托盘"
              />
            </SettingsInfoRow>
            <SettingsInfoRow title="开机自动启动">
              <ToggleSwitch
                checked={autostart}
                onChange={() => void handleToggleAutostart()}
                disabled={systemBusy !== null}
                color={primaryColor}
                label="开机自启"
              />
            </SettingsInfoRow>
          </SettingsRows>
        </div>
      </SettingsPanel>

      <SettingsPanel>
        <div data-testid="settings-advanced-maintenance-card">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((open) => !open)}
            className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex w-full items-center justify-between gap-3 text-left"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <Wrench size={19} className="shrink-0 text-[color:var(--primary-color)]" />
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold leading-tight tracking-[0.005em] text-white">
                  高级维护
                </span>
                <span className="mt-1 block text-[11.5px] font-normal text-zinc-500">
                  自动监听、备份与清理
                </span>
              </span>
            </span>
            <ChevronDown
              size={18}
              className={cn(
                'shrink-0 text-zinc-500 transition-transform duration-200',
                advancedOpen && 'rotate-180'
              )}
            />
          </button>

          {advancedOpen && (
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
          )}
        </div>
      </SettingsPanel>
    </>
  )
}
