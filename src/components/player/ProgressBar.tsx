import { useRef, useState, useEffect, useCallback, useMemo, memo } from 'react'
import { formatDuration } from '../../utils/format'
import { useThemeStore, selectPrimaryColor } from '../../stores/themeStore'
import { usePlayerStore } from '../../stores/playerStore'
import { APP_CONFIG } from '../../config'
import { cn } from '../../utils/cn'

/** 滚轮停下后延迟多久才真正 seek（ms） */
const WHEEL_SEEK_DELAY_MS = 200

interface ProgressBarProps {
  duration: number
  onSeek: (time: number) => void
  /** 可选进度条强调色；不传时沿用主题色（沉浸歌词播放条传专辑强调色以保持配色统一） */
  accentColor?: string
  /** minimal：只显示一条细线（样式2 平面歌词用），隐藏时间文字、滑块与终点圆点 */
  variant?: 'default' | 'minimal'
  /** light：歌词 / 玻璃底栏使用，提亮时间文字与终点圆点，避免深灰看不清 */
  tone?: 'default' | 'light'
}

function ProgressBar({
  duration,
  onSeek,
  accentColor,
  variant = 'default',
  tone = 'default',
}: ProgressBarProps) {
  const isMinimal = variant === 'minimal'
  const isLightTone = tone === 'light'
  const progressRef = useRef<HTMLDivElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [displayTime, setDisplayTime] = useState(0)
  const displayTimeRef = useRef(displayTime)
  const isDraggingRef = useRef(false)
  // 按下→松开由 mouseup 统一 seek 一次；紧随其后的 click 事件不应再重复 seek
  const skipNextClickRef = useRef(false)
  // 滚轮调进度：只先移动进度条预览，停下 200ms 后才真正 seek 一次，避免连续 seek 卡碟
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wheelPendingRef = useRef(false)
  const [isWheelPending, setIsWheelPending] = useState(false)
  const themeColor = useThemeStore(selectPrimaryColor)
  const primaryColor = accentColor ?? themeColor

  const progress = duration > 0 ? (displayTime / duration) * 100 : 0

  // H2 修复：稳定的 style 对象，避免每帧创建新对象引发子组件无意义重渲染
  const trackStyle = useMemo(
    () => ({
      backgroundColor: primaryColor,
      transition: isDragging || isWheelPending ? 'none' : 'width 0.1s linear',
    }),
    [primaryColor, isDragging, isWheelPending]
  )
  const thumbStyle = useMemo(() => ({ backgroundColor: primaryColor }), [primaryColor])

  // 外部订阅 currentTime，节流到 10fps（100ms），配合 CSS transition 保证视觉平滑
  // 避免直接订阅 currentTime 导致 60fps 重渲染
  useEffect(() => {
    isDraggingRef.current = isDragging
    // 拖拽结束后立即同步一次当前播放位置
    if (!isDragging) {
      const t = usePlayerStore.getState().currentTime
      setDisplayTime(t)
      displayTimeRef.current = t
    }
  }, [isDragging])

  useEffect(() => {
    // 挂载时同步当前播放位置，避免初始闪烁
    const t = usePlayerStore.getState().currentTime
    setDisplayTime(t)
    displayTimeRef.current = t

    let lastUpdate = 0
    let lastSongPath = usePlayerStore.getState().currentSong?.path
    const unsubscribe = usePlayerStore.subscribe((state) => {
      // 切歌时立刻同步（绕过 100ms 节流）：否则新歌在节流窗口内会继续显示
      // 上一首的进度位置，配合新歌更短的 duration 还会让进度条超出 100%
      const songPath = state.currentSong?.path
      if (songPath !== lastSongPath) {
        lastSongPath = songPath
        lastUpdate = performance.now()
        // 切歌时丢弃上一首还没提交的滚轮延迟 seek，避免在新歌上执行旧位置
        if (wheelTimerRef.current) {
          clearTimeout(wheelTimerRef.current)
          wheelTimerRef.current = null
        }
        if (wheelPendingRef.current) {
          wheelPendingRef.current = false
          setIsWheelPending(false)
        }
        setDisplayTime(state.currentTime)
        displayTimeRef.current = state.currentTime
        return
      }
      // 拖拽中或滚轮预览中：不要用后台旧的 currentTime 覆盖用户刚调好的位置
      if (isDraggingRef.current || wheelPendingRef.current) return
      const now = performance.now()
      if (now - lastUpdate < 100) return
      lastUpdate = now
      const t = state.currentTime
      setDisplayTime(t)
      displayTimeRef.current = t
    })
    return unsubscribe
  }, [])

  // 卸载时清掉未触发的滚轮延迟 seek
  useEffect(() => {
    return () => {
      if (wheelTimerRef.current) {
        clearTimeout(wheelTimerRef.current)
        wheelTimerRef.current = null
      }
    }
  }, [])

  const cancelWheelPending = useCallback(() => {
    if (wheelTimerRef.current) {
      clearTimeout(wheelTimerRef.current)
      wheelTimerRef.current = null
    }
    if (wheelPendingRef.current) {
      wheelPendingRef.current = false
      setIsWheelPending(false)
    }
  }, [])

  const handleSeek = useCallback(
    (newTime: number) => {
      if (duration <= 0) return
      // 点击 / 拖拽 / 键盘属于明确的即时 seek，取消尚未触发的滚轮延迟
      cancelWheelPending()
      const clampedTime = Math.max(0, Math.min(duration, newTime))
      setDisplayTime(clampedTime)
      displayTimeRef.current = clampedTime
      onSeek(clampedTime)
    },
    [duration, onSeek, cancelWheelPending]
  )

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      // 拖拽/点击松手后的那次 click 已由 mouseup 处理过 seek，避免重复调用
      if (skipNextClickRef.current) {
        skipNextClickRef.current = false
        return
      }
      if (!progressRef.current || duration <= 0) return

      const rect = progressRef.current.getBoundingClientRect()
      if (rect.width === 0) return
      const percentage = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
      const newTime = percentage * duration
      handleSeek(newTime)
    },
    [duration, handleSeek]
  )

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!progressRef.current || duration <= 0) return

      skipNextClickRef.current = false
      cancelWheelPending()
      setIsDragging(true)
      const rect = progressRef.current.getBoundingClientRect()
      if (rect.width === 0) return
      const percentage = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
      const newTime = percentage * duration
      setDisplayTime(newTime)
      // 同步 ref，否则 handleMouseUp 会使用拖拽前的旧值 seek
      displayTimeRef.current = newTime
    },
    [duration, cancelWheelPending]
  )

  const onSeekRef = useRef(onSeek)
  useEffect(() => {
    onSeekRef.current = onSeek
  }, [onSeek])

  const handleWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault()
      if (duration <= 0) return
      const step =
        e.deltaY > 0 ? -APP_CONFIG.player.seekWheelStepSecs : APP_CONFIG.player.seekWheelStepSecs
      const newTime = Math.max(0, Math.min(duration, displayTimeRef.current + step))
      // 1. 立即只更新进度条（本地预览），不发任何后端 seek，音频继续正常播
      displayTimeRef.current = newTime
      setDisplayTime(newTime)
      if (!wheelPendingRef.current) {
        wheelPendingRef.current = true
        setIsWheelPending(true)
      }
      // 2. 每次滚轮都重置 200ms 防抖：等滚轮停下 200ms 后只 seek 一次
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current)
      wheelTimerRef.current = setTimeout(() => {
        wheelTimerRef.current = null
        const target = displayTimeRef.current
        // 保持 pending 覆盖整个异步 seek，避免订阅回来的旧 currentTime 把进度条拽回去
        Promise.resolve(onSeekRef.current(target))
          .catch(() => {})
          .finally(() => {
            // 期间又有新的滚轮操作时，由新的延迟定时器负责收尾
            if (wheelTimerRef.current) return
            wheelPendingRef.current = false
            setIsWheelPending(false)
            // 以 store 的实际位置为准：正常时即 target；seek 失败/被切歌打断时回到真实进度
            const synced = usePlayerStore.getState().currentTime
            displayTimeRef.current = synced
            setDisplayTime(synced)
          })
      }, WHEEL_SEEK_DELAY_MS)
    },
    [duration]
  )

  // 键盘无障碍：←/→ ±5s，Ctrl+←/→ ±10%，Home/End 跳首尾
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (duration <= 0) return
      const bigStep = duration * 0.1
      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault()
          handleSeek(
            displayTime - (e.ctrlKey || e.metaKey ? bigStep : APP_CONFIG.player.seekStepSecs)
          )
          break
        case 'ArrowRight':
          e.preventDefault()
          handleSeek(
            displayTime + (e.ctrlKey || e.metaKey ? bigStep : APP_CONFIG.player.seekStepSecs)
          )
          break
        case 'Home':
          e.preventDefault()
          handleSeek(0)
          break
        case 'End':
          e.preventDefault()
          handleSeek(duration)
          break
        default:
          break
      }
    },
    [duration, displayTime, handleSeek]
  )

  // React onWheel 是 passive 监听器，preventDefault 无效且有 console warning
  // 用原生 addEventListener({passive: false}) 替代；ref 模式避免频繁重绑定
  const handleWheelRef = useRef(handleWheel)
  useEffect(() => {
    handleWheelRef.current = handleWheel
  }, [handleWheel])

  useEffect(() => {
    const el = progressRef.current
    if (!el) return
    const handler = (e: WheelEvent) => handleWheelRef.current(e)
    el.addEventListener('wheel', handler, { passive: false })
    return () => el.removeEventListener('wheel', handler)
  }, [])

  useEffect(() => {
    if (!isDragging) return

    const handleMouseMove = (e: MouseEvent) => {
      if (progressRef.current && duration > 0) {
        const rect = progressRef.current.getBoundingClientRect()
        const percentage = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
        const newTime = percentage * duration
        setDisplayTime(newTime)
        // 同步 ref，否则 handleMouseUp 会使用拖拽前的旧值 seek
        displayTimeRef.current = newTime
      }
    }

    const handleMouseUp = () => {
      if (duration > 0) {
        handleSeek(displayTimeRef.current)
        skipNextClickRef.current = true
      }
      setIsDragging(false)
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)

    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }
  }, [isDragging, duration, handleSeek])

  return (
    <div className={cn('w-full flex items-center', isMinimal ? 'gap-0' : 'gap-2')}>
      {!isMinimal && (
        <span
          className={cn(
            'text-[11px] w-10 text-right select-none tabular-nums',
            isLightTone ? 'text-white/78 font-medium' : 'text-zinc-500'
          )}
        >
          {formatDuration(displayTime)}
        </span>
      )}
      <div
        ref={progressRef}
        className="flex-1 h-6 flex items-center cursor-pointer group py-2 -my-2 rounded"
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        onKeyDown={handleKeyDown}
        role="slider"
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={Math.floor(displayTime)}
        aria-valuetext={`${formatDuration(displayTime)} / ${formatDuration(duration)}`}
        aria-keyshortcuts="ArrowLeft ArrowRight Home End"
        tabIndex={0}
      >
        <div
          className={cn(
            'w-full rounded-full relative transition-[height] duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
            isMinimal ? 'h-[2px]' : isDragging || isWheelPending ? 'h-1.5' : 'h-1 group-hover:h-1.5'
          )}
          style={{
            backgroundColor: 'var(--track-bg)',
            transitionTimingFunction: 'var(--md-ease-emphasized)',
          }}
        >
          <div
            className="h-full rounded-full relative"
            style={{ ...trackStyle, width: `${progress}%` }}
          >
            {!isMinimal && (
              <div
                className={cn(
                  'absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full',
                  'shadow-[0_2px_6px_rgba(0,0,0,0.4)]',
                  'transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                  isDragging || isWheelPending
                    ? 'opacity-100 scale-110'
                    : 'opacity-0 group-hover:opacity-100 group-hover:scale-100'
                )}
                style={thumbStyle}
              />
            )}
          </div>
          {/* M3 Expressive 进度条的 stop indicator：轨道末端的小圆点（极简单线模式不显示） */}
          {!isMinimal && (
            <div
              className="absolute right-0 top-1/2 -translate-y-1/2 w-1 h-1 rounded-full"
              style={{
                backgroundColor: isLightTone ? 'rgba(255, 255, 255, 0.68)' : 'var(--surface-3)',
              }}
            />
          )}
        </div>
      </div>
      {!isMinimal && (
        <span
          className={cn(
            'text-[11px] w-10 select-none tabular-nums',
            isLightTone ? 'text-white/78 font-medium' : 'text-zinc-500'
          )}
        >
          {formatDuration(duration)}
        </span>
      )}
    </div>
  )
}

// M5 修复：memo 包裹，props (duration, onSeek) 引用稳定，避免父组件重渲染波及
export default memo(ProgressBar)
