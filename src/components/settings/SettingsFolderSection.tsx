import { Edit2, Minus, Plus, RefreshCw } from 'lucide-react'
import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'
import ExpressiveProgress from '../ExpressiveProgress'
import Tooltip from '../Tooltip'
import { SettingsInfoRow, SettingsRows } from './SettingsContent'
import {
  s1ButtonDangerClass,
  s1ButtonPrimaryClass,
  s1ButtonSecondaryClass,
} from './settingsContentClasses'

interface SettingsFolderSectionProps {
  primaryColor: string
  musicFolder: string
  secondaryFolders: Array<{ name: string; target: string }>
  loading: boolean
  progressText: string | null
  percent: number
  cancellingScan: boolean
  handleRemoveSecondaryFolder: (index: number) => void
  handleSelectPrimaryFolder: () => void
  handleAddSecondaryFolder: () => void
  handleRescan: () => void
  handleCancelScan: () => void
}

export default function SettingsFolderSection({
  primaryColor,
  musicFolder,
  secondaryFolders,
  loading,
  progressText,
  percent,
  cancellingScan,
  handleRemoveSecondaryFolder,
  handleSelectPrimaryFolder,
  handleAddSecondaryFolder,
  handleRescan,
  handleCancelScan,
}: SettingsFolderSectionProps) {
  return (
    <div data-testid="settings-music-library">
      <SettingsRows>
        <SettingsInfoRow
          title={
            <span className="block truncate text-[13px] font-medium" title={musicFolder}>
              {musicFolder || '未设置'}
            </span>
          }
        >
          <span
            className="rounded-full px-3 py-1 text-[11.5px] font-medium"
            style={{
              backgroundColor: `color-mix(in srgb, ${primaryColor} 15%, transparent)`,
              color: primaryColor,
            }}
          >
            当前使用
          </span>
        </SettingsInfoRow>
        {secondaryFolders.map((folder, index) => (
          <SettingsInfoRow
            key={folder.name}
            title={
              <span className="block truncate text-[13px] font-medium" title={folder.target}>
                {folder.target}
              </span>
            }
          >
            <Tooltip label="移除这个副文件夹（不会删除磁盘文件）" side="top" align="right">
              <button
                type="button"
                onClick={() => handleRemoveSecondaryFolder(index)}
                disabled={loading}
                className={cn(s1ButtonDangerClass, 'w-10 px-0')}
                aria-label={`删除副文件夹 ${folder.target}`}
              >
                <Minus size={16} />
              </button>
            </Tooltip>
          </SettingsInfoRow>
        ))}
      </SettingsRows>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5 border-t border-white/[0.07] pt-4">
        <button
          type="button"
          onClick={handleRescan}
          disabled={loading}
          className={s1ButtonPrimaryClass}
          style={{
            backgroundColor: primaryColor,
            color: getOnPrimary(primaryColor),
          }}
        >
          <RefreshCw size={15} className={cn(loading && 'animate-spin')} />
          重新扫描
        </button>
        <button
          type="button"
          onClick={handleSelectPrimaryFolder}
          className={s1ButtonSecondaryClass}
        >
          <Edit2 size={15} />
          更改主文件夹
        </button>
        <button
          type="button"
          onClick={handleAddSecondaryFolder}
          disabled={loading}
          className={s1ButtonSecondaryClass}
        >
          <Plus size={15} />
          添加副文件夹
        </button>
      </div>

      {loading && progressText && (
        <div className="mt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3 text-[12px] text-zinc-400">
            <span className="min-w-0 flex-1 truncate">{progressText}</span>
            <div className="flex shrink-0 items-center gap-2.5">
              {percent > 0 && <span className="tabular-nums text-zinc-500">{percent}%</span>}
              <button
                type="button"
                onClick={() => void handleCancelScan()}
                disabled={cancellingScan}
                className="m3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] h-8 rounded-full bg-white/[0.08] px-4 text-[12px] text-zinc-300 hover:text-white disabled:opacity-50"
              >
                {cancellingScan ? '正在取消…' : '取消扫描'}
              </button>
            </div>
          </div>
          <ExpressiveProgress percent={percent > 0 ? percent : undefined} />
        </div>
      )}
    </div>
  )
}
