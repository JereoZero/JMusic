import { Search, X } from 'lucide-react'
import { useOverlayPresence } from '../../hooks/useOverlayPresence'

interface QueueFilterBarProps {
  /** 当前筛选关键词 */
  value: string
  /** 输入变化 */
  onChange: (value: string) => void
  /** 一键清空筛选 */
  onClear: () => void
}

/** 队列筛选输入框：搜索图标、输入与一键清空按钮 */
export default function QueueFilterBar({ value, onChange, onClear }: QueueFilterBarProps) {
  const clearPresence = useOverlayPresence(value ? true : null, 120)
  return (
    <div className="px-4 pt-3">
      <div className="relative">
        <Search
          size={14}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none"
        />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="筛选队列中的歌曲"
          aria-label="筛选播放队列"
          className="w-full h-9 pl-9 pr-8 rounded-full bg-white/[0.05] border border-[color:var(--hairline)] text-[12px] text-zinc-200 placeholder:text-zinc-600 outline-hidden focus:border-white/25 focus:bg-white/[0.08] transition-[border-color,background-color,box-shadow] duration-200"
        />
        {clearPresence.value && (
          <button
            type="button"
            onClick={onClear}
            aria-label="清空队列筛选"
            data-state={clearPresence.leaving ? 'closing' : 'open'}
            className="clear-control-pop hit-expand dock-hover-scale [--dock-hover-scale:1.1] [--dock-press-scale:0.94] absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-500 hover:text-white"
          >
            <X size={12} />
          </button>
        )}
      </div>
    </div>
  )
}
