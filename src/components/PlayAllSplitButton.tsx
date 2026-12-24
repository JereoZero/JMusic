import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ListMusic, Play, Shuffle } from 'lucide-react'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { getOnPrimary } from '../config/themes'
import { useEscapeLayer } from '../hooks/useEscapeLayer'
import { cn } from '../utils/cn'

interface PlayAllSplitButtonProps {
  /** 随机挑一首作为起点（默认点击行为） */
  onRandomPlay: () => void
  /** 从第一首按顺序播放（Shift + 点击，或下拉菜单选择） */
  onOrderedPlay: () => void
  disabled?: boolean
  label?: string
  /** 无障碍名称（覆盖默认的「播放全部」，让上下文更明确） */
  ariaLabel?: string
  size?: 'md' | 'lg'
  className?: string
}

/**
 * 「播放全部」主按钮 + 播放方式下拉。
 * 主点击保留随机起点；Shift+点击或下拉菜单可改为从头按顺序播放。
 */
export default function PlayAllSplitButton({
  onRandomPlay,
  onOrderedPlay,
  disabled = false,
  label = '播放全部',
  ariaLabel,
  size = 'lg',
  className,
}: PlayAllSplitButtonProps) {
  const primaryColor = useThemeStore(selectPrimaryColor)
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEscapeLayer(open, () => setOpen(false))

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [open])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  const choose = (action: () => void) => {
    setOpen(false)
    action()
  }

  const heightClass = size === 'lg' ? 'h-11' : 'h-10'
  const mainPadding = size === 'lg' ? 'pl-6 pr-3' : 'pl-5 pr-2.5'

  return (
    <div ref={containerRef} className={cn('relative inline-flex items-center', className)}>
      <div
        className="play-all-pill inline-flex items-stretch overflow-visible rounded-full"
        style={{
          backgroundColor: disabled ? undefined : primaryColor,
          color: disabled ? undefined : getOnPrimary(primaryColor),
          boxShadow: disabled ? undefined : `0 10px 24px -12px ${primaryColor}`,
          textShadow: disabled
            ? undefined
            : '0 1px 2px rgba(0, 0, 0, 0.42), 0 2px 6px rgba(0, 0, 0, 0.24)',
          opacity: disabled ? 0.4 : 1,
        }}
      >
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          onClick={(e) => {
            if (e.shiftKey) onOrderedPlay()
            else onRandomPlay()
          }}
          title="随机选一首作为起点播放；按住 Shift 点击可从头按顺序播放"
          className={cn(
            'm3-state inline-flex items-center gap-2 rounded-l-full text-[13px] font-semibold active:scale-[0.98] disabled:pointer-events-none',
            heightClass,
            mainPadding
          )}
        >
          <Play size={16} fill="currentColor" />
          {label}
        </button>
        <span aria-hidden="true" className="my-2.5 w-px bg-current opacity-20" />
        <button
          type="button"
          disabled={disabled}
          aria-label="更多播放方式"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className={cn(
            'm3-state inline-flex items-center justify-center rounded-r-full px-2.5 disabled:pointer-events-none',
            heightClass
          )}
        >
          <ChevronDown
            size={16}
            className={cn('transition-transform duration-200', open && 'rotate-180')}
          />
        </button>
      </div>

      {open && !disabled && (
        <div
          role="menu"
          aria-label="播放方式"
          className="theme-overlay absolute left-0 top-full z-50 mt-2 w-60 rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-2)] p-1.5 text-zinc-200 shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)] animate-menu-in"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => choose(onRandomPlay)}
            className="m3-state gravity-press-soft flex w-full items-start gap-2.5 rounded-[12px] px-3 py-2 text-left hover:text-white"
          >
            <Shuffle size={15} className="mt-0.5 flex-shrink-0 text-zinc-400" />
            <span className="min-w-0">
              <span className="block text-[13px]">随机起点播放</span>
              <span className="mt-0.5 block text-[11px] text-zinc-500">
                每次从当前排序里随机挑一首开始
              </span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => choose(onOrderedPlay)}
            className="m3-state gravity-press-soft flex w-full items-start gap-2.5 rounded-[12px] px-3 py-2 text-left hover:text-white"
          >
            <ListMusic size={15} className="mt-0.5 flex-shrink-0 text-zinc-400" />
            <span className="min-w-0">
              <span className="block text-[13px]">从头按顺序播放</span>
              <span className="mt-0.5 block text-[11px] text-zinc-500">
                从当前列表第一首开始播放
              </span>
            </span>
          </button>
        </div>
      )}
    </div>
  )
}
