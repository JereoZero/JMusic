import { Folder, Library, Save, Search, Upload, X } from 'lucide-react'
import * as api from '../../api/modules'
import { getLanguage } from '../../stores/languageStore'
import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'
import { SettingCard, SettingRow } from './index'
import ToggleSwitch from './ToggleSwitch'
import {
  settingsButtonDangerClass,
  settingsButtonPrimaryClass,
  settingsButtonSecondaryClass,
  settingsSectionTitleClass,
} from './settingsCardStyles'

interface SettingsMaintenanceCardProps {
  primaryColor: string
  folderWatch: boolean
  systemBusy: string | null
  loading: boolean
  backupBusy: boolean
  backupPreview: api.BackupRestorePreview | null
  restorePrimary: string
  restoreSecondaries: Array<{ name: string; oldTarget: string; target: string }>
  missingSongs: api.MissingSong[] | null
  missingBusy: boolean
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
}

export default function SettingsMaintenanceCard({
  primaryColor,
  folderWatch,
  systemBusy,
  loading,
  backupBusy,
  backupPreview,
  restorePrimary,
  restoreSecondaries,
  missingSongs,
  missingBusy,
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
}: SettingsMaintenanceCardProps) {
  const sectionTitleClass = settingsSectionTitleClass
  const buttonPrimaryClass = settingsButtonPrimaryClass
  const buttonSecondaryClass = settingsButtonSecondaryClass
  const buttonDangerClass = settingsButtonDangerClass
  return (
    <>
      {/* 曲库维护：备份恢复、缺失歌曲、文件夹监听 */}
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <Library size={20} style={{ color: primaryColor }} />
            曲库维护
          </h3>
          <div className="space-y-3">
            <SettingRow
              title="自动监听音乐文件夹"
              description="默认每 30 分钟检查一次文件夹变化（网络盘、外置盘与机械硬盘会自动延长间隔），新增或删除音频后刷新曲库；启动和手动刷新不受影响"
            >
              <ToggleSwitch
                checked={folderWatch}
                onChange={() => void handleToggleFolderWatch()}
                disabled={systemBusy !== null}
                color={primaryColor}
                label="自动监听音乐文件夹"
              />
            </SettingRow>
            <SettingRow
              title="曲库备份 / 恢复"
              description="导出歌单、喜欢、隐藏、播放次数与历史为 JSON；恢复时可手动指定主文件夹与副文件夹，支持 Windows ↔ macOS 迁移"
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportBackup()}
                  disabled={backupBusy}
                  className={cn(
                    buttonSecondaryClass,
                    '!px-3 !py-1.5 dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]'
                  )}
                >
                  <Save size={14} />
                  导出备份
                </button>
                <button
                  type="button"
                  onClick={() => void handlePickBackup()}
                  disabled={backupBusy}
                  className={cn(
                    buttonSecondaryClass,
                    '!px-3 !py-1.5 dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]'
                  )}
                >
                  <Upload size={14} />
                  恢复备份
                </button>
              </div>
            </SettingRow>
            {backupPreview && (
              <div
                data-testid="backup-restore-panel"
                className="rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-0)] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">
                      恢复备份 v{backupPreview.app_version}
                    </p>
                    <p className="text-[11px] text-zinc-500 mt-1 break-all">
                      {`${backupPreview.total_songs} 首歌曲 · 歌单 ${backupPreview.playlist_count} 个 · 喜欢 ${backupPreview.liked_count} 首${
                        backupPreview.exported_at
                          ? ` · 导出于 ${new Date(backupPreview.exported_at).toLocaleString(
                              getLanguage() === 'en' ? 'en-US' : 'zh-CN'
                            )}`
                          : ''
                      }`}
                    </p>
                    <p
                      className="text-[11px] text-zinc-600 mt-0.5 truncate"
                      title={backupPreview.music_folder}
                    >
                      旧主文件夹：{backupPreview.music_folder || '未知'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closeBackupPreview}
                    disabled={backupBusy}
                    aria-label="取消恢复"
                    className="hit-expand [--hit-expand:4px] m3-state gravity-press w-7 h-7 rounded-full flex items-center justify-center text-zinc-500 hover:text-white bg-white/[0.06] flex-shrink-0"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-zinc-300">新主文件夹（必选）</span>
                    <button
                      type="button"
                      onClick={() => void handlePickRestorePrimary()}
                      disabled={backupBusy}
                      className="hit-expand-y [--hit-expand:6px] m3-state gravity-press-soft px-2.5 h-7 rounded-full text-[11px] bg-white/[0.06] text-zinc-300 hover:text-white flex-shrink-0"
                    >
                      <Folder size={12} className="inline mr-1 -mt-0.5" />
                      手动选择
                    </button>
                  </div>
                  <p
                    className={cn(
                      'mt-1.5 text-[12px] px-3 py-2 rounded-[10px] bg-[var(--surface-1)] border border-[color:var(--hairline)] break-all',
                      restorePrimary ? 'text-zinc-200' : 'text-zinc-600'
                    )}
                    title={restorePrimary}
                  >
                    {restorePrimary || '尚未选择主文件夹'}
                  </p>
                </div>

                {restoreSecondaries.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs text-zinc-300">副文件夹（按备份记录逐个手动找）</p>
                    {restoreSecondaries.map((item, index) => (
                      <div
                        key={`${item.name}-${index}`}
                        className="rounded-[10px] bg-[var(--surface-1)] border border-[color:var(--hairline)] p-2.5"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[12px] text-zinc-200 truncate">
                              副文件夹「{item.name}」
                            </p>
                            <p
                              className="text-[10px] text-zinc-600 truncate mt-0.5"
                              title={item.oldTarget}
                            >
                              旧位置：{item.oldTarget || '未知'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handlePickRestoreSecondary(index)}
                            disabled={backupBusy}
                            className="hit-expand-y [--hit-expand:6px] m3-state gravity-press-soft px-2.5 h-7 rounded-full text-[11px] bg-white/[0.06] text-zinc-300 hover:text-white flex-shrink-0"
                          >
                            选择新位置
                          </button>
                        </div>
                        <p
                          className={cn(
                            'mt-2 text-[11px] break-all',
                            item.target ? 'text-zinc-300' : 'text-amber-400/80'
                          )}
                          title={item.target}
                        >
                          {item.target || '未选择（对应歌曲将无法匹配）'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  <p className="text-[10px] text-zinc-600 leading-relaxed">
                    {`恢复时会扫描所选文件夹，并按相对路径重新关联喜欢 / 歌单 / 播放次数 / 历史；当前曲库数据会被覆盖。`}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleConfirmRestore()}
                    disabled={backupBusy || !restorePrimary.trim()}
                    className={cn(
                      buttonPrimaryClass,
                      '!px-3 !py-1.5 dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex-shrink-0 disabled:opacity-40'
                    )}
                    style={{
                      backgroundColor: primaryColor,
                      color: getOnPrimary(primaryColor),
                    }}
                  >
                    {backupBusy ? '恢复中…' : '开始恢复'}
                  </button>
                </div>
              </div>
            )}
            <SettingRow
              title="缺失歌曲重定位"
              description={
                missingSongs === null
                  ? '检查曲库中已不在磁盘上的歌曲，可在新目录中重新匹配并保留喜欢 / 歌单 / 播放次数与历史'
                  : missingSongs.length === 0
                    ? '未发现缺失歌曲'
                    : `发现 ${missingSongs.length} 首缺失歌曲（如「${missingSongs[0].title}」），可选择新位置重新匹配`
              }
            >
              <div className="flex items-center gap-2">
                {missingSongs !== null && missingSongs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleRelocateMissingSongs()}
                    disabled={missingBusy || backupBusy}
                    className={cn(
                      buttonPrimaryClass,
                      '!px-3 !py-1.5 dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]'
                    )}
                    style={{
                      backgroundColor: primaryColor,
                      color: getOnPrimary(primaryColor),
                    }}
                  >
                    <Search size={14} />
                    重新定位…
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCheckMissingSongs()}
                  disabled={missingBusy || backupBusy}
                  className={cn(
                    buttonSecondaryClass,
                    '!px-3 !py-1.5 dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]'
                  )}
                >
                  <Search size={14} className={cn(missingBusy && 'animate-pulse')} />
                  {missingSongs === null ? '检查' : '重新检查'}
                </button>
              </div>
            </SettingRow>
            <SettingRow title="播放历史" description="清空所有播放记录">
              <button
                onClick={handleClearPlayHistory}
                disabled={loading}
                className={buttonDangerClass}
              >
                清空
              </button>
            </SettingRow>
            <SettingRow title="隐藏列表" description="恢复所有隐藏的歌曲">
              <button
                onClick={handleClearHiddenSongs}
                disabled={loading}
                className={buttonDangerClass}
              >
                清空
              </button>
            </SettingRow>
          </div>
        </div>
      </SettingCard>
    </>
  )
}
