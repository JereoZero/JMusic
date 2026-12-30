import type { LibraryPromptItem } from '../../config/libraryPrompts'
import { SettingsAboutCard } from './SettingsAboutSection'
import SettingsGuideTab from './SettingsGuideTab'
import SettingsLibraryPromptCard from './SettingsLibraryPromptCard'
import SettingsUpdatesTab, { type SettingsUpdatesTabProps } from './SettingsUpdatesTab'

interface SettingsAboutHelpTabProps extends SettingsUpdatesTabProps {
  libraryPromptItems: readonly LibraryPromptItem[]
  copiedLibraryPromptId: LibraryPromptItem['id'] | null
  handleCopyLibraryPrompt: (item: LibraryPromptItem) => void
  onShowShortcuts?: () => void
}

/** 关于与帮助：常用提示词 → 关于 → 软件更新/数据保护/版本历史 → 使用指南与快捷键 */
export default function SettingsAboutHelpTab({
  libraryPromptItems,
  copiedLibraryPromptId,
  handleCopyLibraryPrompt,
  onShowShortcuts,
  ...updateProps
}: SettingsAboutHelpTabProps) {
  return (
    <>
      <SettingsLibraryPromptCard
        primaryColor={updateProps.primaryColor}
        libraryPromptItems={libraryPromptItems}
        copiedLibraryPromptId={copiedLibraryPromptId}
        handleCopyLibraryPrompt={handleCopyLibraryPrompt}
      />
      <SettingsAboutCard primaryColor={updateProps.primaryColor} />
      <SettingsUpdatesTab {...updateProps} />
      <SettingsGuideTab primaryColor={updateProps.primaryColor} onShowShortcuts={onShowShortcuts} />
    </>
  )
}
