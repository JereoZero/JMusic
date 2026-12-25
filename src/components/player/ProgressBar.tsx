import { useRef, useState, useEffect, useLayoutEffect, useCallback, useMemo, memo } from 'react'
import { PRIMARY_COLOR_CSS_VAR } from '../../config/themes'
import { colord } from 'colord'
import { formatDuration } from '../../utils/format'
import { usePlayerStore } from '../../stores/playerStore'
import { APP_CONFIG } from '../../config'
import { cn } from '../../utils/cn'

/** 滚轮停下后延迟多久才真正 seek（ms） */
const WHEEL_SEEK_DELAY_MS = 200

interface ProgressBarProps {
  duration: number
  onSeek: (time: number) => void | Promise<void>
  /** 可选进度条强调色；不传时沿用主题色（沉浸歌词播放条传专辑强调色以保持配色统一） */
  accentColor?: string
  /** minimal：只显示一条细线（样式2 平面歌词用），隐藏时间文字、滑块与终点圆点 */
  variant?: 'default' | 'minimal'
  /** light：歌词 / 玻璃底栏使用，提亮时间文字与终点圆点，避免深灰看不清 */
  tone?: 'default' | 'light'
  /** 隐藏轨道末端 stop indicator 小圆点（样式 3 不需要最右侧白点） */
  hideEndIndicator?: boolean
  /** 悬停滑块附加玻璃高光与主题色光晕（样式 2 液态玻璃特效） */
  thumbGlow?: boolean
}

function ProgressBar({
  duration,
  onSeek,
  accentColor,
  variant = 'default',
  tone = 'default',
  hideEndIndicator = false,
  thumbGlow = false,
}: ProgressBarProps) {
  const isMinimal = variant === 'minimal'
  const isLightTone = tone === 'light'
  const progressRef = useRef<HTMLDivElement>(null)
  const fillRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)
  const timeTextRef = useRef<HTMLSpanElement>(null)
  const durationRef = useRef(duration)
  durationRef.current = duration
  const [isDragging, setIsDragging] = useState(false)
  // 当前显示时间只保存在 ref 中：订阅回调直接更新 DOM，不触发 React 重渲染
  const displayTimeRef = useRef(0)
  const isDraggingRef = useRef(false)
  // 按下→松开由 mouseup 统一 seek 一次；紧随其后的 click 事件不应再重复 seek
  const skipNextClickRef = useRef(false)
  // 仅在鼠标在进度条内松开时保留一次跳过窗口，并在当前事件循环结束后自动失效，避免条外松手残留吞点击
  const skipClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 拖拽开始时缓存进度条 rect，mousemove 不再逐次触发布局读取；mousemove 按帧合并
  const dragRectRef = useRef<DOMRect | null>(null)
  const dragRafRef = useRef<number | null>(null)
  const pendingDragClientXRef = useRef<number | null>(null)
  // 滚轮调进度：只先移动进度条预览，停下 200ms 后才真正 seek 一次，避免连续 seek 卡碟
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 每次滚轮/取消都会递增：旧 seek 的 Promise 晚到 settle 时不得解锁新一轮预览
  const wheelRequestIdRef = useRef(0)
  const wheelPendingRef = useRef(false)
  // 拖拽/点击/键盘等即时 seek 的待结算守卫：onSeek Promise 落定前忽略旧的 currentTime / 进度事件，
  // 避免松手后立刻被 store 里的旧位置覆盖出「回弹虚影」
  const seekRequestIdRef = useRef(0)
  const seekPendingRef = useRef(false)
  const [isWheelPending, setIsWheelPending] = useState(false)
  const primaryColor = accentColor ?? PRIMARY_COLOR_CSS_VAR

  const initialRatio =
    duration > 0 ? Math.max(0, Math.min(1, displayTimeRef.current / duration)) : 0

  // 直接写 DOM 更新进度条缩放、滑块位置、时间文字与 aria 数值。
  // 播放中 currentTime 由后端每 250ms 推进；底栏本身带 backdrop-filter，
  // 在其内部跑 CSS transform 过渡会迫使 WebKit 每帧走主线程样式重算，
  // 因此这里不加过渡，直接按 4Hz 更新（3 分钟曲目每步不到 1px）。
  const syncDom = useCallback((time: number) => {
    const d = durationRef.current
    const clamped = Math.max(0, Math.min(d > 0 ? d : Number.MAX_SAFE_INTEGER, time))
    const ratio = d > 0 ? Math.max(0, Math.min(1, clamped / d)) : 0
    if (fillRef.current) {
      fillRef.current.style.transform = `scaleX(${ratio})`
    }
    if (thumbRef.current) {
      thumbRef.current.style.left = `${ratio * 100}%`
    }
    if (timeTextRef.current) {
      timeTextRef.current.textContent = formatDuration(clamped)
    }
    if (progressRef.current) {
      progressRef.current.setAttribute('aria-valuenow', String(Math.floor(clamped)))
      progressRef.current.setAttribute(
        'aria-valuetext',
        `${formatDuration(clamped)} / ${formatDuration(d)}`
      )
    }
  }, [])
  const updateDisplayTime = useCallback(
    (time: number) => {
      displayTimeRef.current = time
      syncDom(time)
    },
    [syncDom]
  )
  const thumbStyle = useMemo(() => {
    if (!thumbGlow) return { backgroundColor: primaryColor }
    // 自定义强调色仍是 hex，可算透明光晕；主题色走 CSS 变量时用 color-mix 派生，避免为取 hex 反订阅 store
    const accent = accentColor ? colord(accentColor) : null
    const glow =
      accent?.isValid() === true
        ? accent.alpha(0.6).toRgbString()
        : `color-mix(in srgb, ${primaryColor} 60%, transparent)`
    const halo =
      accent?.isValid() === true
        ? accent.alpha(0.26).toRgbString()
        : `color-mix(in srgb, ${primaryColor} 26%, transparent)`
    return {
      backgroundColor: primaryColor,
      backgroundImage:
        'radial-gradient(circle at 32% 28%, rgba(255,255,255,0.96) 0%, rgba(255,255,255,0.32) 30%, rgba(255,255,255,0) 60%)',
      boxShadow: `0 0 0 1px rgba(255,255,255,0.55), 0 0 10px 2px ${glow}, 0 0 20px 6px ${halo}, 0 2px 6px rgba(0,0,0,0.38)`,
    }
  }, [accentColor, primaryColor, thumbGlow])

  // 挂载 / duration 变化时同步一次 DOM（含切歌后的 duration 更新）
  useLayoutEffect(() => {
    syncDom(displayTimeRef.current)
  }, [duration, syncDom])

  // 外部订阅 currentTime：后端每 250ms 推进一次，直接写 DOM 而不是 setState
  useEffect(() => {
    isDraggingRef.current = isDragging
    if (isDragging) {
      // 新一轮拖拽接管预览位置，作废上一笔尚未结算的即时 seek 守卫
      seekRequestIdRef.current += 1
      seekPendingRef.current = false
    }
  }, [isDragging])

  useEffect(() => {
    // 挂载时同步当前播放位置，避免初始闪烁
    updateDisplayTime(usePlayerStore.getState().currentTime)

    let lastSongPath = usePlayerStore.getState().currentSong?.path
    const unsubscribe = usePlayerStore.subscribe((state) => {
      // 切歌时立刻同步：否则新歌会短暂残留上一首的进度位置
      const songPath = state.currentSong?.path
      if (songPath !== lastSongPath) {
        lastSongPath = songPath
        // 切歌时丢弃上一首还没提交的滚轮延迟 seek，避免在新歌上执行旧位置
        if (wheelTimerRef.current) {
          clearTimeout(wheelTimerRef.current)
          wheelTimerRef.current = null
        }
        if (wheelPendingRef.current) {
          wheelPendingRef.current = false
          setIsWheelPending(false)
        }
        // 切歌时作废旧歌的即时 seek 守卫，避免旧 Promise 在歌曲切换后回写位置
        seekRequestIdRef.current += 1
        seekPendingRef.current = false
        updateDisplayTime(state.currentTime)
        return
      }
      // 拖拽中、滚轮预览中或即时 seek 待结算：不要用后台旧的 currentTime 覆盖用户刚调好的位置
      if (isDraggingRef.current || wheelPendingRef.current || seekPendingRef.current) return
      updateDisplayTime(state.currentTime)
    })
    return unsubscribe
  }, [updateDisplayTime])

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
    wheelRequestIdRef.current += 1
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
      const requestId = ++seekRequestIdRef.current
      seekPendingRef.current = true
      updateDisplayTime(clampedTime)
      let pending: void | Promise<void>
      try {
        pending = onSeek(clampedTime)
      } catch (e) {
        pending = Promise.reject(e)
      }
      // seek 返回 Promise（playerStore.seek）时保持预览，直到后端落定/回滚再对齐 store；
      // 旧请求晚到不得解锁新的拖拽或滚轮预览。同步 mock / 同步抛错也走同一落定路径。
      Promise.resolve(pending)
        .catch(() => {})
        .finally(() => {
          if (requestId !== seekRequestIdRef.current) return
          seekPendingRef.current = false
          if (!isDraggingRef.current && !wheelPendingRef.current) {
            updateDisplayTime(usePlayerStore.getState().currentTime)
          }
        })
    },
    [duration, onSeek, cancelWheelPending, updateDisplayTime]
  )

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      // 拖拽/点击松手后的那次 click 已由 mouseup 处理过 seek，避免重复调用
      if (skipNextClickRef.current) {
        skipNextClickRef.current = false
        if (skipClickTimerRef.current !== null) {
          clearTimeout(skipClickTimerRef.current)
          skipClickTimerRef.current = null
        }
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
      if (skipClickTimerRef.current !== null) {
        clearTimeout(skipClickTimerRef.current)
        skipClickTimerRef.current = null
      }
      cancelWheelPending()
      seekRequestIdRef.current += 1
      seekPendingRef.current = false
      isDraggingRef.current = true
      setIsDragging(true)
      const rect = progressRef.current.getBoundingClientRect()
      dragRectRef.current = rect
      if (rect.width === 0) return
      const percentage = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
      const newTime = percentage * duration
      // 同步 ref，否则 handleMouseUp 会使用拖拽前的旧值 seek
      updateDisplayTime(newTime)
    },
    [duration, cancelWheelPending, updateDisplayTime]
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
      // 滚轮接管预览，作废尚未结算的即时 seek 守卫，避免旧 Promise 晚到把滚轮预览拉回
      seekRequestIdRef.current += 1
      seekPendingRef.current = false
      // 1. 立即只更新进度条（本地预览），不发任何后端 seek，音频继续正常播
      updateDisplayTime(newTime)
      if (!wheelPendingRef.current) {
        wheelPendingRef.current = true
        setIsWheelPending(true)
      }
      // 2. 每次滚轮都重置 200ms 防抖：等滚轮停下 200ms 后只 seek 一次
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current)
      const requestId = ++wheelRequestIdRef.current
      wheelTimerRef.current = setTimeout(() => {
        wheelTimerRef.current = null
        const target = displayTimeRef.current
        // 保持 pending 覆盖整个异步 seek，避免订阅回来的旧 currentTime 把进度条拽回去
        Promise.resolve(onSeekRef.current(target))
          .catch(() => {})
          .finally(() => {
            // 期间又有新的滚轮操作时由新的请求收尾；旧 Promise 晚到不得解锁/回写新预览
            if (wheelTimerRef.current || requestId !== wheelRequestIdRef.current) return
            wheelPendingRef.current = false
            setIsWheelPending(false)
            // 以 store 的实际位置为准：正常时即 target；seek 失败/被切歌打断时回到真实进度
            const synced = usePlayerStore.getState().currentTime
            updateDisplayTime(synced)
          })
      }, WHEEL_SEEK_DELAY_MS)
    },
    [duration, updateDisplayTime]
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
            displayTimeRef.current -
              (e.ctrlKey || e.metaKey ? bigStep : APP_CONFIG.player.seekStepSecs)
          )
          break
        case 'ArrowRight':
          e.preventDefault()
          handleSeek(
            displayTimeRef.current +
              (e.ctrlKey || e.metaKey ? bigStep : APP_CONFIG.player.seekStepSecs)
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
    [duration, handleSeek]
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

  useEffect(
    () => () => {
      if (skipClickTimerRef.current !== null) {
        clearTimeout(skipClickTimerRef.current)
        skipClickTimerRef.current = null
      }
    },
    []
  )

  useEffect(() => {
    if (!isDragging) return
    const requestFrame = (cb: FrameRequestCallback): number =>
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(cb)
        : (setTimeout(() => cb(performance.now()), 16) as unknown as number)
    const cancelDragFrame = (id: number) => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id)
      else clearTimeout(id)
    }

    const flushDrag = () => {
      dragRafRef.current = null
      const clientX = pendingDragClientXRef.current
      const rect = dragRectRef.current
      if (clientX === null || !rect || rect.width === 0 || duration <= 0) return
      const percentage = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
      // 同步 ref，否则 handleMouseUp 会使用拖拽前的旧值 seek
      updateDisplayTime(percentage * duration)
    }

    const handleMouseMove = (e: MouseEvent) => {
      pendingDragClientXRef.current = e.clientX
      // 合并到每帧一次 DOM 写入：进度条拖拽期间不反复读布局 / 触发同步重排
      if (dragRafRef.current === null) {
        dragRafRef.current = requestFrame(flushDrag)
      }
    }

    const handleMouseUp = (e: MouseEvent) => {
      if (dragRafRef.current !== null) {
        cancelDragFrame(dragRafRef.current)
        flushDrag()
      }
      if (skipClickTimerRef.current !== null) {
        clearTimeout(skipClickTimerRef.current)
        skipClickTimerRef.current = null
      }
      if (duration > 0) {
        handleSeek(displayTimeRef.current)
        // 只有松手落在进度条内时，浏览器紧随 mouseup 派发的 click 才会冒泡到进度条；
        // 条外松手没有这次 click 可消费，不能残留 skip 标记吞掉下一次正常点击
        const releasedInside =
          e.target instanceof Node && progressRef.current?.contains(e.target) === true
        skipNextClickRef.current = releasedInside
        if (releasedInside) {
          skipClickTimerRef.current = setTimeout(() => {
            skipClickTimerRef.current = null
            skipNextClickRef.current = false
          }, 0)
        }
      } else {
        skipNextClickRef.current = false
      }
      dragRectRef.current = null
      pendingDragClientXRef.current = null
      setIsDragging(false)
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)

    return () => {
      if (dragRafRef.current !== null) {
        cancelDragFrame(dragRafRef.current)
        dragRafRef.current = null
      }
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }
  }, [isDragging, duration, handleSeek, updateDisplayTime])

  return (
    <div className={cn('w-full flex items-center', isMinimal ? 'gap-0' : 'gap-2')}>
      {!isMinimal && (
        <span
          ref={timeTextRef}
          className={cn(
            'text-[11px] w-10 text-right select-none tabular-nums',
            isLightTone ? 'text-white/78 font-medium' : 'text-zinc-500'
          )}
        >
          {formatDuration(displayTimeRef.current)}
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
        aria-valuenow={Math.floor(displayTimeRef.current)}
        aria-valuetext={`${formatDuration(displayTimeRef.current)} / ${formatDuration(duration)}`}
        aria-keyshortcuts="ArrowLeft ArrowRight Home End"
        tabIndex={0}
      >
        <div
          className={cn(
            'lyrics-progress-track w-full rounded-full relative transition-[height] duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
            isMinimal ? 'h-[2px]' : isDragging || isWheelPending ? 'h-1.5' : 'h-1 group-hover:h-1.5'
          )}
          style={{
            backgroundColor: 'var(--track-bg)',
            transitionTimingFunction: 'var(--md-ease-emphasized)',
          }}
        >
          <div
            ref={fillRef}
            className="lyrics-progress-fill h-full rounded-full relative origin-left"
            style={{
              backgroundColor: primaryColor,
              transform: `scaleX(${initialRatio})`,
            }}
          />
          {!isMinimal && (
            <div
              ref={thumbRef}
              data-progress-thumb={thumbGlow ? 'glow' : 'solid'}
              className={cn(
                'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full',
                thumbGlow ? 'w-3.5 h-3.5' : 'w-3 h-3 shadow-[0_2px_6px_rgba(0,0,0,0.4)]',
                'transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                isDragging || isWheelPending
                  ? 'opacity-100 scale-110'
                  : thumbGlow
                    ? 'opacity-0 group-hover:opacity-100 group-hover:scale-110'
                    : 'opacity-0 group-hover:opacity-100 group-hover:scale-100'
              )}
              style={{ ...thumbStyle, left: `${initialRatio * 100}%` }}
            />
          )}
          {/* M3 Expressive 进度条的 stop indicator：轨道末端的小圆点（极简单线模式 / 可按需隐藏） */}
          {!isMinimal && !hideEndIndicator && (
            <div
              data-progress-end-indicator=""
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
