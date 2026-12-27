import { BookOpen, Sparkles } from 'lucide-react'
import { SettingCard } from './index'
import { GUIDE_SECTIONS } from '../../config/settingsGuide'
import { MOD_KEY_LABEL } from '../../utils/platform'

const sectionTitleClass =
  'text-[16px] font-semibold text-white mb-4 flex items-center gap-2 tracking-[-0.01em]'

export default function SettingsGuideTab({ primaryColor }: { primaryColor: string }) {
  return (
    <div data-testid="settings-guide" className="space-y-6">
      {GUIDE_SECTIONS.map((section, index) => (
        <SettingCard key={section.title}>
          <div className="p-6">
            <h3 className={sectionTitleClass}>
              {index === 0 ? (
                <BookOpen size={20} style={{ color: primaryColor }} />
              ) : (
                <Sparkles size={20} style={{ color: primaryColor }} />
              )}
              {section.title}
            </h3>
            <ul className="space-y-3.5">
              {section.items.map((item) => (
                <li key={item.title} className="flex gap-3">
                  <span
                    className="mt-[7px] h-1.5 w-1.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: primaryColor }}
                  />
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-zinc-200">{item.title}</p>
                    <p className="text-[12px] text-zinc-500 leading-relaxed mt-0.5">{item.desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </SettingCard>
      ))}

      <p className="px-1 text-[12px] text-zinc-600">
        {`完整的键盘快捷键：按 ${MOD_KEY_LABEL} / 打开快捷键帮助。`}
      </p>
    </div>
  )
}
