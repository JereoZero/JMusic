import { useState } from 'react'
import {
  CheckCircle,
  Copy,
  FileText,
  FolderOpen,
  Info,
  Music2,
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
import { SettingsCardHeader, SettingsPanel } from './SettingsContent'
import { s1ButtonPrimaryClass, s1ButtonSecondaryClass } from './settingsContentClasses'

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

export interface SettingsAboutSectionProps {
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

export function SettingsAboutCard({ primaryColor = '#3b82f6' }: { primaryColor?: string }) {
  const handleCopyRepository = async () => {
    const ok = await copyTextToClipboard(APP_CONFIG.repository)
    if (ok) {
      toast.success('已复制项目地址，请粘贴到浏览器打开')
    } else {
      toast.error('复制失败')
    }
  }

  return (
    <SettingsPanel>
      <div data-testid="about-card">
        <SettingsCardHeader icon={Info} title="关于" hint="应用信息与项目地址" />

        <div className="flex items-start gap-3.5">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] text-white shadow-[0_8px_20px_rgba(0,0,0,0.3)]"
            style={{
              background: `linear-gradient(135deg, color-mix(in srgb, ${primaryColor} 82%, white), ${primaryColor})`,
            }}
            aria-hidden="true"
          >
            <Music2 size={21} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[16px] font-semibold tracking-[-0.01em] text-white">
                {EDITION_PROFILE.displayName}
              </p>
              <span
                className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                style={{
                  backgroundColor: `color-mix(in srgb, ${primaryColor} 16%, transparent)`,
                  color: primaryColor,
                }}
              >
                v{APP_CONFIG.version}
              </span>
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-500">
              本地音乐播放器，支持歌词、mini 模式与 AI 白名单控制。
            </p>
          </div>
        </div>

        {/* 项目地址：只复制，由用户自行在浏览器打开 */}
        <div
          className="mt-4 flex items-center justify-between gap-4 rounded-[16px] border border-white/[0.07] bg-white/[0.03] px-4 py-3.5"
          data-testid="repository-section"
        >
          <div className="min-w-0 flex-1 space-y-1.5">
            <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-zinc-500">
              <GithubMark size={15} />
              GitHub 项目地址
            </span>
            <p className="break-all text-[12px] leading-relaxed text-zinc-300">
              {APP_CONFIG.repository}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyRepository()}
            className={cn(s1ButtonSecondaryClass, 'shrink-0')}
          >
            <Copy size={15} />
            复制项目地址
          </button>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-white/[0.07] pt-3.5 text-[11.5px]">
          <div className="min-w-0">
            <dt className="text-zinc-600">版本</dt>
            <dd className="mt-0.5 text-zinc-300">v{APP_CONFIG.version}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-zinc-600">技术栈</dt>
            <dd className="mt-0.5 truncate text-zinc-300" title="Rust + Tauri 2 + React 19">
              Rust + Tauri 2 + React 19
            </dd>
          </div>
        </dl>
      </div>
    </SettingsPanel>
  )
}

export function SettingsSoftwareUpdateCard({
  primaryColor,
  updateInfo,
  isChecking,
  updateError,
  checkUpdate,
}: Pick<
  SettingsAboutSectionProps,
  'primaryColor' | 'updateInfo' | 'isChecking' | 'updateError' | 'checkUpdate'
>) {
  const handleCopyUpdatePrompt = async () => {
    const ok = await copyTextToClipboard(UPDATE_PROMPT)
    if (ok) {
      toast.success('已复制更新指令，请粘贴给 AI')
    } else {
      toast.error('复制失败')
    }
  }

  return (
    <SettingsPanel accent>
      <div data-testid="software-update-card">
        <SettingsCardHeader icon={RefreshCw} title="软件更新" hint="版本检查与 AI 更新" />

        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[28px] font-semibold leading-none tracking-[-0.02em] text-white">
              v{APP_CONFIG.version}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/20 bg-emerald-400/[0.08] px-2.5 py-1 text-[11px] text-emerald-300">
              {isChecking && !updateInfo ? (
                '正在检查更新…'
              ) : updateInfo?.hasUpdate ? (
                <>
                  <Sparkles size={12} />
                  发现新版本
                </>
              ) : updateInfo ? (
                <>
                  <CheckCircle size={12} />
                  已是最新版本 v{updateInfo.currentVersion}
                </>
              ) : (
                '启动时自动检查更新'
              )}
            </span>
          </div>
          <p className="mt-2.5 text-[11.5px] leading-relaxed text-zinc-500">
            <span>当前版本 v{APP_CONFIG.version}</span>
            <span className="mx-1.5 text-zinc-700">·</span>
            <span>启动时自动检查更新，发现新版本时只提示、不自动安装</span>
          </p>

          {updateInfo?.hasUpdate && (
            <div
              className="mt-3 flex flex-wrap items-center gap-2 rounded-[14px] border border-amber-400/20 bg-amber-400/[0.07] px-4 py-3 text-[12px]"
              data-testid="update-available"
            >
              <Sparkles size={15} className="text-yellow-400" />
              <span className="font-medium text-white">发现新版本 v{updateInfo.latestVersion}</span>
              <span className="text-zinc-500">(当前 v{updateInfo.currentVersion})</span>
            </div>
          )}

          {updateError && (
            <p className="mt-2.5 text-[11.5px] text-zinc-500" data-testid="update-error-hint">
              暂时无法联网检查更新，可直接用下方的 AI 更新。
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
          <div data-testid="ai-install-section">
            <button
              type="button"
              onClick={() => void handleCopyUpdatePrompt()}
              className={s1ButtonPrimaryClass}
              style={{
                backgroundColor: primaryColor,
                color: getOnPrimary(primaryColor),
              }}
            >
              <Copy size={15} />
              复制给 AI 更新
            </button>
          </div>
          <div data-testid="update-section">
            <button
              type="button"
              onClick={() => void checkUpdate(true)}
              disabled={isChecking}
              className={s1ButtonSecondaryClass}
            >
              <RefreshCw size={15} className={cn(isChecking && 'animate-spin')} />
              {isChecking ? '检查中...' : updateInfo ? '重新检查' : '检查更新'}
            </button>
          </div>
        </div>

        <div className="mt-4 border-t border-white/[0.07] pt-3.5">
          <p className="text-[12px] font-medium text-zinc-300">让 AI 检查最新版本并帮你更新</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-500">
            复制后粘贴给
            AI：它会先确认当前电脑的系统与架构，核对最新有匹配安装包的版本，再检查本机已安装版本，并询问是否更新与安装方式。三个版本可同时使用，升级不会清空曲库。
          </p>
        </div>
      </div>
    </SettingsPanel>
  )
}

export function SettingsDataProtectionCard({
  language,
  dataStatus,
  latestDataBackup,
  dataBackupBusy,
  dataFolderBusy,
  handleBackupDatabaseNow,
  handleOpenBackupFolder,
}: Pick<
  SettingsAboutSectionProps,
  | 'language'
  | 'dataStatus'
  | 'latestDataBackup'
  | 'dataBackupBusy'
  | 'dataFolderBusy'
  | 'handleBackupDatabaseNow'
  | 'handleOpenBackupFolder'
>) {
  return (
    <SettingsPanel>
      <div data-testid="data-protection-card">
        <SettingsCardHeader icon={ShieldCheck} title="更新与数据保护" hint="升级前自动备份" />
        <p className="text-[11.5px] leading-relaxed text-zinc-500">
          检测到新版本时只提示、不自动安装；安装新版本（版本号变化或有数据库结构迁移）前会自动备份现有曲库数据，迁移失败时隔离异常数据库并尝试恢复最近一份自动备份。
        </p>

        <div className="mt-4 space-y-2 rounded-[16px] border border-white/[0.065] bg-white/[0.025] px-4 py-3.5 text-[11.5px]">
          <div className="flex gap-2">
            <span className="w-16 shrink-0 text-zinc-600">备份位置</span>
            <span className="min-w-0 break-all text-zinc-400">
              {dataStatus?.backup_dir ?? '音乐文件夹/.jlocal/backups'}
            </span>
          </div>
          <div className="flex gap-2">
            <span className="w-16 shrink-0 text-zinc-600">最近备份</span>
            <span className="min-w-0 break-all text-zinc-400">
              {latestDataBackup
                ? language === 'en'
                  ? `${latestDataBackup.file_name} (${formatBackupSize(latestDataBackup.size_bytes)}, ${latestDataBackup.created_at})`
                  : `${latestDataBackup.file_name}（${formatBackupSize(latestDataBackup.size_bytes)}，${latestDataBackup.created_at}）`
                : '暂无备份'}
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3 border-t border-white/[0.07] pt-4">
          <p className="text-[11.5px] leading-relaxed text-zinc-500">
            {dataStatus?.auto_backup_enabled === false
              ? '自动备份未开启'
              : `升级前自动备份已开启 · 自动保留最近 ${dataStatus?.keep_count ?? 8} 份 · 手动备份不参与轮转`}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleBackupDatabaseNow}
              disabled={dataBackupBusy}
              className={s1ButtonSecondaryClass}
            >
              <Save size={15} />
              {dataBackupBusy ? '备份中...' : '立即备份'}
            </button>
            <button
              type="button"
              onClick={handleOpenBackupFolder}
              disabled={dataFolderBusy}
              className={s1ButtonSecondaryClass}
            >
              <FolderOpen size={15} />
              打开备份目录
            </button>
          </div>
        </div>
      </div>
    </SettingsPanel>
  )
}

export function SettingsVersionHistoryCard({
  primaryColor,
  language,
}: Pick<SettingsAboutSectionProps, 'primaryColor' | 'language'>) {
  const [expanded, setExpanded] = useState(false)

  return (
    <SettingsPanel>
      <div data-testid="version-history-card">
        <SettingsCardHeader
          icon={FileText}
          title="版本历史"
          hint={language === 'en' ? '用户可见更新' : '仅记录用户可见更新'}
        />
        <div
          className={cn(
            'relative space-y-3 overflow-y-auto text-sm',
            expanded ? 'max-h-[420px]' : 'max-h-[184px] overflow-hidden'
          )}
        >
          {(language === 'en' ? VERSION_HISTORY_EN : VERSION_HISTORY).map((entry, index) => (
            <div
              key={`${entry.version}-${index}`}
              className="border-l-2 pl-3.5"
              style={{ borderLeftColor: primaryColor }}
            >
              <div className="flex flex-wrap items-baseline gap-2">
                <p className="text-[12.5px] font-medium text-white">{entry.version}</p>
                <p className="text-[10.5px] text-zinc-600">{entry.date}</p>
              </div>
              <ul className="mt-1 space-y-0.5 text-[11px] leading-relaxed text-zinc-500">
                {entry.changes.map((change, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="text-zinc-700">·</span>
                    <span>{change}</span>
                  </li>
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
                <span className="text-xs text-zinc-500">{entry.version}</span>
                <span className="ml-2 text-xs text-zinc-600">— {entry.description}</span>
              </div>
            ))}
          {language === 'en' && (
            <p className="text-[11px] leading-relaxed text-zinc-600">
              Older release notes are documented in CHANGELOG.md and README.md.
            </p>
          )}
        </div>
        <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-3.5">
          <span className="text-[11px] text-zinc-600">保留全部历史条目</span>
          <button
            type="button"
            onClick={() => setExpanded((open) => !open)}
            className={cn(s1ButtonSecondaryClass, 'shrink-0')}
          >
            {expanded ? '收起版本历史' : '查看全部版本'}
          </button>
        </div>
      </div>
    </SettingsPanel>
  )
}

/** 兼容旧调用：关于 + 软件更新 + 数据保护 + 版本历史完整组合 */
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
  return (
    <>
      <SettingsAboutCard primaryColor={primaryColor} />
      <SettingsSoftwareUpdateCard
        primaryColor={primaryColor}
        updateInfo={updateInfo}
        isChecking={isChecking}
        updateError={updateError}
        checkUpdate={checkUpdate}
      />
      <SettingsDataProtectionCard
        language={language}
        dataStatus={dataStatus}
        latestDataBackup={latestDataBackup}
        dataBackupBusy={dataBackupBusy}
        dataFolderBusy={dataFolderBusy}
        handleBackupDatabaseNow={handleBackupDatabaseNow}
        handleOpenBackupFolder={handleOpenBackupFolder}
      />
      <SettingsVersionHistoryCard primaryColor={primaryColor} language={language} />
    </>
  )
}
