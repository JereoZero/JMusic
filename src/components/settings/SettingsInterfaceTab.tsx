import BackgroundSettingsCard from './BackgroundSettingsCard'
import ThemeColorSection from './ThemeColorSection'
import UiScaleSection from './UiScaleSection'

export default function SettingsInterfaceTab() {
  return (
    <>
      {/* 主题设置放在界面页最前面 */}
      <BackgroundSettingsCard />

      <ThemeColorSection />

      <UiScaleSection />
    </>
  )
}
