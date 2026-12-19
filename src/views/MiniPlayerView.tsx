import { memo, useCallback } from 'react'
import { useShallow } from 'zustand/shallow'
import { Disc3, ListMusic, Play } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayQueueStore } from '../stores/playQueueStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { useSongCover } from '../hooks/useSongCover'
import { cn } from '../utils/cn'
import type { Song } from '../types'

/** 队列最多渲染的条数，避免大队列在 mini 模式里卡顿 */
const MAX_DISPLAY = 200

const MiniCover = memo(function MiniCover({
  path,
  onExit,
}: {
  path: string | undefined
  onExit?: () => void
}) {
  const { cover } = useSongCover(path, 'xlarge')

  return (
    <button
      type="button"
      onDoubleClick={onExit}
      disabled={!onExit}
      title={onExit ? '双击返回正常模式' : undefined}
      aria-label={onExit ? '双击专辑封面返回正常模式' : undefined}
      className={cn(
        'w-44 h-44 rounded-[24px] overflow-hidden bg-[var(--surface-2)] border border-[color:var(--hairline)] shadow-[0_20px_44px_-20px_rgba(0,0,0,0.85)] flex-shrink-0',
        onExit && 'cursor-pointer transition-transform duration-150 hover:scale-[1.02]'
      )}
    >
      {cover ? (
        <img
          src={`data:image/jpeg;base64,${cover}`}
          alt=""
          className="w-full h-full object-cover"
          draggable={false}
        />
      ) : (
        <div
          className="w-full h-full flex items-center justify-center"
          style={{
            background:
              'linear-gradient(145deg, color-mix(in srgb, var(--primary-color) 26%, var(--surface-2)), var(--surface-2) 72%)',
          }}
        >
          <Disc3 size={48} strokeWidth={1.5} style={{ color: 'var(--on-primary-container)' }} />
        </div>
      )}
    </button>
  )
})

interface QueueRowProps {
  song: Song
  index: number
  isCurrent: boolean
  primaryColor: string
  onPlay: (index: number) => void
}

const QueueRow = memo(function QueueRow({
  song,
  index,
  isCurrent,
  primaryColor,
  onPlay,
}: QueueRowProps) {
  return (
    <button
      type="button"
      onClick={() => onPlay(index)}
      className={cn(
        'm3-state w-full flex items-center gap-3 px-3 py-2.5 rounded-[16px] text-left cursor-pointer',
        isCurrent ? 'text-white' : 'hover:text-white'
      )}
      style={isCurrent ? { backgroundColor: 'var(--primary-container)' } : undefined}
      aria-label={`播放 ${song.title}`}
    >
      <span className="w-5 flex-shrink-0 flex items-center justify-center">
        {isCurrent ? (
          <Play size={14} fill={primaryColor} style={{ color: primaryColor }} />
        ) : (
          <span className="text-xs text-zinc-600 tabular-nums">{index + 1}</span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block text-[13px] truncate',
            isCurrent ? 'font-semibold' : 'text-zinc-300'
          )}
          style={isCurrent ? { color: primaryColor } : undefined}
        >
          {song.title}
        </span>
        <span className="block text-[11px] text-zinc-500 truncate mt-0.5">{song.artist}</span>
      </span>
    </button>
  )
})

interface MiniPlayerViewProps {
  /** 双击专辑封面时触发：退回正常模式 */
  onExit?: () => void
}

/**
 * mini 模式：一张小型的专辑卡，展示当前播放歌曲与播放队列。
 *
 * 由点击侧栏 Logo 进入 / 退出；只替换主内容区，侧栏与底栏播放条保持不变，
 * 所以切歌、进度、音量等控件依旧可用。双击专辑封面也能退回正常模式。
 */
export default function MiniPlayerView({ onExit }: MiniPlayerViewProps) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const playSongAtIndex = usePlayerStore((s) => s.playSongAtIndex)
  const { queue } = usePlayQueueStore(useShallow((s) => ({ queue: s.queue })))
  const primaryColor = useThemeStore(selectPrimaryColor)

  const handlePlay = useCallback(
    (index: number) => {
      void playSongAtIndex(index)
    },
    [playSongAtIndex]
  )

  const displayQueue = queue.length > MAX_DISPLAY ? queue.slice(0, MAX_DISPLAY) : queue

  const title = currentSong?.title || '未在播放'
  const subtitle = currentSong
    ? `${currentSong.artist || '未知歌手'} · ${currentSong.album || '未知专辑'}`
    : '点击队列中的歌曲开始播放'

  return (
    // mini 模式下卡片周围的空白处可拖窗口；封面按钮与队列按钮自动排除
    <div
      className="h-full w-full flex items-center justify-center px-6 py-6 select-none"
      data-drag-region
    >
      <div className="w-full max-w-[420px] h-full max-h-[680px] flex flex-col rounded-[28px] border border-[color:var(--hairline)] bg-[var(--surface-1)] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.7)] overflow-hidden">
        {/* 当前歌曲 */}
        <div className="px-6 pt-6 pb-5 flex flex-col items-center text-center flex-shrink-0">
          <MiniCover path={currentSong?.path} onExit={onExit} />
          <h2 className="mt-4 max-w-full text-[17px] font-bold text-white truncate" title={title}>
            {title}
          </h2>
          <p className="mt-1 max-w-full text-[12px] text-zinc-500 truncate" title={subtitle}>
            {subtitle}
          </p>
          {onExit && <p className="mt-2.5 text-[11px] text-zinc-600">双击专辑封面返回正常模式</p>}
        </div>

        {/* 播放队列 */}
        <div className="px-3 pb-3 flex-1 min-h-0 flex flex-col">
          <div className="flex items-center gap-2 px-3 pb-2 flex-shrink-0">
            <ListMusic size={14} style={{ color: primaryColor }} />
            <span className="text-[12px] font-semibold text-zinc-300">播放队列</span>
            <span className="text-[11px] text-zinc-500 tabular-nums">{queue.length} 首</span>
          </div>

          <div className="flex-1 overflow-y-auto">
            {displayQueue.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <ListMusic size={22} className="text-zinc-600 mb-3" />
                <p className="text-[13px] text-zinc-500">队列为空</p>
                <p className="text-[11px] text-zinc-600 mt-1">点击任意歌曲会自动加入队列</p>
              </div>
            ) : (
              displayQueue.map((song, index) => (
                <QueueRow
                  key={`${song.path}-${index}`}
                  song={song}
                  index={index}
                  isCurrent={song.path === currentSong?.path}
                  primaryColor={primaryColor}
                  onPlay={handlePlay}
                />
              ))
            )}
            {queue.length > MAX_DISPLAY && (
              <p className="px-3 py-2 text-center text-[11px] text-zinc-600">
                仅显示前 {MAX_DISPLAY} 首，共 {queue.length} 首
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
