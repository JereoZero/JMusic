import { Check, Copy, Sparkles } from 'lucide-react'
import type { LibraryPromptItem } from '../../config/libraryPrompts'
import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'
import { SettingsCardHeader, SettingsPanel, SettingsInfoRow } from './SettingsContent'
import { s1ButtonPrimaryClass, s1ButtonSecondaryClass } from './settingsContentClasses'

interface SettingsLibraryPromptCardProps {
  primaryColor: string
  libraryPromptItems: readonly LibraryPromptItem[]
  copiedLibraryPromptId: LibraryPromptItem['id'] | null
  handleCopyLibraryPrompt: (item: LibraryPromptItem) => void
}

/** 关于与帮助 → 初次使用：从原通用页「歌曲管理」迁入，常驻提供可复制给 AI 的提示词。 */
export default function SettingsLibraryPromptCard({
  primaryColor,
  libraryPromptItems,
  copiedLibraryPromptId,
  handleCopyLibraryPrompt,
}: SettingsLibraryPromptCardProps) {
  return (
    <SettingsPanel>
      <div data-library-management-card>
        <SettingsCardHeader
          icon={Sparkles}
          title="常用提示词"
          hint="复制给 AI 处理曲库问题，后续会继续补充"
        />
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span
            data-library-prompt-tab
            className="rounded-full px-3 py-1 text-[11.5px] font-semibold"
            style={{
              backgroundColor: `color-mix(in srgb, ${primaryColor} 18%, transparent)`,
              color: primaryColor,
            }}
          >
            初次使用
          </span>
        </div>
        <div data-library-prompt-grid className="grid grid-cols-2 gap-5">
          {libraryPromptItems.map((item, index) => {
            const copied = copiedLibraryPromptId === item.id
            const isPrimaryAction = index === 0
            const copyLabel = item.id === 'repair' ? '复制给 AI 修复' : '复制给 AI 了解功能'
            return (
              <div
                key={item.id}
                className={cn('min-w-0', index > 0 && 'border-l border-white/[0.07] pl-5')}
              >
                <SettingsInfoRow
                  title={
                    <span data-library-prompt={item.id} className="text-[13px]">
                      {item.title}
                    </span>
                  }
                  description={item.description}
                >
                  <button
                    type="button"
                    onClick={() => void handleCopyLibraryPrompt(item)}
                    aria-label={`复制${item.title}提示词`}
                    data-library-prompt-copy={item.id}
                    className={cn(
                      isPrimaryAction ? s1ButtonPrimaryClass : s1ButtonSecondaryClass,
                      copied && !isPrimaryAction && 'text-emerald-300'
                    )}
                    style={
                      isPrimaryAction
                        ? { backgroundColor: primaryColor, color: getOnPrimary(primaryColor) }
                        : undefined
                    }
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? '已复制' : copyLabel}
                  </button>
                </SettingsInfoRow>
              </div>
            )
          })}
        </div>
      </div>
    </SettingsPanel>
  )
}
