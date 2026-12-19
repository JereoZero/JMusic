import { useEffect, useRef } from 'react'
import { Disc3, Maximize2, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useSongCover } from '../hooks/useSongCover'
import { cn } from '../utils/cn'

interface MiniPlayerViewProps {
  /** 双击专辑封面或点右上角展开按钮时触发：退回正常模式 */
  onExit?: () => void
}

/** 悬浮控制按钮：hover 时才出现，白色半透明，圆角胶囊热区 */
const CONTROL_BTN =
  'm3-state flex items-center justify-center rounded-full text-white/90 hover:text-white cursor-pointer'

/**
 * mini 模式：整个窗口只剩一张专辑图（网易云那种感觉）。
 *
 * 平时只有封面本身；鼠标移上去才浮出歌名、播放控制与一条细进度线。
 * 双击封面或点右上角展开按钮退回正常模式。
 *
 * 窗口本身是透明的（见 useMiniWindow），圆角由这里的容器画，
 * 所以圆角之外能透出桌面 —— 看起来就是一张悬浮的专辑图。
 */
export default function MiniPlayerView({ onExit }: MiniPlayerViewProps) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const togglePlay = usePlayerStore((s) => s.togglePlay)
  const playNext = usePlayerStore((s) => s.playNext)
  const playPrev = usePlayerStore((s) => s.playPrev)

  const { cover } = useSongCover(currentSong?.path, 'xlarge')

  // 进度线走 ref 直接改 DOM：currentTime 每 100ms 更新一次，
  // 订阅进 state 会让整个 mini 视图反复重渲染
  const progressRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const apply = () => {
      const el = progressRef.current
      if (!el) return
      const { currentTime, duration, currentSong: song } = usePlayerStore.getState()
      const total = duration || song?.duration || 0
      const percent = total > 0 ? Math.min(100, Math.max(0, (currentTime / total) * 100)) : 0
      el.style.width = `${percent}%`
    }
    apply()
    return usePlayerStore.subscribe(apply)
  }, [])

  const title = currentSong?.title || '未在播放'
  const subtitle = currentSong?.artist || ''

  return (
    <div
      className={cn(
        'group relative h-screen w-screen overflow-hidden select-none',
        'rounded-[18px] bg-[var(--surface-2)]'
      )}
      data-drag-region
    >
      {/* 封面铺满整个窗口；双击退回正常模式 */}
      <div
        className="h-full w-full cursor-pointer"
        onDoubleClick={onExit}
        title={onExit ? '双击返回正常模式' : undefined}
        aria-label={onExit ? '双击专辑封面返回正常模式' : undefined}
      >
        {cover ? (
          <img
            src={`data:image/jpeg;base64,${cover}`}
            alt={title}
            className="h-full w-full object-cover"
            draggable={false}
          />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center"
            style={{
              background:
                'linear-gradient(145deg, color-mix(in srgb, var(--primary-color) 26%, var(--surface-2)), var(--surface-2) 72%)',
            }}
          >
            <Disc3 size={72} strokeWidth={1.5} style={{ color: 'var(--on-primary-container)' }} />
          </div>
        )}
      </div>

      {/* hover 才出现的浮层：上=歌名 + 展开，下=播放控制 */}
      <div
        className={cn(
          'pointer-events-none absolute inset-0 flex flex-col justify-between',
          'bg-gradient-to-b from-black/60 via-black/10 to-black/70',
          'opacity-0 transition-opacity duration-200',
          'group-hover:opacity-100'
        )}
      >
        <div className="flex items-start gap-2 p-3">
          {/* 左侧留出 macOS 交通灯的位置，歌名不压在上面 */}
          <div className="min-w-0 flex-1 pl-16">
            <p className="truncate text-[12px] font-semibold text-white" title={title}>
              {title}
            </p>
            {subtitle && (
              <p className="truncate text-[11px] text-white/70" title={subtitle}>
                {subtitle}
              </p>
            )}
          </div>
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className={cn(
                CONTROL_BTN,
                'pointer-events-auto h-7 w-7 bg-black/35 backdrop-blur-sm'
              )}
              aria-label="返回正常模式"
              title="返回正常模式"
            >
              <Maximize2 size={14} />
            </button>
          )}
        </div>

        <div className="flex items-center justify-center gap-3 pb-4">
          <button
            type="button"
            onClick={() => void playPrev()}
            className={cn(CONTROL_BTN, 'pointer-events-auto h-9 w-9')}
            aria-label="上一首"
            title="上一首"
          >
            <SkipBack size={18} fill="currentColor" />
          </button>
          <button
            type="button"
            onClick={() => void togglePlay()}
            className={cn(
              CONTROL_BTN,
              'pointer-events-auto h-11 w-11 bg-white/15 backdrop-blur-sm'
            )}
            aria-label={isPlaying ? '暂停' : '播放'}
            title={isPlaying ? '暂停' : '播放'}
          >
            {isPlaying ? (
              <Pause size={20} fill="currentColor" />
            ) : (
              <Play size={20} fill="currentColor" className="ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void playNext()}
            className={cn(CONTROL_BTN, 'pointer-events-auto h-9 w-9')}
            aria-label="下一首"
            title="下一首"
          >
            <SkipForward size={18} fill="currentColor" />
          </button>
        </div>
      </div>

      {/* 细进度线：常驻，不打扰 */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/15">
        <div ref={progressRef} className="h-full w-0 bg-white/80 transition-[width] duration-150" />
      </div>
    </div>
  )
}
