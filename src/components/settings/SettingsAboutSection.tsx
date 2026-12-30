import {
  CheckCircle,
  Copy,
  FileText,
  FolderOpen,
  Info,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'
import * as api from '../../api/modules'
import { APP_CONFIG } from '../../config'
import { EDITION_PROFILE } from '@edition-profile'
import { UPDATE_PROMPT } from '../../config/updatePrompt'
import {
  BRIEF_VERSION_HISTORY,
  VERSION_HISTORY,
  VERSION_HISTORY_EN,
} from '../../config/versionHistory'
import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'
import { copyTextToClipboard } from '../../utils/clipboard'
import { SettingCard } from './index'
import { settingsSectionTitleClass } from './settingsCardStyles'

function GithubMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  )
}

function formatBackupSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

interface SettingsAboutSectionProps {
  primaryColor: string
  language: 'zh' | 'en'
  updateInfo: {
    hasUpdate: boolean
    latestVersion: string
    currentVersion: string
    isPrerelease?: boolean
    source?: string
    releaseNotes?: string
    releaseUrl?: string
    publishedAt?: string
  } | null
  isChecking: boolean
  updateError: string | null
  checkUpdate: (force?: boolean) => void | Promise<unknown>
  dataStatus: api.DataProtectionStatus | null
  latestDataBackup: api.DataProtectionStatus['backups'][number] | null
  dataBackupBusy: boolean
  dataFolderBusy: boolean
  handleBackupDatabaseNow: () => void
  handleOpenBackupFolder: () => void
}

export default function SettingsAboutSection({
  primaryColor,
  language,
  updateInfo,
  isChecking,
  updateError,
  checkUpdate,
  dataStatus,
  latestDataBackup,
  dataBackupBusy,
  dataFolderBusy,
  handleBackupDatabaseNow,
  handleOpenBackupFolder,
}: SettingsAboutSectionProps) {
  const sectionTitleClass = settingsSectionTitleClass
  const handleCopyUpdatePrompt = async () => {
    const ok = await copyTextToClipboard(UPDATE_PROMPT)
    if (ok) {
      toast.success('已复制更新指令，请粘贴给 AI')
    } else {
      toast.error('复制失败')
    }
  }
  const handleCopyRepository = async () => {
    const ok = await copyTextToClipboard(APP_CONFIG.repository)
    if (ok) {
      toast.success('已复制项目地址，请粘贴到浏览器打开')
    } else {
      toast.error('复制失败')
    }
  }
  return (
    <>
      {/* 关于 */}
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <Info size={20} className="text-blue-400" />
            关于
          </h3>
          <div className="space-y-3 text-sm">
            <div className="flex gap-2">
              <span className="text-zinc-600 w-20">应用名称</span>
              <span className="text-white font-medium">{EDITION_PROFILE.displayName}</span>
            </div>
            <div className="flex gap-2">
              <span className="text-zinc-600 w-20">版本</span>
              <span className="text-white">v{APP_CONFIG.version}</span>
            </div>
            <div className="flex gap-2">
              <span className="text-zinc-600 w-20">技术栈</span>
              <span className="text-white">Rust + Tauri 2 + React 19</span>
            </div>

            {/* 项目地址：只复制，由用户自行在浏览器打开 */}
            <div className="pt-2 space-y-2" data-testid="repository-section">
              <div className="flex items-center gap-2 text-xs text-zinc-500">
                <GithubMark size={14} />
                <span>GitHub 项目地址</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-zinc-300 break-all">{APP_CONFIG.repository}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyRepository()}
                  className="m3-state dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] inline-flex items-center gap-1.5 px-3.5 h-8 rounded-full bg-white/[0.06] text-zinc-300 hover:text-white text-xs"
                >
                  <Copy size={14} />
                  复制项目地址
                </button>
              </div>
            </div>

            <p className="text-zinc-600 pt-2">
              本地音乐播放器，支持歌词、mini 模式与 AI 白名单控制。
            </p>
          </div>
        </div>
      </SettingCard>

      {/* 软件更新 */}
      <SettingCard>
        <div className="p-6" data-testid="software-update-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={sectionTitleClass}>
              <RefreshCw size={20} className="text-orange-400" />
              软件更新
            </h3>
            <span className="text-xs text-zinc-500">当前版本 v{APP_CONFIG.version}</span>
          </div>
          <div className="mt-4 space-y-3 text-sm">
            <p className="text-zinc-300">让 AI 检查最新版本并帮你更新</p>
            <div data-testid="ai-install-section">
              <button
                type="button"
                onClick={() => void handleCopyUpdatePrompt()}
                className={cn(
                  'm3-state dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] inline-flex items-center gap-2 px-5 h-11 rounded-full text-sm font-semibold'
                )}
                style={{
                  backgroundColor: primaryColor,
                  color: getOnPrimary(primaryColor),
                }}
              >
                <Copy size={16} />
                复制给 AI 更新
              </button>
            </div>
            <p className="text-xs leading-relaxed text-zinc-500">
              复制后粘贴给
              AI：它会先确认当前电脑的系统与架构，核对最新有匹配安装包的版本，再检查本机已安装版本，并询问是否更新与安装方式。三个版本可同时使用，升级不会清空曲库。
            </p>

            <div
              className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-white/10 pt-3"
              data-testid="update-section"
            >
              {!updateInfo ? (
                <>
                  <button
                    onClick={() => checkUpdate(true)}
                    disabled={isChecking}
                    className={cn(
                      'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] inline-flex items-center gap-2 px-4 h-9 rounded-full text-sm',
                      'bg-white/[0.06] hover:bg-white/10 text-zinc-300 hover:text-white disabled:opacity-50'
                    )}
                  >
                    <RefreshCw size={15} className={cn(isChecking && 'animate-spin')} />
                    {isChecking ? '检查中...' : '检查更新'}
                  </button>
                  {!isChecking && !updateError && (
                    <span className="text-xs text-zinc-600">也可以点这里联网检查版本</span>
                  )}
                </>
              ) : updateInfo.hasUpdate ? (
                <div
                  className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm"
                  data-testid="update-available"
                >
                  <Sparkles size={16} className="text-yellow-400" />
                  <span className="text-white font-medium">
                    发现新版本 v{updateInfo.latestVersion}
                  </span>
                  <span className="text-zinc-600">(当前 v{updateInfo.currentVersion})</span>
                  <button
                    type="button"
                    onClick={() => checkUpdate(true)}
                    disabled={isChecking}
                    className="m3-state dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] inline-flex items-center gap-2 px-4 h-9 rounded-full text-sm text-zinc-400 hover:text-white bg-white/[0.06] disabled:opacity-50"
                  >
                    <RefreshCw size={14} className={cn(isChecking && 'animate-spin')} />
                    {isChecking ? '检查中...' : '重新检查'}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-500">
                  <CheckCircle size={16} className="text-green-400" />
                  <span>已是最新版本 v{updateInfo.currentVersion}</span>
                  <button
                    onClick={() => checkUpdate(true)}
                    disabled={isChecking}
                    className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] inline-flex items-center gap-1 rounded-full h-8 px-3 text-xs text-zinc-500 hover:text-zinc-200 bg-white/[0.04] disabled:opacity-50"
                  >
                    <RefreshCw size={12} className={cn(isChecking && 'animate-spin')} />
                    {isChecking ? '检查中...' : '重新检查'}
                  </button>
                </div>
              )}
            </div>
            {updateError && (
              <p className="text-xs text-zinc-500" data-testid="update-error-hint">
                暂时无法联网检查更新，可直接用上面的 AI 更新。
              </p>
            )}
          </div>
        </div>
      </SettingCard>

      {/* 更新与数据保护 */}
      <SettingCard>
        <div className="p-6" data-testid="data-protection-card">
          <h3 className={sectionTitleClass}>
            <ShieldCheck size={20} className="text-emerald-400" />
            更新与数据保护
          </h3>
          <div className="space-y-3 text-sm">
            <p className="text-zinc-400 leading-relaxed">
              检测到新版本时只提示、不自动安装。安装新版本（版本号变化或有数据库结构迁移）前，会先自动备份现有曲库数据；如果迁移失败，会隔离异常数据库并尝试恢复最近一份自动备份。
            </p>
            <div className="flex gap-2">
              <span className="text-zinc-600 w-20 shrink-0">备份位置</span>
              <span className="text-zinc-400 break-all">
                {dataStatus?.backup_dir ?? '音乐文件夹/.jlocal/backups'}
              </span>
            </div>
            <div className="flex gap-2">
              <span className="text-zinc-600 w-20 shrink-0">最近备份</span>
              <span className="text-zinc-400 break-all">
                {latestDataBackup
                  ? language === 'en'
                    ? `${latestDataBackup.file_name} (${formatBackupSize(latestDataBackup.size_bytes)}, ${latestDataBackup.created_at})`
                    : `${latestDataBackup.file_name}（${formatBackupSize(latestDataBackup.size_bytes)}，${latestDataBackup.created_at}）`
                  : '暂无备份'}
              </span>
            </div>
            <p className="text-xs text-zinc-600">
              {dataStatus?.auto_backup_enabled === false
                ? '自动备份未开启'
                : `升级前自动备份已开启 · 自动保留最近 ${dataStatus?.keep_count ?? 8} 份 · 手动备份不参与轮转`}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={handleBackupDatabaseNow}
                disabled={dataBackupBusy}
                className="m3-state dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] inline-flex items-center gap-2 px-4 h-9 rounded-full bg-white/[0.06] text-zinc-300 hover:text-white text-sm disabled:opacity-50"
              >
                <Save size={15} />
                {dataBackupBusy ? '备份中...' : '立即备份'}
              </button>
              <button
                onClick={handleOpenBackupFolder}
                disabled={dataFolderBusy}
                className="m3-state dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] inline-flex items-center gap-2 px-4 h-9 rounded-full bg-white/[0.06] text-zinc-300 hover:text-white text-sm disabled:opacity-50"
              >
                <FolderOpen size={15} />
                打开备份目录
              </button>
            </div>
          </div>
        </div>
      </SettingCard>

      {/* 版本历史 */}
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <FileText size={20} className="text-green-400" />
            版本历史
          </h3>
          <div className="space-y-4 text-sm max-h-80 overflow-y-auto">
            {(language === 'en' ? VERSION_HISTORY_EN : VERSION_HISTORY).map((entry, index) => (
              <div
                key={`${entry.version}-${index}`}
                className="border-l-2 pl-4"
                style={{ borderLeftColor: primaryColor }}
              >
                <p className="text-white font-medium">{entry.version}</p>
                <p className="text-xs text-zinc-600 mb-2">{entry.date}</p>
                <ul className="space-y-1 text-zinc-500">
                  {entry.changes.map((change, i) => (
                    <li key={i}>{change}</li>
                  ))}
                </ul>
              </div>
            ))}
            {language === 'zh' &&
              BRIEF_VERSION_HISTORY.map((entry, index) => (
                <div
                  key={`${entry.version}-${index}`}
                  className="border-l-2 border-[color:var(--hairline)] pl-3"
                >
                  <span className="text-zinc-500 text-xs">{entry.version}</span>
                  <span className="text-zinc-700 text-xs ml-2">— {entry.description}</span>
                </div>
              ))}
            {language === 'en' && (
              <p className="text-[11px] text-zinc-600 leading-relaxed">
                Older release notes are documented in CHANGELOG.md and README.md.
              </p>
            )}
          </div>
        </div>
      </SettingCard>
    </>
  )
}
