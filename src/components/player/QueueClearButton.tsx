import { Trash2 } from 'lucide-react'
import Tooltip from '../Tooltip'

interface QueueClearButtonProps {
  /** 点击清空队列；确认弹窗与撤销/恢复语义由父级处理 */
  onClear: () => void
}

/** 头部「清空队列」按钮 */
export default function QueueClearButton({ onClear }: QueueClearButtonProps) {
  return (
    <Tooltip label="清空队列" align="right">
      <button
        onClick={onClear}
        className="m3-state gravity-press dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] p-2 rounded-full text-zinc-400 hover:text-red-400"
        aria-label="清空队列"
      >
        <Trash2 size={16} />
      </button>
    </Tooltip>
  )
}
