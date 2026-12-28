interface QueueNoMatchStateProps {
  /** 当前筛选关键词（原始输入，组件内部做 trim） */
  filterQuery: string
  /** 清空筛选 */
  onClearFilter: () => void
}

/** 筛选无匹配结果空态：提示未找到的关键词并提供一键清空筛选 */
export default function QueueNoMatchState({ filterQuery, onClearFilter }: QueueNoMatchStateProps) {
  return (
    <div className="flex flex-col items-center justify-center h-full px-6 text-center">
      <p className="text-[13px] font-medium text-zinc-300">没有匹配的队列歌曲</p>
      <p className="text-[11px] mt-1 text-zinc-600">未找到包含「{filterQuery.trim()}」的歌曲</p>
      <button
        type="button"
        onClick={onClearFilter}
        className="m3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96] mt-3 px-4 h-8 rounded-full text-[12px] bg-white/[0.06] text-zinc-200 hover:text-white"
      >
        清空筛选
      </button>
    </div>
  )
}
