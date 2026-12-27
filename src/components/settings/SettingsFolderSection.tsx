import { Check, Copy, Edit2, Folder, Library, Minus, Plus, RefreshCw } from 'lucide-react'
import type { LibraryPromptItem } from '../../config/libraryPrompts'
import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'
import ExpressiveProgress from '../ExpressiveProgress'
import Tooltip from '../Tooltip'
import { SettingCard, SettingRow } from './index'
import {
  settingsButtonDangerClass,
  settingsButtonPrimaryClass,
  settingsButtonSecondaryClass,
  settingsSectionTitleClass,
} from './settingsCardStyles'

interface SettingsFolderSectionProps {
  primaryColor: string
  musicFolder: string
  secondaryFolders: Array<{ name: string; target: string }>
  loading: boolean
  progressText: string | null
  percent: number
  cancellingScan: boolean
  libraryPromptItems: readonly LibraryPromptItem[]
  copiedLibraryPromptId: LibraryPromptItem['id'] | null
  handleRemoveSecondaryFolder: (index: number) => void
  handleSelectPrimaryFolder: () => void
  handleAddSecondaryFolder: () => void
  handleRescan: () => void
  handleCancelScan: () => void
  handleCopyLibraryPrompt: (item: LibraryPromptItem) => void
}

export default function SettingsFolderSection({
  primaryColor,
  musicFolder,
  secondaryFolders,
  loading,
  progressText,
  percent,
  cancellingScan,
  libraryPromptItems,
  copiedLibraryPromptId,
  handleRemoveSecondaryFolder,
  handleSelectPrimaryFolder,
  handleAddSecondaryFolder,
  handleRescan,
  handleCancelScan,
  handleCopyLibraryPrompt,
}: SettingsFolderSectionProps) {
  const sectionTitleClass = settingsSectionTitleClass
  const buttonPrimaryClass = settingsButtonPrimaryClass
  const buttonSecondaryClass = settingsButtonSecondaryClass
  const buttonDangerClass = settingsButtonDangerClass
  return (
    <>
      {/* 音乐文件夹（主文件夹 + 副文件夹） */}
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <Folder size={20} style={{ color: primaryColor }} />
            音乐文件夹
          </h3>
          <div className="space-y-3">
            <SettingRow title={musicFolder || '未设置'} description="主音乐文件夹">
              <span
                className="text-xs px-2 py-1 rounded-md font-medium"
                style={{
                  backgroundColor: `color-mix(in srgb, ${primaryColor} 15%, transparent)`,
                  color: primaryColor,
                }}
              >
                当前使用
              </span>
            </SettingRow>
            {secondaryFolders.map((folder, index) => (
              <SettingRow
                key={folder.name}
                title={folder.target}
                description={`副文件夹 ${index + 1}`}
              >
                <Tooltip label="移除这个副文件夹" side="top" align="right">
                  <button
                    onClick={() => handleRemoveSecondaryFolder(index)}
                    disabled={loading}
                    className={cn(
                      buttonDangerClass,
                      'px-3 dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]'
                    )}
                    aria-label={`删除副文件夹 ${folder.target}`}
                  >
                    <Minus size={16} />
                  </button>
                </Tooltip>
              </SettingRow>
            ))}
          </div>
          <p className="text-[11px] text-zinc-600 mt-3">
            副文件夹的歌曲会合并到本地音乐中，移除后歌曲从列表消失但不会删除文件。
          </p>
          <div className="flex flex-wrap gap-2 mt-4">
            <button
              onClick={handleSelectPrimaryFolder}
              className={buttonPrimaryClass}
              style={{
                backgroundColor: primaryColor,
                color: getOnPrimary(primaryColor),
              }}
            >
              <Edit2 size={14} />
              更改主文件夹
            </button>
            <button
              onClick={handleAddSecondaryFolder}
              disabled={loading}
              className={buttonSecondaryClass}
            >
              <Plus size={14} />
              添加副文件夹
            </button>
            <button onClick={handleRescan} disabled={loading} className={buttonSecondaryClass}>
              <RefreshCw size={14} className={cn(loading && 'animate-spin')} />
              重新扫描
            </button>
          </div>
          {loading && progressText && (
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between gap-3 text-xs text-zinc-400">
                <span className="min-w-0 flex-1 truncate">{progressText}</span>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {percent > 0 && <span className="text-zinc-500 tabular-nums">{percent}%</span>}
                  <button
                    type="button"
                    onClick={() => void handleCancelScan()}
                    disabled={cancellingScan}
                    className="m3-state gravity-press-soft px-2.5 h-6 rounded-full text-[11px] bg-white/[0.08] text-zinc-300 hover:text-white disabled:opacity-50"
                  >
                    {cancellingScan ? '正在取消…' : '取消扫描'}
                  </button>
                </div>
              </div>
              <ExpressiveProgress percent={percent > 0 ? percent : undefined} />
            </div>
          )}
        </div>
      </SettingCard>

      {/* 歌曲管理：初次使用栏位常驻，提供可复制给 AI 的提示词 */}
      <SettingCard>
        <div className="p-6" data-library-management-card>
          <h3 className={sectionTitleClass}>
            <Library size={20} style={{ color: primaryColor }} />
            歌曲管理
          </h3>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span
              data-library-prompt-tab
              className="rounded-full px-3 py-1 text-[12px] font-semibold"
              style={{
                backgroundColor: `color-mix(in srgb, ${primaryColor} 18%, transparent)`,
                color: primaryColor,
              }}
            >
              初次使用
            </span>
            <span className="text-[11px] text-zinc-500">
              常用提示词，点击右侧按钮复制给 AI；后续会继续补充。
            </span>
          </div>
          <div className="space-y-3">
            {libraryPromptItems.map((item) => {
              const copied = copiedLibraryPromptId === item.id
              return (
                <div
                  key={item.id}
                  data-library-prompt={item.id}
                  className="flex items-start justify-between gap-4 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-zinc-100">{item.title}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                      {item.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyLibraryPrompt(item)}
                    aria-label={`复制${item.title}提示词`}
                    data-library-prompt-copy={item.id}
                    className={cn(
                      buttonSecondaryClass,
                      '!h-9 !px-3.5 flex-shrink-0',
                      copied && 'text-emerald-300'
                    )}
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? '已复制' : '复制'}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      </SettingCard>
    </>
  )
}
