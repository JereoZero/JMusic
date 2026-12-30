import { PRIMARY_COLOR_CSS_VAR } from '../../config/themes'
import { UI_SCALE_CONFIG, UI_SCALE_ORDER, useUiStore } from '../../stores/uiStore'
import { cn } from '../../utils/cn'
import { SettingsInfoRow } from './SettingsContent'
import Tooltip from '../Tooltip'

export default function UiScaleSection() {
  const uiScale = useUiStore((s) => s.scale)
  const setUiScale = useUiStore((s) => s.setScale)
  const primaryColor = PRIMARY_COLOR_CSS_VAR

  return (
    <SettingsInfoRow
      title="界面缩放"
      description={`整体缩放界面元素（当前 ${UI_SCALE_CONFIG[uiScale].label}）`}
      align="center"
    >
      <div className="flex flex-wrap items-center justify-start gap-2.5">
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
                  'hit-expand [--hit-expand:4px] m3-state gravity-press-soft w-10 h-10 rounded-full flex items-center justify-center shrink-0',
                  'dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] bg-[var(--surface-2)]',
                  'ring-2 ring-offset-2 ring-offset-[var(--surface-1)]',
                  isSelected ? 'ring-white' : 'ring-transparent opacity-85 hover:opacity-100'
                )}
              >
                <span
                  className="font-bold leading-none transition-colors duration-200"
                  style={{
                    color: isSelected ? primaryColor : '#a1a1aa',
                    fontSize: `${Math.max(12, Math.round(16 * cfg.zoom))}px`,
                  }}
                >
                  A
                </span>
              </button>
            </Tooltip>
          )
        })}
      </div>
    </SettingsInfoRow>
  )
}
