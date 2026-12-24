import { Scaling } from 'lucide-react'
import { useThemeStore, selectPrimaryColor } from '../../stores/themeStore'
import { UI_SCALE_CONFIG, UI_SCALE_ORDER, useUiStore } from '../../stores/uiStore'
import { cn } from '../../utils/cn'
import { SettingCard } from './index'
import Tooltip from '../Tooltip'

export default function UiScaleSection() {
  const uiScale = useUiStore((s) => s.scale)
  const setUiScale = useUiStore((s) => s.setScale)
  const primaryColor = useThemeStore(selectPrimaryColor)

  const sectionTitleClass =
    'text-[16px] font-semibold text-white mb-4 flex items-center gap-2 tracking-[-0.01em]'

  return (
    /* 界面缩放 */
    <SettingCard>
      <div className="p-6">
        <h3 className={sectionTitleClass}>
          <Scaling size={20} style={{ color: primaryColor }} />
          界面缩放
        </h3>
        <div className="flex flex-wrap items-center gap-2.5">
          {UI_SCALE_ORDER.map((id, index) => {
            const cfg = UI_SCALE_CONFIG[id]
            const isSelected = uiScale === id
            return (
              <Tooltip
                key={id}
                label={`${cfg.label} · ${cfg.description}`}
                side="bottom"
                align={
                  index === 0 ? 'left' : index === UI_SCALE_ORDER.length - 1 ? 'right' : 'center'
                }
              >
                <button
                  type="button"
                  onClick={() => setUiScale(id)}
                  aria-label={`界面缩放 ${cfg.label}`}
                  aria-pressed={isSelected}
                  className={cn(
                    'hit-expand [--hit-expand:4px] m3-state gravity-press-soft w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0',
                    'bg-[var(--surface-2)] transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                    'hover:scale-110 active:scale-95',
                    isSelected
                      ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)]'
                      : 'opacity-85 hover:opacity-100'
                  )}
                >
                  <span
                    className="font-bold leading-none"
                    style={{
                      color: isSelected ? primaryColor : '#a1a1aa',
                      fontSize: `${Math.max(11, Math.round(15 * cfg.zoom))}px`,
                    }}
                  >
                    A
                  </span>
                </button>
              </Tooltip>
            )
          })}
          <span className="ml-1 text-xs text-zinc-500">
            {UI_SCALE_CONFIG[uiScale].label} · {UI_SCALE_CONFIG[uiScale].description}
          </span>
        </div>
      </div>
    </SettingCard>
  )
}
