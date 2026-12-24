import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Palette, Pipette, Sparkles } from 'lucide-react'
import { colord } from 'colord'
import {
  ADAPTIVE_THEME_ID,
  CUSTOM_THEME_ID,
  DEFAULT_CUSTOM_COLOR,
  DEFAULT_THEME_ID,
  THEME_ORDER,
  THEMES,
  ensureReadableAccent,
  getOnPrimary,
  type ThemeId,
} from '../../config/themes'
import { useBackgroundStore } from '../../stores/backgroundStore'
import { useThemeStore, selectPrimaryColor } from '../../stores/themeStore'
import { cn } from '../../utils/cn'
import { SettingCard } from './index'
import Tooltip from '../Tooltip'

/** 主题色块 hover 时的文字简介（色块本身不带文字标签） */
const THEME_HINTS: Record<ThemeId, string> = {
  blue: '蓝色 · 默认配色，清爽耐看',
  orange: '珊瑚橙 · 更柔和的热烈感，白字清晰',
  neonGreen: '青绿 · 清爽通透，白字可读',
}
const CUSTOM_THEME_HINT = '自定义 · 点一下在按钮旁弹出配色盘，颜色随你选'
const ADAPTIVE_THEME_HINT = '随专辑 · 主色跟着当前歌曲封面的主色变，没封面时回退蓝色'

/** 自定义主题色备选色板：按钮旁的取色浮层使用，避免系统原生取色面板出现在窗口左下角 */
const CUSTOM_COLOR_PRESETS: Array<{ value: string; name: string }> = [
  { value: '#8b5cf6', name: '紫罗兰' },
  { value: '#7c3aed', name: '深紫' },
  { value: '#a855f7', name: '亮紫' },
  { value: '#d946ef', name: '洋红' },
  { value: '#ec4899', name: '玫红' },
  { value: '#f472b6', name: '桃粉' },
  { value: '#f43f5e', name: '玫瑰红' },
  { value: '#ef4444', name: '正红' },
  { value: '#fb7185', name: '珊瑚' },
  { value: '#f97316', name: '暖橙' },
  { value: '#f59e0b', name: '琥珀' },
  { value: '#fbbf24', name: '明黄' },
  { value: '#84cc16', name: '青柠' },
  { value: '#22c55e', name: '翠绿' },
  { value: '#10b981', name: '薄荷绿' },
  { value: '#14b8a6', name: '青色' },
  { value: '#06b6d4', name: '天青' },
  { value: '#0ea5e9', name: '天蓝' },
  { value: '#00acff', name: '蓝色' },
  { value: '#6366f1', name: '靛蓝' },
  { value: '#2563eb', name: '宝蓝' },
  { value: '#64748b', name: '石板灰' },
  { value: '#78716c', name: '暖灰' },
  { value: '#e11d48', name: '绯红' },
]
const CUSTOM_PICKER_WIDTH = 264
const CUSTOM_PICKER_EST_HEIGHT = 252
const FREE_THEME_HINT = '自由选色 · 拖动色盘与色相，实时显示色号'
const FREE_PICKER_WIDTH = 288
const FREE_PICKER_EST_HEIGHT = 310
const FREE_COLOR_RAINBOW =
  'conic-gradient(from 210deg, #ff3b30, #ff9500, #ffcc00, #34c759, #00c7ff, #007aff, #af52de, #ff2d55, #ff3b30)'

export default function ThemeColorSection() {
  const currentThemeId = useThemeStore((s) => s.currentThemeId)
  const setTheme = useThemeStore((s) => s.setTheme)
  const customColor = useThemeStore((s) => s.customColor)
  const setCustomColor = useThemeStore((s) => s.setCustomColor)
  const adaptiveColor = useThemeStore((s) => s.adaptiveColor)
  const primaryColor = useThemeStore(selectPrimaryColor)
  const effectiveAdaptiveAccent = ensureReadableAccent(
    adaptiveColor ?? THEMES[DEFAULT_THEME_ID].primary
  )
  const effectiveCustomAccent = ensureReadableAccent(customColor || DEFAULT_CUSTOM_COLOR)
  const logoFollowTheme = useBackgroundStore((s) => s.logoFollowTheme)
  const setLogoFollowTheme = useBackgroundStore((s) => s.setLogoFollowTheme)

  // 自定义主题色取色浮层：挂在按钮正下方/正上方，替代会跑到窗口左下角的系统原生 <input type="color"> 面板
  const [customPickerOpen, setCustomPickerOpen] = useState(false)
  const [customPickerPos, setCustomPickerPos] = useState({ left: 0, top: 0 })
  const [customHexDraft, setCustomHexDraft] = useState(
    (useThemeStore.getState().customColor || DEFAULT_CUSTOM_COLOR).toUpperCase()
  )
  const customPickerBtnRef = useRef<HTMLButtonElement>(null)
  const customPickerPanelRef = useRef<HTMLDivElement>(null)
  // 第 6 个主题色选项：自由选色浮层（色相 + 饱和度/明度色盘，实时显示十六进制色号）
  const [freePickerOpen, setFreePickerOpen] = useState(false)
  const [freePickerPos, setFreePickerPos] = useState({ left: 0, top: 0 })
  const [lastCustomEntry, setLastCustomEntry] = useState<'preset' | 'free'>('preset')
  const [freeColorHex, setFreeColorHex] = useState(() => {
    const parsed = colord(useThemeStore.getState().customColor || DEFAULT_CUSTOM_COLOR)
    return (parsed.isValid() ? parsed.toHex() : DEFAULT_CUSTOM_COLOR).toLowerCase()
  })
  const [freeHsv, setFreeHsv] = useState(() => {
    const parsed = colord(useThemeStore.getState().customColor || DEFAULT_CUSTOM_COLOR)
    const hsv = parsed.isValid() ? parsed.toHsv() : colord(DEFAULT_CUSTOM_COLOR).toHsv()
    return { h: hsv.h, s: hsv.s, v: hsv.v }
  })
  const freePickerBtnRef = useRef<HTMLButtonElement>(null)
  const freePickerPanelRef = useRef<HTMLDivElement>(null)
  const freeColorAreaRef = useRef<HTMLDivElement>(null)

  // 把取色浮层贴在自定义按钮旁边：优先正下方居中，底部空间不够就翻到正上方，左右夹在视口内
  const positionCustomPicker = useCallback(() => {
    const btn = customPickerBtnRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const panel = customPickerPanelRef.current
    const width = panel?.offsetWidth || CUSTOM_PICKER_WIDTH
    const height = panel?.offsetHeight || CUSTOM_PICKER_EST_HEIGHT
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const left = Math.max(
      8,
      Math.min(rect.left + rect.width / 2 - width / 2, viewportW - width - 8)
    )
    let top = rect.bottom + 10
    if (top + height > viewportH - 8) {
      const above = rect.top - height - 10
      top = above >= 8 ? above : Math.max(8, viewportH - height - 8)
    }
    setCustomPickerPos({ left: Math.round(left), top: Math.round(top) })
  }, [])

  useLayoutEffect(() => {
    if (customPickerOpen) positionCustomPicker()
  }, [customPickerOpen, positionCustomPicker])

  const applyCustomThemeColor = useCallback(
    (value: string) => {
      const trimmed = value.trim()
      const candidate = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
      const parsed = colord(candidate)
      if (!parsed.isValid()) return
      const normalized = parsed.toHex()
      setCustomColor(normalized)
      setCustomHexDraft(normalized.toUpperCase())
    },
    [setCustomColor]
  )

  const handleToggleCustomPicker = useCallback(() => {
    if (customPickerOpen) {
      setCustomPickerOpen(false)
      return
    }
    // 与原行为保持一致：点自定义色块立刻切到 custom 并应用当前自定义色
    setFreePickerOpen(false)
    setLastCustomEntry('preset')
    setCustomColor(customColor || DEFAULT_CUSTOM_COLOR)
    setCustomHexDraft((customColor || DEFAULT_CUSTOM_COLOR).toUpperCase())
    positionCustomPicker()
    setCustomPickerOpen(true)
  }, [customPickerOpen, customColor, setCustomColor, positionCustomPicker])

  // 第 6 个选项（自由选色）浮层：定位逻辑与自定义色板一致，贴在按钮正下方 / 正上方
  const positionFreePicker = useCallback(() => {
    const btn = freePickerBtnRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const panel = freePickerPanelRef.current
    const width = panel?.offsetWidth || FREE_PICKER_WIDTH
    const height = panel?.offsetHeight || FREE_PICKER_EST_HEIGHT
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const left = Math.max(
      8,
      Math.min(rect.left + rect.width / 2 - width / 2, viewportW - width - 8)
    )
    let top = rect.bottom + 10
    if (top + height > viewportH - 8) {
      const above = rect.top - height - 10
      top = above >= 8 ? above : Math.max(8, viewportH - height - 8)
    }
    setFreePickerPos({ left: Math.round(left), top: Math.round(top) })
  }, [])

  useLayoutEffect(() => {
    if (freePickerOpen) positionFreePicker()
  }, [freePickerOpen, positionFreePicker])

  const applyFreeHsv = useCallback(
    (next: { h: number; s: number; v: number }) => {
      const hex = colord({ h: next.h, s: next.s, v: next.v }).toHex()
      setFreeHsv(next)
      setFreeColorHex(hex)
      applyCustomThemeColor(hex)
    },
    [applyCustomThemeColor]
  )

  const handleToggleFreePicker = useCallback(() => {
    if (freePickerOpen) {
      setFreePickerOpen(false)
      return
    }
    setCustomPickerOpen(false)
    setLastCustomEntry('free')
    const current = useThemeStore.getState().customColor || DEFAULT_CUSTOM_COLOR
    const parsed = colord(current)
    const base = parsed.isValid() ? parsed : colord(DEFAULT_CUSTOM_COLOR)
    const hsv = base.toHsv()
    const exactHex = base.toHex()
    setFreeHsv({ h: hsv.h, s: hsv.s, v: hsv.v })
    setFreeColorHex(exactHex)
    applyCustomThemeColor(exactHex)
    positionFreePicker()
    setFreePickerOpen(true)
  }, [freePickerOpen, applyCustomThemeColor, positionFreePicker])

  const updateFreeFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const area = freeColorAreaRef.current
      const rect = area?.getBoundingClientRect()
      const width = rect && rect.width > 0 ? rect.width : 224
      const height = rect && rect.height > 0 ? rect.height : 144
      const left = rect?.left ?? 0
      const top = rect?.top ?? 0
      const x = Number.isFinite(clientX) ? Math.max(0, Math.min(width, clientX - left)) : 0
      const y = Number.isFinite(clientY) ? Math.max(0, Math.min(height, clientY - top)) : 0
      const s = Math.round((x / width) * 100)
      const v = Math.round((1 - y / height) * 100)
      applyFreeHsv({ h: freeHsv.h, s, v })
    },
    [applyFreeHsv, freeHsv.h]
  )

  // 取色浮层：点外部 / Esc / 滚动或窗口缩放时关闭，避免 fixed 浮层与按钮错位
  useEffect(() => {
    if (!customPickerOpen) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (customPickerBtnRef.current?.contains(target)) return
      if (customPickerPanelRef.current?.contains(target)) return
      setCustomPickerOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setCustomPickerOpen(false)
      customPickerBtnRef.current?.focus()
    }
    const onViewportChange = () => setCustomPickerOpen(false)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportChange, true)
    }
  }, [customPickerOpen])

  // 自由选色浮层：与色板浮层同一套点外部 / Esc / 滚动 / 缩放关闭逻辑
  useEffect(() => {
    if (!freePickerOpen) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (freePickerBtnRef.current?.contains(target)) return
      if (freePickerPanelRef.current?.contains(target)) return
      setFreePickerOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setFreePickerOpen(false)
      freePickerBtnRef.current?.focus()
    }
    const onViewportChange = () => setFreePickerOpen(false)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportChange, true)
    }
  }, [freePickerOpen])

  const freeHex = freeColorHex
  const customHexCandidate = customHexDraft.trim().startsWith('#')
    ? customHexDraft.trim()
    : `#${customHexDraft.trim()}`
  const customHexValid = colord(customHexCandidate).isValid()
  const activeCustomColor = (customColor || DEFAULT_CUSTOM_COLOR).toLowerCase()

  const sectionTitleClass =
    'text-[16px] font-semibold text-white mb-4 flex items-center gap-2 tracking-[-0.01em]'

  return (
    <>
      {/* 主题色 */}
      <SettingCard>
        <div className="p-6">
          <h3 className={sectionTitleClass}>
            <Palette size={20} style={{ color: primaryColor }} />
            主题色
          </h3>
          <div className="flex items-center gap-3">
            {/* 随专辑：默认主题，排在第一位 */}
            <Tooltip label={ADAPTIVE_THEME_HINT} side="bottom" align="left">
              {(() => {
                const accent = effectiveAdaptiveAccent
                return (
                  <button
                    type="button"
                    onClick={() => setTheme(ADAPTIVE_THEME_ID)}
                    aria-label="随专辑变色"
                    aria-pressed={currentThemeId === ADAPTIVE_THEME_ID}
                    className={cn(
                      'hit-expand [--hit-expand:4px] m3-state gravity-press-soft w-9 h-9 rounded-full transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                      'hover:scale-110 active:scale-95 flex items-center justify-center',
                      currentThemeId === ADAPTIVE_THEME_ID
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)]'
                        : 'opacity-85 hover:opacity-100'
                    )}
                    style={{ backgroundColor: accent }}
                  >
                    <Sparkles size={15} style={{ color: getOnPrimary(accent) }} />
                  </button>
                )
              })()}
            </Tooltip>
            {THEME_ORDER.map((id: ThemeId) => {
              const theme = THEMES[id]
              const isSelected = currentThemeId === id
              return (
                <Tooltip key={id} label={THEME_HINTS[id]} side="bottom" align="center">
                  <button
                    type="button"
                    onClick={() => setTheme(id)}
                    aria-label={theme.name}
                    aria-pressed={isSelected}
                    className={cn(
                      'hit-expand [--hit-expand:4px] m3-state gravity-press-soft w-9 h-9 rounded-full transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                      'hover:scale-110 active:scale-95',
                      isSelected
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)]'
                        : 'opacity-85 hover:opacity-100'
                    )}
                    style={{ backgroundColor: ensureReadableAccent(theme.primary) }}
                  />
                </Tooltip>
              )
            })}
            {/* 自定义：点一下立刻应用当前自定义色，并在按钮旁弹出内置色板浮层 */}
            <Tooltip label={CUSTOM_THEME_HINT} side="bottom" align="center">
              <button
                ref={customPickerBtnRef}
                type="button"
                onClick={handleToggleCustomPicker}
                aria-label="自定义主题色"
                aria-haspopup="dialog"
                aria-expanded={customPickerOpen}
                className={cn(
                  'hit-expand [--hit-expand:4px] m3-state gravity-press-soft relative w-9 h-9 rounded-full cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                  'hover:scale-110 active:scale-95 flex items-center justify-center',
                  currentThemeId === CUSTOM_THEME_ID && lastCustomEntry === 'preset'
                    ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)]'
                    : 'opacity-85 hover:opacity-100'
                )}
                style={{ backgroundColor: effectiveCustomAccent }}
              >
                <Pipette size={15} style={{ color: getOnPrimary(effectiveCustomAccent) }} />
              </button>
            </Tooltip>
            {/* 第 6 个选项：自由选色（全色域色盘 + 色相，实时显示十六进制色号） */}
            <Tooltip label={FREE_THEME_HINT} side="bottom" align="center">
              <button
                ref={freePickerBtnRef}
                type="button"
                onClick={handleToggleFreePicker}
                aria-label="自由选色主题色"
                aria-haspopup="dialog"
                aria-expanded={freePickerOpen}
                className={cn(
                  'hit-expand [--hit-expand:4px] m3-state gravity-press-soft relative w-9 h-9 rounded-full cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                  'hover:scale-110 active:scale-95 flex items-center justify-center',
                  currentThemeId === CUSTOM_THEME_ID && lastCustomEntry === 'free'
                    ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)]'
                    : 'opacity-85 hover:opacity-100'
                )}
                style={{ background: FREE_COLOR_RAINBOW }}
              >
                <Palette
                  size={15}
                  className="text-white"
                  style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.45))' }}
                />
              </button>
            </Tooltip>
          </div>

          <div className="mt-4 flex items-start justify-between gap-4 border-t border-[color:var(--hairline)] pt-4">
            <div className="min-w-0">
              <p className="text-[12px] font-semibold text-white/90">Logo 跟随主题变色</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                默认关闭。开启后仅把 Logo 的非白色主色区域替换为当前主题色，白色图形保持不变。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={logoFollowTheme}
              aria-label="Logo 跟随主题变色"
              onClick={() => setLogoFollowTheme(!logoFollowTheme)}
              className={cn(
                'hit-expand-y [--hit-expand:8px] relative mt-0.5 h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60',
                !logoFollowTheme && 'bg-[var(--surface-3)]'
              )}
              style={logoFollowTheme ? { backgroundColor: primaryColor } : undefined}
            >
              <span
                className={cn(
                  'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                  logoFollowTheme && 'translate-x-5'
                )}
              />
            </button>
          </div>
        </div>
      </SettingCard>

      {/* 第 6 个选项 · 自由选色：全色域色盘 + 色相滑条，取色时实时显示十六进制色号 */}
      {freePickerOpen &&
        createPortal(
          <div
            ref={freePickerPanelRef}
            role="dialog"
            aria-label="自由选色主题色取色"
            data-no-drag
            className="theme-overlay fixed z-[140] w-[288px] rounded-[20px] border border-white/15 bg-[var(--surface-3)] p-3.5 text-white shadow-[0_24px_60px_-18px_rgba(0,0,0,0.9)] backdrop-blur-xl animate-menu-in"
            style={{ left: freePickerPos.left, top: freePickerPos.top }}
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">自由选色</span>
              <span className="text-[10px] text-zinc-400">拖动即实时应用</span>
            </div>
            <div
              ref={freeColorAreaRef}
              role="slider"
              tabIndex={0}
              aria-label="自由选色饱和度与明度"
              aria-valuetext={`${freeHex.toUpperCase()}`}
              className="free-color-area relative h-36 w-full cursor-crosshair touch-none overflow-hidden rounded-[12px] border border-white/10"
              style={{
                backgroundImage: `linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, hsl(${Math.round(freeHsv.h)} 100% 50%))`,
              }}
              onPointerDown={(e) => {
                if (typeof e.currentTarget.setPointerCapture === 'function') {
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId)
                  } catch {
                    // jsdom / 旧环境不支持指针捕获时忽略，仍可响应单次点击
                  }
                }
                updateFreeFromPointer(e.clientX, e.clientY)
              }}
              onPointerMove={(e) => {
                if (
                  typeof e.currentTarget.hasPointerCapture === 'function' &&
                  e.currentTarget.hasPointerCapture(e.pointerId)
                ) {
                  updateFreeFromPointer(e.clientX, e.clientY)
                }
              }}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45),0_2px_8px_rgba(0,0,0,0.55)]"
                style={{
                  left: `${freeHsv.s}%`,
                  top: `${100 - freeHsv.v}%`,
                  backgroundColor: freeHex,
                }}
              />
            </div>
            <div className="mt-3">
              <input
                type="range"
                min={0}
                max={360}
                step={1}
                value={Math.round(freeHsv.h)}
                aria-label="自由选色色相"
                onChange={(e) => {
                  const h = Number(e.target.value)
                  applyFreeHsv({ ...freeHsv, h })
                }}
                className="free-color-hue w-full cursor-pointer"
                style={{
                  background:
                    'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)',
                }}
              />
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-[var(--surface-2)] px-3 py-2">
              <span className="text-[11px] text-zinc-400">当前色号</span>
              <input
                type="text"
                readOnly
                aria-label="自由选色色号"
                value={freeHex.toUpperCase()}
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
                className="w-[92px] bg-transparent text-right text-[15px] font-semibold tracking-wide text-white tabular-nums outline-none select-text"
              />
            </div>
          </div>,
          document.body
        )}

      {/* 自定义主题色备选色板：fixed 挂 body，位置紧贴自定义按钮（正下方居中，空间不足翻到正上方） */}
      {customPickerOpen &&
        createPortal(
          <div
            ref={customPickerPanelRef}
            role="dialog"
            aria-label="自定义主题色取色"
            data-no-drag
            className="theme-overlay fixed z-[140] w-[264px] rounded-[20px] border border-white/15 bg-[var(--surface-3)] p-3.5 text-white shadow-[0_24px_60px_-18px_rgba(0,0,0,0.9)] backdrop-blur-xl animate-menu-in"
            style={{ left: customPickerPos.left, top: customPickerPos.top }}
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">自定义主题色</span>
              <span className="flex items-center gap-1.5 text-[11px] tabular-nums text-zinc-400">
                <span
                  aria-hidden="true"
                  className="h-3 w-3 rounded-full border border-white/25"
                  style={{ backgroundColor: effectiveCustomAccent }}
                />
                {(customColor || DEFAULT_CUSTOM_COLOR).toUpperCase()}
              </span>
            </div>
            <div className="grid grid-cols-6 gap-2">
              {CUSTOM_COLOR_PRESETS.map((preset) => {
                const selected = activeCustomColor === preset.value.toLowerCase()
                return (
                  <button
                    key={preset.value}
                    type="button"
                    aria-label={`${preset.name} ${preset.value.toUpperCase()}`}
                    aria-pressed={selected}
                    title={`${preset.name} ${preset.value.toUpperCase()}`}
                    onClick={() => applyCustomThemeColor(preset.value)}
                    className={cn(
                      'hit-expand [--hit-expand:3px] flex h-7 w-7 items-center justify-center rounded-full transition-transform duration-200 ease-[cubic-bezier(0.34,1.32,0.64,1)] hover:scale-115 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70',
                      selected && 'ring-2 ring-white ring-offset-2 ring-offset-[#1c1c22]'
                    )}
                    style={{ backgroundColor: ensureReadableAccent(preset.value) }}
                  >
                    {selected && (
                      <Check
                        size={13}
                        strokeWidth={3}
                        style={{ color: getOnPrimary(ensureReadableAccent(preset.value)) }}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                )
              })}
            </div>
            <form
              className="mt-3 flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (customHexValid) applyCustomThemeColor(customHexDraft)
              }}
            >
              <input
                type="text"
                value={customHexDraft}
                onChange={(e) => setCustomHexDraft(e.target.value.toUpperCase())}
                maxLength={7}
                spellCheck={false}
                aria-label="自定义主题色十六进制值"
                aria-invalid={!customHexValid}
                placeholder="#8B5CF6"
                className={cn(
                  'h-9 min-w-0 flex-1 rounded-xl border bg-[var(--surface-2)] px-3 text-xs tabular-nums text-white outline-none transition-colors placeholder:text-zinc-600 focus:border-white/50',
                  customHexValid ? 'border-white/15' : 'border-red-400/60'
                )}
              />
              <button
                type="submit"
                disabled={!customHexValid}
                className="h-9 flex-shrink-0 rounded-xl bg-white/12 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:cursor-default disabled:opacity-40"
              >
                应用
              </button>
            </form>
          </div>,
          document.body
        )}
    </>
  )
}
