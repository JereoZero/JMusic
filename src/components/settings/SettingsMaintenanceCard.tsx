import { Folder, Save, Search, Upload, X } from 'lucide-react'
import * as api from '../../api/modules'
import { getLanguage } from '../../stores/languageStore'
import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'
import { SettingsInfoRow, SettingsRows } from './SettingsContent'
import ToggleSwitch from './ToggleSwitch'
import {
  s1ButtonDangerClass,
  s1ButtonPrimaryClass,
  s1ButtonSecondaryClass,
} from './settingsContentClasses'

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
  return (
    <div
      data-testid="settings-advanced-maintenance"
      className="mt-4 border-t border-white/[0.07] pt-2"
    >
      <SettingsRows>
        <SettingsInfoRow
          title="自动监听音乐文件夹"
          description="每 30 分钟检查一次变化"
        >
          <ToggleSwitch
            checked={folderWatch}
            onChange={() => void handleToggleFolderWatch()}
            disabled={systemBusy !== null}
            color={primaryColor}
            label="自动监听音乐文件夹"
          />
        </SettingsInfoRow>
        <SettingsInfoRow
          title="曲库备份 / 恢复"
          description="导出或恢复曲库数据"
          align="start"
        >
          <div className="flex flex-wrap items-center justify-start gap-2.5">
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              disabled={backupBusy}
              className={s1ButtonSecondaryClass}
            >
              <Save size={15} />
              导出备份
            </button>
            <button
              type="button"
              onClick={() => void handlePickBackup()}
              disabled={backupBusy}
              className={s1ButtonSecondaryClass}
            >
              <Upload size={15} />
              恢复备份
            </button>
          </div>
        </SettingsInfoRow>

        {backupPreview && (
          <div
            data-testid="backup-restore-panel"
            className="my-3 space-y-4 rounded-[18px] border border-[color:var(--hairline)] bg-[var(--surface-0)] p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-white">
                  恢复备份 v{backupPreview.app_version}
                </p>
                <p className="mt-1 break-all text-[11px] text-zinc-500">
                  {`${backupPreview.total_songs} 首歌曲 · 歌单 ${backupPreview.playlist_count} 个 · 喜欢 ${backupPreview.liked_count} 首${
                    backupPreview.exported_at
                      ? ` · 导出于 ${new Date(backupPreview.exported_at).toLocaleString(
                          getLanguage() === 'en' ? 'en-US' : 'zh-CN'
                        )}`
                      : ''
                  }`}
                </p>
                <p
                  className="mt-0.5 truncate text-[11px] text-zinc-600"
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
                className="hit-expand [--hit-expand:4px] m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] w-9 h-9 rounded-full flex items-center justify-center text-zinc-500 hover:text-white bg-white/[0.06] shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2.5">
              <span className="block text-[12.5px] text-zinc-300">新主文件夹（必选）</span>
              <p
                className={cn(
                  'text-[12.5px] px-4 py-3 rounded-[14px] bg-[var(--surface-1)] border border-[color:var(--hairline)] break-all',
                  restorePrimary ? 'text-zinc-200' : 'text-zinc-600'
                )}
                title={restorePrimary}
              >
                {restorePrimary || '尚未选择主文件夹'}
              </p>
              <button
                type="button"
                onClick={() => void handlePickRestorePrimary()}
                disabled={backupBusy}
                className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] inline-flex h-9 items-center gap-2 rounded-full bg-white/[0.07] px-4 text-[12.5px] text-zinc-200 hover:text-white shrink-0 disabled:opacity-50"
              >
                <Folder size={14} />
                手动选择
              </button>
            </div>

            {restoreSecondaries.length > 0 && (
              <div className="space-y-3">
                <p className="text-[12.5px] text-zinc-300">副文件夹（按备份记录逐个手动找）</p>
                {restoreSecondaries.map((item, index) => (
                  <div
                    key={`${item.name}-${index}`}
                    className="space-y-2.5 rounded-[14px] bg-[var(--surface-1)] border border-[color:var(--hairline)] p-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] text-zinc-200">
                        副文件夹「{item.name}」
                      </p>
                      <p
                        className="mt-1 truncate text-[11px] text-zinc-600"
                        title={item.oldTarget}
                      >
                        旧位置：{item.oldTarget || '未知'}
                      </p>
                    </div>
                    <p
                      className={cn(
                        'break-all text-[11.5px]',
                        item.target ? 'text-zinc-300' : 'text-amber-400/80'
                      )}
                      title={item.target}
                    >
                      {item.target || '未选择（对应歌曲将无法匹配）'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handlePickRestoreSecondary(index)}
                      disabled={backupBusy}
                      className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] inline-flex h-9 items-center rounded-full bg-white/[0.07] px-4 text-[12.5px] text-zinc-200 hover:text-white shrink-0 disabled:opacity-50"
                    >
                      选择新位置
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col items-start gap-3">
              <p className="text-[11.5px] leading-relaxed text-zinc-500">
                {`恢复时会扫描所选文件夹，并按相对路径重新关联喜欢 / 歌单 / 播放次数 / 历史；当前曲库数据会被覆盖。`}
              </p>
              <button
                type="button"
                onClick={() => void handleConfirmRestore()}
                disabled={backupBusy || !restorePrimary.trim()}
                className={cn(s1ButtonPrimaryClass, 'shrink-0')}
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

        <SettingsInfoRow
          title="缺失歌曲重定位"
          description={
            missingSongs === null
              ? '检查并重新匹配缺失歌曲'
              : missingSongs.length === 0
                ? '未发现缺失歌曲'
                : `发现 ${missingSongs.length} 首缺失歌曲`
          }
          align="start"
        >
          <div className="flex flex-wrap items-center justify-start gap-2.5">
            {missingSongs !== null && missingSongs.length > 0 && (
              <button
                type="button"
                onClick={() => void handleRelocateMissingSongs()}
                disabled={missingBusy || backupBusy}
                className={s1ButtonPrimaryClass}
                style={{
                  backgroundColor: primaryColor,
                  color: getOnPrimary(primaryColor),
                }}
              >
                <Search size={15} />
                重新定位…
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCheckMissingSongs()}
              disabled={missingBusy || backupBusy}
              className={s1ButtonSecondaryClass}
            >
              <Search size={15} className={cn(missingBusy && 'animate-pulse')} />
              {missingSongs === null ? '检查' : '重新检查'}
            </button>
          </div>
        </SettingsInfoRow>
        <SettingsInfoRow title="播放历史" description="清空所有播放记录">
          <button
            type="button"
            onClick={handleClearPlayHistory}
            disabled={loading}
            className={s1ButtonDangerClass}
          >
            清空
          </button>
        </SettingsInfoRow>
        <SettingsInfoRow title="隐藏列表" description="恢复所有隐藏的歌曲">
          <button
            type="button"
            onClick={handleClearHiddenSongs}
            disabled={loading}
            className={s1ButtonDangerClass}
          >
            清空
          </button>
        </SettingsInfoRow>
      </SettingsRows>
    </div>
  )
}
