import { Check, Copy, Sparkles } from 'lucide-react'
import type { LibraryPromptItem } from '../../config/libraryPrompts'
import { cn } from '../../utils/cn'
import {
  SettingsCardHeader,
  SettingsPanel,
  SettingsRows,
  SettingsInfoRow,
} from './SettingsContent'
import { s1ButtonSecondaryClass } from './settingsContentClasses'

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
        <SettingsRows>
          {libraryPromptItems.map((item) => {
            const copied = copiedLibraryPromptId === item.id
            return (
              <SettingsInfoRow
                key={item.id}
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
                    s1ButtonSecondaryClass,
                    copied && 'text-emerald-300'
                  )}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? '已复制' : '复制'}
                </button>
              </SettingsInfoRow>
            )
          })}
        </SettingsRows>
      </div>
    </SettingsPanel>
  )
}
