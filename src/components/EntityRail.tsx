import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { cn } from '../utils/cn'
import { usePinyinEngine } from '../hooks/usePinyinEngine'
import { searchByLabel } from '../utils/searchService'
import { animateElasticScroll, shouldAnimateElasticScroll } from '../utils/elasticScroll'

/** 未选中 / 选中的行高：选中项只比未选中略大并带边缘描边，鼠标悬停时 Dock 式放大到最大尺寸 */
const SMALL_ITEM_HEIGHT = 86
const BIG_ITEM_HEIGHT = 106
const RAIL_PADDING = 8
const OVERSCAN = 5
const FALLBACK_VIEWPORT_HEIGHT = 600
const IDLE_COVER_SIZE = 52
const ACTIVE_COVER_SIZE = 68
/** 按钮在各自行高内垂直居中；以下为封面中心 / 封面底到名称底的几何偏移（与 Tailwind 尺寸保持一致） */
const IDLE_COVER_CENTER_OFFSET = 34
const ACTIVE_COVER_CENTER_OFFSET = 43
const IDLE_LABEL_BELOW_COVER = 18
const ACTIVE_LABEL_BELOW_COVER = 20
/** 鼠标悬停时封面放大到的目标尺寸（Dock 式）；选中项静止尺寸明显小于它 */
const MAX_HOVER_COVER = 110
/** 影响半径放宽，让放大中心两侧的相邻封面也明显鼓起，缩小与中心项的落差 */
const HOVER_RADIUS = 150
/** 缩放 / 推开插值的时间常数：略放缓，指针跨条目时过渡更柔和 */
const HOVER_SETTLE_MS = 60

/** 对齐到物理像素，避免非整数 CSS 像素在 WebKit / Chromium 合成时被重采样发虚 */
function snapToDevicePixel(value: number, dpr: number): number {
  const ratio = dpr > 0 ? dpr : 1
  return Math.round(value * ratio) / ratio
}

/** 封面尺寸取偶数物理像素，保证在 flex 居中时左右 / 上下偏移落在整物理像素上 */
function snapCoverSize(value: number, dpr: number): number {
  const ratio = dpr > 0 ? dpr : 1
  return Math.round((value * ratio) / 2) * (2 / ratio)
}

interface VisibleEntry {
  key: string
  top: number
  height: number
}

export interface EntityRailProps<T> {
  items: T[]
  selectedKey: string | null
  getKey: (item: T) => string
  getLabel: (item: T) => string
  onSelect: (item: T) => void
  /** 条目右键菜单（专辑 / 歌手 / 歌单），与主列表卡片菜单一致 */
  onItemContextMenu?: (item: T, e: ReactMouseEvent) => void
  /** 可见窗口（含上下 overscan）变化时通知，供上层批量预取 rail 封面 */
  onVisibleItemsChange?: (items: T[]) => void
  renderCover: (item: T, active: boolean) => ReactNode
  /** 顶部搜索框关键词：同时用于过滤二级菜单条目（支持中文 / 拼音 / 首字母） */
  query?: string
  /** 无障碍名称，如「专辑二级菜单」 */
  ariaLabel: string
  /** 切换按钮前缀，如「专辑」「歌手」「歌单」 */
  switchLabel: string
  /** 当前正在播放的歌曲所属实体键（歌手 / 专辑 / 歌单），在封面上显示小标记 */
  playingKeys?: ReadonlySet<string> | string[]
}

/**
 * 歌手 / 专辑 / 歌单详情页左侧的二级菜单。
 *
 * - 竖向条目：封面在上、名称在下，不加条目外框；未选中封面保持紧凑小尺寸，
 *   选中项略大并在封面边缘加一圈选中描边；
 * - 鼠标悬停附近时封面按 Dock 式平滑放大（rAF 逐帧插值，最大 110px），
 *   相邻封面也会同步鼓起，形成更自然的连续过渡；名称保持原字号；
 * - 虚拟滚动，只挂载视口附近条目；选中项行高微调时按前缀偏移重新排布；
 * - 接收搜索框关键词过滤，用于在任意详情页定位其他歌手 / 专辑 / 歌单。
 */
export default function EntityRail<T>({
  items,
  selectedKey,
  getKey,
  getLabel,
  onSelect,
  onItemContextMenu,
  onVisibleItemsChange,
  renderCover,
  query = '',
  ariaLabel,
  switchLabel,
  playingKeys,
}: EntityRailProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)
  const rafRef = useRef<number | null>(null)
  const scrollRafRef = useRef<number | null>(null)
  const scrollFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(FALLBACK_VIEWPORT_HEIGHT)
  const [scrolling, setScrolling] = useState(false)
  const [selectionPulseKey, setSelectionPulseKey] = useState<string | null>(null)
  const selectPulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const itemElsRef = useRef<Map<string, HTMLButtonElement>>(new Map())
  const wrapperElsRef = useRef<Map<string, HTMLDivElement>>(new Map())
  const scalesRef = useRef<Map<string, number>>(new Map())
  const baseCoversRef = useRef<Map<string, number>>(new Map())
  const lastShiftRef = useRef<Map<string, string>>(new Map())
  const lastCoverSizeRef = useRef<Map<string, string>>(new Map())
  const lastLabelShiftRef = useRef<Map<string, string>>(new Map())
  const initializedElsRef = useRef<WeakSet<HTMLButtonElement>>(new WeakSet())
  /** 缓存 scroller 视口顶边，避免 pointermove / rAF 每帧 getBoundingClientRect 触发同步布局 */
  const scrollViewTopRef = useRef<number | null>(null)
  const pointerYRef = useRef<number | null>(null)
  const lastPointerYRef = useRef<number | null>(null)
  const pointerClientYRef = useRef<number | null>(null)
  const selectedKeyRef = useRef<string | null>(selectedKey)
  const viewportHeightRef = useRef(viewportHeight)
  const visibleRef = useRef<VisibleEntry[]>([])
  const visibleRangeRef = useRef('')
  const lastTickRef = useRef<number | null>(null)
  const lastQueryRef = useRef(query)
  const pinyinVersion = usePinyinEngine()

  const filteredItems = useMemo(() => {
    void pinyinVersion
    return searchByLabel(items, query, getLabel)
  }, [items, query, getLabel, pinyinVersion])

  const playingSet = useMemo(
    () => (playingKeys instanceof Set ? playingKeys : new Set(playingKeys ?? [])),
    [playingKeys]
  )

  const selectedIndex = useMemo(() => {
    if (!selectedKey) return -1
    return filteredItems.findIndex((item) => getKey(item) === selectedKey)
  }, [filteredItems, selectedKey, getKey])

  const getItemTop = useCallback(
    (index: number) =>
      RAIL_PADDING +
      index * SMALL_ITEM_HEIGHT +
      (selectedIndex >= 0 && index > selectedIndex ? BIG_ITEM_HEIGHT - SMALL_ITEM_HEIGHT : 0),
    [selectedIndex]
  )

  const getItemHeight = useCallback(
    (index: number) => (index === selectedIndex ? BIG_ITEM_HEIGHT : SMALL_ITEM_HEIGHT),
    [selectedIndex]
  )

  const totalHeight =
    RAIL_PADDING * 2 +
    filteredItems.length * SMALL_ITEM_HEIGHT +
    (selectedIndex >= 0 ? BIG_ITEM_HEIGHT - SMALL_ITEM_HEIGHT : 0)
  const totalHeightRef = useRef(totalHeight)
  totalHeightRef.current = totalHeight

  // 自绘滚动条：仅滚动/悬停时显现，位置和高度每帧按真实滚动进度更新，不占布局宽度、
  // 不改变封面列中轴；静止且指针离开后淡出。
  const syncScrollThumb = useCallback(() => {
    const thumb = thumbRef.current
    if (!thumb) return
    const el = scrollRef.current
    const viewH = el?.clientHeight || viewportHeightRef.current || FALLBACK_VIEWPORT_HEIGHT
    const contentH = Math.max(el?.scrollHeight || 0, totalHeightRef.current)
    if (contentH <= viewH + 0.5) return
    const thumbH = Math.max(28, Math.min(viewH - 8, Math.round(viewH * (viewH / contentH))))
    const maxScroll = Math.max(1, contentH - viewH)
    const travel = Math.max(0, viewH - thumbH)
    const top = Math.max(0, Math.min(1, (el?.scrollTop ?? 0) / maxScroll)) * travel
    const nextHeight = `${thumbH}px`
    const nextTransform = `translateY(${Math.round(top)}px)`
    if (thumb.style.height !== nextHeight) thumb.style.height = nextHeight
    if (thumb.style.transform !== nextTransform) thumb.style.transform = nextTransform
  }, [])

  const markScrolling = useCallback(() => {
    // 滚动中保持高亮，停下来 650ms 后再交给悬停 / 淡出状态
    setScrolling(true)
    if (scrollFeedbackTimerRef.current !== null) clearTimeout(scrollFeedbackTimerRef.current)
    scrollFeedbackTimerRef.current = setTimeout(() => {
      scrollFeedbackTimerRef.current = null
      setScrolling(false)
    }, 650)
  }, [])

  // 监听容器高度；测试 / 无布局环境中退回固定高度
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => {
      const next = el.clientHeight || FALLBACK_VIEWPORT_HEIGHT
      viewportHeightRef.current = next
      setViewportHeight(next)
      scrollViewTopRef.current = el.getBoundingClientRect().top
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        // StrictMode 开发期会 mount → cleanup → mount；不置空会让第二次 startScaleLoop 误判已有调度而直接返回
        rafRef.current = null
      }
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current)
        scrollRafRef.current = null
      }
      if (selectPulseTimerRef.current) {
        clearTimeout(selectPulseTimerRef.current)
        selectPulseTimerRef.current = null
      }
      if (scrollFeedbackTimerRef.current !== null) {
        clearTimeout(scrollFeedbackTimerRef.current)
        scrollFeedbackTimerRef.current = null
      }
    }
  }, [])

  // Dock 式放大动画：按指针距离计算附近条目目标倍率，逐帧插值；封面缩放、名称保持原字号并跟随下移。
  // 同时把相邻条目上下推开，避免放大后的封面互相遮挡名称（类似 Dock 图标向两侧让位）。
  const startScaleLoop = useCallback(() => {
    if (rafRef.current !== null) return
    const tick = () => {
      rafRef.current = null
      let moving = false
      const scroller = scrollRef.current
      const scrollNow = scroller?.scrollTop ?? 0
      // 直接按当前 scrollTop / clientY 实时计算指针内容坐标：
      // 滚轮滚动和鼠标移动在同一帧内保持同步，不依赖上一帧缓存的坐标；
      // 视口顶边在指针进入 / resize 时缓存，帧内不再读取 getBoundingClientRect 触发布局同步。
      const activePointerY =
        pointerClientYRef.current !== null
          ? pointerClientYRef.current - (scrollViewTopRef.current ?? 0) + scrollNow
          : null
      if (activePointerY !== null) {
        pointerYRef.current = activePointerY
        lastPointerYRef.current = activePointerY
      }
      // 指针离开后仍用最后的位置做布局锚点，让缩放和推开随倍率一起平滑收回
      const pointerY = activePointerY
      const layoutPointerY = activePointerY ?? lastPointerYRef.current
      const entries = visibleRef.current
      const viewTop = scrollNow + 4
      const viewBottom = scrollNow + (viewportHeightRef.current || FALLBACK_VIEWPORT_HEIGHT) - 4

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const lastTick = lastTickRef.current
      const dt = lastTick === null ? 16.7 : Math.min(40, Math.max(4, now - lastTick))
      lastTickRef.current = now
      const dpr =
        typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
          ? window.devicePixelRatio || 1
          : 1
      // 时间常数插值：60Hz / 120Hz 屏的手感一致，不因逐帧系数导致快慢不一
      const alpha = 1 - Math.exp(-dt / HOVER_SETTLE_MS)

      const states = entries.map((entry) => {
        const active = entry.key === selectedKeyRef.current
        const baseCover = active ? ACTIVE_COVER_SIZE : IDLE_COVER_SIZE
        const maxScale = MAX_HOVER_COVER / baseCover
        const centerBase =
          entry.top + (active ? ACTIVE_COVER_CENTER_OFFSET : IDLE_COVER_CENTER_OFFSET)
        let target = 1
        if (pointerY !== null) {
          const dist = pointerY - centerBase
          const influence = Math.exp(-(dist * dist) / (HOVER_RADIUS * HOVER_RADIUS))
          target = 1 + (maxScale - 1) * influence
        }
        let current = scalesRef.current.get(entry.key) ?? 1
        const prevBase = baseCoversRef.current.get(entry.key)
        const baseChanged = prevBase !== undefined && prevBase !== baseCover
        if (baseChanged) {
          // 选中态切换导致基准封面尺寸变化时保持当前渲染尺寸连续
          current *= prevBase / baseCover
          current = Math.min(MAX_HOVER_COVER / baseCover, Math.max(1, current))
        }
        baseCoversRef.current.set(entry.key, baseCover)
        const next = current + (target - current) * alpha
        const settled = Math.abs(target - next) < 0.0006
        const value = settled ? target : next
        if (!settled) moving = true
        return {
          entry,
          active,
          baseCover,
          baseChanged,
          current,
          value,
          centerBase,
          radius: (baseCover * value) / 2,
          labelBelow: active ? ACTIVE_LABEL_BELOW_COVER : IDLE_LABEL_BELOW_COVER,
        }
      })

      // 用累积额外间距计算推开位置：每个相邻对按所需最小间距补足差值，再按指针位置连续补偿整体偏移。
      // 不指定离散锚点，指针跨过相邻封面时布局保持连续，不会整组上下跳一下。
      const cumulative = new Array<number>(states.length)
      cumulative[0] = 0
      for (let i = 0; i < states.length - 1; i += 1) {
        const cur = states[i]
        const next = states[i + 1]
        const required = cur.radius + next.radius + cur.labelBelow + 8
        const baseGap = next.centerBase - cur.centerBase
        const extra = Math.max(0, required - baseGap)
        cumulative[i + 1] = cumulative[i] + extra
      }

      let anchorCumulative = 0
      if (layoutPointerY !== null && states.length > 0) {
        const lastIndex = states.length - 1
        if (layoutPointerY <= states[0].centerBase) {
          anchorCumulative = cumulative[0]
        } else if (layoutPointerY >= states[lastIndex].centerBase) {
          anchorCumulative = cumulative[lastIndex]
        } else {
          for (let i = 0; i < lastIndex; i += 1) {
            const from = states[i].centerBase
            const to = states[i + 1].centerBase
            if (layoutPointerY <= to) {
              const t = (layoutPointerY - from) / Math.max(1, to - from)
              anchorCumulative = cumulative[i] + (cumulative[i + 1] - cumulative[i]) * t
              break
            }
          }
        }
      }

      // 整组平移：按指针到视口上下边缘的距离连续计算，避免接近边缘时跳变
      let maxRadius = 0
      let maxLabelBelow = 0
      let hasHover = false
      for (const state of states) {
        if (state.value > 1.005) {
          hasHover = true
          if (state.radius > maxRadius) maxRadius = state.radius
          if (state.labelBelow > maxLabelBelow) maxLabelBelow = state.labelBelow
        }
      }
      let groupShift = 0
      if (hasHover && layoutPointerY !== null) {
        const reserveTop = maxRadius + 8
        const reserveBottom = maxRadius + maxLabelBelow + 8
        if (layoutPointerY < viewTop + reserveTop) {
          groupShift = viewTop + reserveTop - layoutPointerY
        } else if (layoutPointerY > viewBottom - reserveBottom) {
          groupShift = viewBottom - reserveBottom - layoutPointerY
        }
      }

      for (let i = 0; i < states.length; i += 1) {
        const { entry, baseCover, baseChanged, current, value } = states[i]
        const el = itemElsRef.current.get(entry.key)
        if (!el) continue
        if (value !== current || baseChanged) {
          scalesRef.current.set(entry.key, value)
          // 直接用布局尺寸承载放大（而不是把 52/68px 的图层用 CSS transform 放大）：
          // 按真实显示尺寸重排重绘，浏览器始终按当前大小绘制封面。
          // 尺寸对齐物理像素，避免小数像素宽度触发引擎在中间档位重采样 / 切换栅格图导致忽糊忽清。
          const coverText = `${snapCoverSize(baseCover * value, dpr)}px`
          if (lastCoverSizeRef.current.get(entry.key) !== coverText) {
            lastCoverSizeRef.current.set(entry.key, coverText)
            el.style.setProperty('--rail-cover-size', coverText)
          }
          const labelShiftText = `${snapToDevicePixel((baseCover * (value - 1)) / 2, dpr)}px`
          if (lastLabelShiftRef.current.get(entry.key) !== labelShiftText) {
            lastLabelShiftRef.current.set(entry.key, labelShiftText)
            el.style.setProperty('--rail-label-shift', labelShiftText)
          }
        }
        const wrapper = wrapperElsRef.current.get(entry.key)
        if (wrapper) {
          const nextZ = value > 1.015 ? String(30 + Math.round(value * 10)) : ''
          if (wrapper.style.zIndex !== nextZ) wrapper.style.zIndex = nextZ
        }
        const shiftText = `${snapToDevicePixel(cumulative[i] - anchorCumulative + groupShift, dpr)}px`
        if (lastShiftRef.current.get(entry.key) !== shiftText) {
          lastShiftRef.current.set(entry.key, shiftText)
          el.style.setProperty('--rail-shift-y', shiftText)
        }
      }
      if (moving) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        lastTickRef.current = null
      }
    }
    lastTickRef.current = null
    rafRef.current = requestAnimationFrame(tick)
  }, [])

  // 选中项滚动到视口内（打开详情 / 右侧切换时同步左侧位置）
  useEffect(() => {
    const el = scrollRef.current
    if (!el || !selectedKey || selectedIndex < 0) return
    const viewHeight = el.clientHeight || viewportHeight
    const itemTop = getItemTop(selectedIndex)
    const itemHeight = BIG_ITEM_HEIGHT
    const itemBottom = itemTop + itemHeight
    const viewTop = el.scrollTop
    const viewBottom = viewTop + viewHeight
    if (itemTop >= viewTop && itemBottom <= viewBottom) return
    const target = Math.max(
      0,
      Math.min(itemTop - (viewHeight - itemHeight) / 2, Math.max(0, totalHeight - viewHeight))
    )
    // 与列表「正在播放」定位共用同一套弹性滚动：先减速、轻微过冲再回弹，
    // 不再让选中项“瞬间蹦到”鼠标位置；用户手动滚动/点击会立即中断。
    animateElasticScroll(el, target, { preset: 'rail' })
    // 立即落位（降级 / 测试环境）时同步虚拟范围，避免不派发 scroll 事件导致目标项未挂载
    if (!shouldAnimateElasticScroll(el)) setScrollTop(target)
  }, [selectedKey, selectedIndex, getItemTop, viewportHeight, totalHeight])

  // 搜索词变化时回到列表顶部（首次挂载不重置，保留选中项定位）
  useEffect(() => {
    if (lastQueryRef.current === query) return
    lastQueryRef.current = query
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = 0
    setScrollTop(0)
  }, [query])

  useLayoutEffect(() => {
    selectedKeyRef.current = selectedKey
    startScaleLoop()
  }, [selectedKey, startScaleLoop])

  // 条目筛选 / 详情切换 / 视口尺寸变化后同步自定义滚动条高度与位置
  useLayoutEffect(() => {
    syncScrollThumb()
  }, [filteredItems.length, selectedIndex, viewportHeight, syncScrollThumb])

  const handleScroll = () => {
    markScrolling()
    // 滚动事件当下就排入下一帧的放大 tick，与浏览器滚动同帧执行，避免多等一帧
    startScaleLoop()
    if (scrollRafRef.current !== null) return
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null
      const el = scrollRef.current
      if (!el) return
      const nextTop = el.scrollTop
      syncScrollThumb()
      if (pointerClientYRef.current !== null) {
        if (scrollViewTopRef.current === null) {
          scrollViewTopRef.current = el.getBoundingClientRect().top
        }
        const nextPointerY = pointerClientYRef.current - (scrollViewTopRef.current ?? 0) + nextTop
        pointerYRef.current = nextPointerY
        lastPointerYRef.current = nextPointerY
      }
      // 虚拟列表只在可见范围跨过条目边界时更新 state，滚动过程不再逐帧重渲染整个 rail
      const viewH = viewportHeightRef.current || FALLBACK_VIEWPORT_HEIGHT
      const nextStart = Math.max(
        0,
        Math.floor(Math.max(0, nextTop - RAIL_PADDING) / SMALL_ITEM_HEIGHT) - OVERSCAN
      )
      const nextEnd = Math.min(
        filteredItems.length,
        Math.ceil(Math.max(0, nextTop + viewH - RAIL_PADDING) / SMALL_ITEM_HEIGHT) + OVERSCAN + 2
      )
      if (`${nextStart}:${nextEnd}` !== visibleRangeRef.current) {
        setScrollTop(nextTop)
      }
      startScaleLoop()
    })
  }

  const handlePointerEnter = () => {
    const el = scrollRef.current
    if (!el) return
    scrollViewTopRef.current = el.getBoundingClientRect().top
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current
    if (!el) return
    if (scrollViewTopRef.current === null) {
      scrollViewTopRef.current = el.getBoundingClientRect().top
    }
    pointerClientYRef.current = event.clientY
    pointerYRef.current = event.clientY - (scrollViewTopRef.current ?? 0) + el.scrollTop
    startScaleLoop()
  }

  const handlePointerLeave = () => {
    pointerClientYRef.current = null
    pointerYRef.current = null
    startScaleLoop()
  }

  const handleSelectItem = useCallback(
    (item: T) => {
      // 点击选中反馈：给选中项一个短促的弹性放大回弹，避免只有“瞬间换位”没有点击感
      const key = getKey(item)
      setSelectionPulseKey(key)
      if (selectPulseTimerRef.current) clearTimeout(selectPulseTimerRef.current)
      selectPulseTimerRef.current = setTimeout(() => setSelectionPulseKey(null), 460)
      onSelect(item)
    },
    [getKey, onSelect]
  )

  // 用最小行高估算视口范围：选中项略高只会让实际条目更少，不会漏挂载
  // 条目在未悬停的静止状态下没有占满视口时，整个列表生命周期内都不显示滚动条占位：
  // 悬停放大只通过 transform / 绝对定位视觉层实现，可能把 scrollable overflow 临时撑高，
  // 若此时才出现滚动条，会把整列封面向左挤一下并造成中轴偏移。隐藏滚动条但保留
  // overflow-y-auto，滚轮 / 触控板上下滚动逻辑仍然正常。
  const railFitsWithoutScrollbar = totalHeight <= viewportHeight + 0.5
  const scrollbarState = railFitsWithoutScrollbar ? 'hidden' : 'visible'

  const start = Math.max(
    0,
    Math.floor(Math.max(0, scrollTop - RAIL_PADDING) / SMALL_ITEM_HEIGHT) - OVERSCAN
  )
  const end = Math.min(
    filteredItems.length,
    Math.ceil(Math.max(0, scrollTop + viewportHeight - RAIL_PADDING) / SMALL_ITEM_HEIGHT) +
      OVERSCAN +
      2
  )
  visibleRangeRef.current = `${start}:${end}`
  const visibleItems = filteredItems.slice(start, end)
  const visibleEntries = visibleItems.map((item, offset) => {
    const index = start + offset
    const key = getKey(item)
    return {
      item,
      index,
      key,
      top: getItemTop(index),
      height: getItemHeight(index),
    }
  })
  visibleRef.current = visibleEntries.map(({ key, top, height }) => ({ key, top, height }))

  // 在子项 passive effect 发起单张封面请求前先登记批量预取：子项会直接采用批量 promise，
  // 把侧栏当前可见 + overscan 条目合并成一次 IPC，而不是逐项排队。
  useLayoutEffect(() => {
    if (!onVisibleItemsChange || start >= end) return
    onVisibleItemsChange(filteredItems.slice(start, end))
  }, [start, end, filteredItems, onVisibleItemsChange])

  return (
    <nav
      aria-label={ariaLabel}
      data-rail-scrolling={scrolling ? 'true' : 'false'}
      className="entity-rail relative h-full min-h-0 w-[184px] shrink-0 border-r border-[color:var(--hairline)] bg-black/[0.12]"
    >
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onPointerEnter={handlePointerEnter}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className="entity-rail-scroll h-full overflow-y-auto overflow-x-hidden overscroll-contain"
        data-entity-rail-scroll
        data-rail-scrollbar={scrollbarState}
      >
        {filteredItems.length === 0 ? (
          <p className="px-4 py-6 text-center text-[12px] text-zinc-500">
            未找到匹配的{switchLabel}
          </p>
        ) : (
          <div className="relative w-full" style={{ height: totalHeight }}>
            {visibleEntries.map(({ item, key, top, height }) => {
              const label = getLabel(item)
              const active = key === selectedKey
              const isPlaying = playingSet.has(key)
              return (
                <div
                  key={key}
                  ref={(el) => {
                    const map = wrapperElsRef.current
                    if (el) map.set(key, el)
                    else map.delete(key)
                  }}
                  className={cn(
                    'entity-rail-row absolute inset-x-0 flex items-center justify-center hover:z-20',
                    active && 'z-10'
                  )}
                  style={{ top, height }}
                >
                  <button
                    type="button"
                    ref={(el) => {
                      const map = itemElsRef.current
                      if (el) {
                        map.set(key, el)
                        // 内联回调 ref 每次重渲染都会先收到 null 再收到同一个节点；
                        // 只在真正的全新 DOM 节点上初始化动画变量，避免滚动刷新范围时把缩放和位移清零
                        if (!initializedElsRef.current.has(el)) {
                          initializedElsRef.current.add(el)
                          scalesRef.current.set(key, 1)
                          baseCoversRef.current.delete(key)
                          const initialCoverSize = `${active ? ACTIVE_COVER_SIZE : IDLE_COVER_SIZE}px`
                          lastShiftRef.current.set(key, '0px')
                          lastCoverSizeRef.current.set(key, initialCoverSize)
                          lastLabelShiftRef.current.set(key, '0px')
                          // 初始尺寸直接写入布局变量：新挂载的选中项也保持 68px，
                          // 不再依赖第一次 tick 的 baseChanged（新节点 prevBase 为空，不会触发更新）
                          el.style.setProperty('--rail-cover-size', initialCoverSize)
                          el.style.removeProperty('--rail-cover-scale')
                          el.style.removeProperty('--rail-scale-inv')
                          el.style.setProperty('--rail-label-shift', '0px')
                          el.style.setProperty('--rail-shift-y', '0px')
                          const wrapper = wrapperElsRef.current.get(key)
                          if (wrapper) wrapper.style.zIndex = ''
                        }
                      } else {
                        map.delete(key)
                        lastCoverSizeRef.current.delete(key)
                        lastLabelShiftRef.current.delete(key)
                        lastShiftRef.current.delete(key)
                      }
                    }}
                    data-rail-key={key}
                    data-rail-playing={isPlaying ? 'true' : undefined}
                    data-rail-active={active ? 'true' : undefined}
                    aria-label={`切换到${switchLabel} ${label}`}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => handleSelectItem(item)}
                    onContextMenu={
                      onItemContextMenu ? (e) => onItemContextMenu(item, e) : undefined
                    }
                    data-context-hint={onItemContextMenu ? 'true' : undefined}
                    className={cn(
                      'entity-rail-item group relative flex flex-col items-center justify-start rounded-[28px] text-center',
                      selectionPulseKey === key && 'entity-rail-item-selection-pop',
                      'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/50',
                      active
                        ? 'h-[96px] w-[148px] gap-1 px-1 pt-1 text-white'
                        : 'h-[78px] w-[124px] gap-1 px-1 pt-1 text-zinc-400 hover:text-zinc-100'
                    )}
                  >
                    <span
                      data-rail-cover
                      data-rail-size={active ? 'active' : 'idle'}
                      className={cn(
                        'entity-rail-cover relative flex shrink-0 items-center justify-center',
                        active ? 'h-[68px] w-[68px]' : 'h-[52px] w-[52px]'
                      )}
                    >
                      <span className="entity-rail-cover-visual relative flex shrink-0 items-center justify-center">
                        {renderCover(item, active)}
                        {isPlaying && (
                          <span
                            aria-hidden="true"
                            data-rail-playing-marker
                            className={cn(
                              'entity-rail-playing-marker absolute z-10 flex items-center justify-center rounded-full bg-[var(--surface-1)] shadow-[0_2px_6px_rgba(0,0,0,0.45)]',
                              active ? '-right-1.5 -top-1.5 h-4 w-4' : '-right-1 -top-1 h-3 w-3'
                            )}
                          >
                            <span
                              className={cn('rounded-full', active ? 'h-2 w-2' : 'h-1.5 w-1.5')}
                              style={{ backgroundColor: 'var(--primary-color, #fff)' }}
                            />
                          </span>
                        )}
                      </span>
                    </span>
                    <span
                      className={cn(
                        'entity-rail-label block w-full truncate',
                        active
                          ? 'text-[12px] font-semibold leading-[16px] text-white'
                          : 'text-[11px] font-medium leading-[14px]'
                      )}
                    >
                      {label}
                    </span>
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
      {!railFitsWithoutScrollbar && (
        <div
          ref={thumbRef}
          aria-hidden="true"
          data-rail-scroll-thumb
          className="entity-rail-scroll-thumb"
        />
      )}
    </nav>
  )
}
