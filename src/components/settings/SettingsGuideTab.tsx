import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { GUIDE_SECTIONS } from '../../config/settingsGuide'
import { MOD_KEY_LABEL } from '../../utils/platform'
import { cn } from '../../utils/cn'
import { SettingsCardHeader, SettingsPanel } from './SettingsContent'
import { s1SegmentButtonClass, s1SegmentedClass } from './settingsContentClasses'

export default function SettingsGuideTab({ primaryColor }: { primaryColor: string }) {
  const [activeTitle, setActiveTitle] = useState(GUIDE_SECTIONS[0]?.title ?? '基础使用')
  const section = GUIDE_SECTIONS.find((item) => item.title === activeTitle) ?? GUIDE_SECTIONS[0]

  if (!section) return null

  return (
    <SettingsPanel>
      <div data-testid="settings-guide">
        <SettingsCardHeader
          icon={BookOpen}
          title="使用指南"
          hint="基础使用与特色功能"
        />
        <div
          role="tablist"
          aria-label="使用指南分类"
          className={cn(s1SegmentedClass, 'mt-1 w-fit')}
        >
          {GUIDE_SECTIONS.map((item) => {
            const active = item.title === section.title
            return (
              <button
                key={item.title}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTitle(item.title)}
                className={cn(
                  s1SegmentButtonClass,
                  active ? 'font-semibold' : 'text-zinc-400 hover:text-white'
                )}
                style={
                  active
                    ? { backgroundColor: primaryColor, color: '#fff' }
                    : undefined
                }
              >
                {item.title}
              </button>
            )
          })}
        </div>

        <ul className="mt-5 space-y-4">
          {section.items.map((item) => (
            <li key={item.title} className="flex gap-3">
              <span
                className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: primaryColor }}
              />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-zinc-200">{item.title}</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-500">{item.desc}</p>
              </div>
            </li>
          ))}
        </ul>

        <p className="mt-4 border-t border-white/[0.07] pt-3.5 text-[11.5px] text-zinc-600">
          {`完整的键盘快捷键：按 ${MOD_KEY_LABEL} / 打开快捷键帮助。`}
        </p>
      </div>
    </SettingsPanel>
  )
}
