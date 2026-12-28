import SettingsAutoMixCard from '@automix-settings'
import BackgroundSettingsCard from './BackgroundSettingsCard'
import ThemeColorSection from './ThemeColorSection'
import UiScaleSection from './UiScaleSection'

interface SettingsInterfaceTabProps {
  primaryColor: string
  playbackBusy?: boolean
}

export default function SettingsInterfaceTab({
  primaryColor,
  playbackBusy = false,
}: SettingsInterfaceTabProps) {
  return (
    <>
      {/* 主题设置放在视听页最前面（视觉），AutoMix 作为听觉选项放在底部 */}
      <BackgroundSettingsCard />

      <ThemeColorSection />

      <UiScaleSection />

      <SettingsAutoMixCard primaryColor={primaryColor} disabled={playbackBusy} />
    </>
  )
}
