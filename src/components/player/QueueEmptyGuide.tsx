import { ListMusic } from 'lucide-react'

/** 空队列引导：无歌曲时提示如何把歌曲加入播放队列 */
export default function QueueEmptyGuide() {
  return (
    <div className="flex flex-col items-center justify-center h-full">
      <div className="w-14 h-14 rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-2)] flex items-center justify-center text-zinc-500 mb-4">
        <ListMusic size={22} />
      </div>
      <p className="text-[13px] font-medium text-zinc-300">队列为空</p>
      <p className="text-[11px] mt-1 text-zinc-600 text-center px-6">
        右键歌曲选择「加入播放队列」或「下一首播放」
      </p>
      <p className="text-[11px] mt-1 text-zinc-600 text-center px-6">
        也可以在歌曲列表使用「加入队列」批量添加
      </p>
    </div>
  )
}
