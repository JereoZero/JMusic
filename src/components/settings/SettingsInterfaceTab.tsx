import { Palette } from 'lucide-react'
import BackgroundSettingsCard from './BackgroundSettingsCard'
import ThemeColorSection from './ThemeColorSection'
import UiScaleSection from './UiScaleSection'
import { SettingsCardHeader, SettingsPanel, SettingsRows } from './SettingsContent'

/** 设置 → 界面：背景主题、主题色与界面缩放 */
export default function SettingsInterfaceTab() {
  return (
    <>
      <BackgroundSettingsCard />

      <SettingsPanel>
        <div data-testid="appearance-card">
          <SettingsCardHeader
            icon={Palette}
            title="主题色与界面缩放"
            hint="主题色与缩放"
          />
          <SettingsRows>
            <ThemeColorSection />
            <UiScaleSection />
          </SettingsRows>
        </div>
      </SettingsPanel>
    </>
  )
}
