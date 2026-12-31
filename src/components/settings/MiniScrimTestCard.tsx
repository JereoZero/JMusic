import { useMiniScrimTestStore } from '../../stores/miniScrimTestStore'
import {
  MINI_SCRIM_CUSTOM_INDEX,
  MINI_SCRIM_LEVELS,
  resolveMiniScrimConfig,
} from '../../utils/miniScrim'
import { cn } from '../../utils/cn'
import { SettingCard } from './index'

interface MiniScrimTestCardProps {
  primaryColor: string
}

const PRESET_BUTTON_CLASS =
  'rounded-full border border-[color:var(--hairline)] bg-[var(--surface-0)] px-3 py-1.5 text-[11px] text-zinc-300 transition-colors hover:text-white'

export default function MiniScrimTestCard({ primaryColor }: MiniScrimTestCardProps) {
  const enabled = useMiniScrimTestStore((s) => s.enabled)
  const levelIndex = useMiniScrimTestStore((s) => s.levelIndex)
  const customTopPeak = useMiniScrimTestStore((s) => s.customTopPeak)
  const customBottomPeak = useMiniScrimTestStore((s) => s.customBottomPeak)
  const customLyricsPeak = useMiniScrimTestStore((s) => s.customLyricsPeak)
  const setEnabled = useMiniScrimTestStore((s) => s.setEnabled)
  const setLevelIndex = useMiniScrimTestStore((s) => s.setLevelIndex)
  const setCustomPeak = useMiniScrimTestStore((s) => s.setCustomPeak)
  const config = resolveMiniScrimConfig(levelIndex, {
    topPeak: customTopPeak,
    bottomPeak: customBottomPeak,
    lyricsPeak: customLyricsPeak,
  })

  const updateCustom = (key: 'top' | 'bottom' | 'lyrics', value: number) => {
    setCustomPeak(key, value)
    setLevelIndex(MINI_SCRIM_CUSTOM_INDEX)
  }

  return (
    <SettingCard>
      <div className="p-6" data-mini-scrim-test-card>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-[16px] font-semibold tracking-[-0.01em] text-white">
              小窗遮罩测试（临时）
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
              开启后进入小窗会用曲库里的多张本地封面预览，不改变真实播放队列。小窗中央出现测试
              HUD：按钮或键盘 [ / ] 切档，, / . 换封面，Esc 退出；小窗里也可按 Ctrl+Alt+Shift+T
              开关测试。测试完请把开关关掉。
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="小窗遮罩测试"
            onClick={() => setEnabled(!enabled)}
            className={cn(
              'relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors duration-200',
              !enabled && 'bg-[var(--surface-3)]'
            )}
            style={enabled ? { backgroundColor: primaryColor } : undefined}
          >
            <span
              className={cn(
                'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                enabled && 'translate-x-5'
              )}
            />
          </button>
        </div>

        <div className="mt-4 border-t border-[color:var(--hairline)] pt-4">
          <div className="flex flex-wrap gap-2">
            {MINI_SCRIM_LEVELS.map((level, index) => (
              <button
                key={level.id}
                type="button"
                onClick={() => setLevelIndex(index)}
                className={cn(
                  PRESET_BUTTON_CLASS,
                  levelIndex === index && 'border-transparent text-white'
                )}
                style={levelIndex === index ? { backgroundColor: primaryColor } : undefined}
                title={level.description}
              >
                {level.id} · {level.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setLevelIndex(MINI_SCRIM_CUSTOM_INDEX)}
              className={cn(
                PRESET_BUTTON_CLASS,
                levelIndex === MINI_SCRIM_CUSTOM_INDEX && 'border-transparent text-white'
              )}
              style={
                levelIndex === MINI_SCRIM_CUSTOM_INDEX
                  ? { backgroundColor: primaryColor }
                  : undefined
              }
            >
              自定义
            </button>
          </div>
          <p className="mt-2 text-[11px] text-zinc-500">
            当前峰值：顶带 {Math.round(config.topPeak * 100)}% · 底带{' '}
            {Math.round(config.bottomPeak * 100)}% · 歌词底带 {Math.round(config.lyricsPeak * 100)}%
          </p>
          {levelIndex === MINI_SCRIM_CUSTOM_INDEX && (
            <div className="mt-3 space-y-2">
              {(
                [
                  ['top', '顶带峰值', customTopPeak],
                  ['bottom', '底带峰值', customBottomPeak],
                  ['lyrics', '歌词底带峰值', customLyricsPeak],
                ] as const
              ).map(([key, label, value]) => (
                <label key={key} className="flex items-center gap-3 text-[11px] text-zinc-400">
                  <span className="w-20 shrink-0">{label}</span>
                  <input
                    type="range"
                    min={0.2}
                    max={0.9}
                    step={0.01}
                    value={value}
                    onChange={(event) => updateCustom(key, Number(event.target.value))}
                    className="min-w-0 flex-1 accent-white"
                  />
                  <span className="w-9 text-right text-zinc-300">{Math.round(value * 100)}%</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
    </SettingCard>
  )
}
