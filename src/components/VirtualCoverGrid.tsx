import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { cn } from '../utils/cn'
import { animateElasticScroll } from '../utils/elasticScroll'
import { useViewActive } from '../app/viewActivity'
import { GRID_NEIGHBOR_MOTION, computeGridNeighborStrength } from '../utils/gridNeighborHover'
import { prefersReducedMotionNow } from '../utils/accessibilityPreferences'

/** 卡片移除退场保留时长：覆盖 CSS 170ms 退场动画，兜底清理计时器 */
const GRID_CARD_REMOVAL_MS = 220
const GRID_CARD_FLIP_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const TRAILING_GRID_KEY = '__virtual-grid-trailing__'

function shouldReduceGridMotion(): boolean {
  if (
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('low-performance')
  ) {
    return true
  }
  return prefersReducedMotionNow()
}

interface GridLayoutSnapshot {
  columns: number
  columnWidth: number
  rowStride: number
  gapX: number
  paddingX: number
  paddingY: number
}

interface GridRemovalGhost {
  id: string
  key: string
  node: ReactNode
  style: CSSProperties
}

/** 卡片封面下方文字区的固定占位高度（两行标题 + 一行副标题 + 间距），保证虚拟行等高 */
// 封面下方文字区高度：需容纳 10px 间距 + 两行标题（36px）+ 曲目数/副标题下沿，
// 68 时在 2 列窄窗口下「N 首」的字符下沿会被下一行封面圆角压住，这里留出 8px 余量。
const CARD_TEXT_HEIGHT = 76

export interface VirtualCoverGridHandle {
  /** 将指定 key 的卡片滚动到视口内并返回是否找到 */
  scrollToKey: (
    key: string,
    options?: { align?: 'start' | 'center' | 'end' | 'auto'; behavior?: ScrollBehavior }
  ) => boolean
  scrollToIndex: (
    index: number,
    options?: { align?: 'start' | 'center' | 'end' | 'auto'; behavior?: ScrollBehavior }
  ) => void
  getScrollElement: () => HTMLDivElement | null
  /** 命中测试：返回屏幕坐标 (clientX, clientY) 对应的卡片槽位索引（0-based，越界自动钳制） */
  getSlotIndexAtPoint: (clientX: number, clientY: number, itemCount: number) => number | null
}

export interface CoverGridReorderPreview {
  /** 正在被拖起（用占位样式显示）的卡片 key */
  draggingKey: string
  /** 拖动中的预览顺序（卡片 key 列表）；原 DOM 顺序保持不变，仅用 transform 让位 */
  order: string[]
}

interface VirtualCoverGridProps<T> {
  items: T[]
  itemKey: (item: T) => string
  renderItem: (item: T, index: number, preload: boolean) => ReactNode
  minColumnWidth?: number
  gapX?: number
  gapY?: number
  paddingX?: number
  paddingY?: number
  overscan?: number
  className?: string
  ariaLabel?: string
  /** 手机 App 式拖动排序预览：非空时用 transform 平滑移动其余卡片，不改变虚拟列表原始顺序 */
  reorderPreview?: CoverGridReorderPreview | null
  /** 可选：在全部 items 之后追加一个不参与拖动/定位的尾部项（如歌单页「新建歌单」虚线占位卡） */
  trailingItem?: ReactNode
  /** 可选：滚动时通知当前应预取的 items 下标区间 [startIndex, endIndex)，供上层批量预取封面 */
  onPrefetchWindowChange?: (startIndex: number, endIndex: number) => void
}

/**
 * 专辑 / 歌手 / 歌单共用的虚拟化封面网格。
 *
 * 只挂载视口附近的行，显著减少大曲库下同时在 DOM 中的卡片与封面解码请求；
 * `preload` 仅在当前可视行 ± 1 行内为 true，卡片据此调度封面 / 头像加载。
 */
const VirtualCoverGridInner = forwardRef<VirtualCoverGridHandle, VirtualCoverGridProps<unknown>>(
  function VirtualCoverGrid(
    {
      items,
      itemKey,
      renderItem,
      minColumnWidth = 150,
      gapX = 16,
      gapY = 24,
      paddingX = 24,
      paddingY = 20,
      overscan = 2,
      className,
      ariaLabel,
      reorderPreview = null,
      trailingItem,
      onPrefetchWindowChange,
    },
    ref
  ) {
    const scrollRef = useRef<HTMLDivElement>(null)
    const [viewport, setViewport] = useState({ width: 0, height: 0 })
    const viewActive = useViewActive()

    // 卡片移除动效：items 删除卡片时保留被移除卡片的旧节点做原位淡出，
    // 其余卡片用一次性 WAAPI FLIP 从旧槽位滑到新槽位；滚动/拖拽排序期间不触发。
    const [leavingCards, setLeavingCards] = useState<GridRemovalGhost[]>([])
    const leavingTimersRef = useRef<Map<string, number>>(new Map())
    const leavingSeqRef = useRef(0)
    const currentGridVisibleRef = useRef<Map<string, { index: number; node: ReactNode }>>(new Map())
    const previousGridRef = useRef<{
      itemsRef: unknown[]
      itemKeys: string[]
      visible: Map<string, { index: number; node: ReactNode }>
      layout: GridLayoutSnapshot
    } | null>(null)

    // 网格近邻 hover：直接用 rAF 写卡片封面的内联 scale / translate / filter / box-shadow，
    // 不经过 React 状态，指针在网格上滑动时不会触发卡片重渲染或布局重排。
    const neighborPointerRef = useRef({ x: 0, y: 0 })
    const neighborRafRef = useRef<number | null>(null)
    const neighborStyledRef = useRef<Set<HTMLElement>>(new Set())
    const reorderActiveRef = useRef(Boolean(reorderPreview))
    reorderActiveRef.current = Boolean(reorderPreview)

    const clearNeighborCoverStyle = (el: HTMLElement) => {
      el.style.removeProperty('scale')
      el.style.removeProperty('translate')
      el.style.removeProperty('filter')
      el.style.removeProperty('box-shadow')
    }

    const resetNeighborHover = useCallback(() => {
      if (neighborRafRef.current !== null) {
        cancelAnimationFrame(neighborRafRef.current)
        neighborRafRef.current = null
      }
      neighborStyledRef.current.forEach(clearNeighborCoverStyle)
      neighborStyledRef.current.clear()
    }, [])

    const applyNeighborHover = useCallback(() => {
      const scroller = scrollRef.current
      if (!scroller || reorderActiveRef.current) return
      const motion = GRID_NEIGHBOR_MOTION
      const pointer = neighborPointerRef.current
      const styled = neighborStyledRef.current
      const covers = scroller.querySelectorAll<HTMLElement>('.grid-neighbor-cover')
      const seen = new Set<HTMLElement>()
      covers.forEach((el) => {
        const rect = el.getBoundingClientRect()
        if (rect.width <= 0 || rect.height <= 0) return
        const dx = pointer.x - (rect.left + rect.width / 2)
        const dy = pointer.y - (rect.top + rect.height / 2)
        const strength = computeGridNeighborStrength(
          Math.hypot(dx, dy),
          Math.max(rect.width, rect.height),
          motion.radius
        )
        if (strength === 0) {
          if (styled.has(el)) {
            clearNeighborCoverStyle(el)
            styled.delete(el)
          }
          return
        }
        seen.add(el)
        styled.add(el)
        el.style.scale = (1 + (motion.peakScale - 1) * strength).toFixed(4)
        el.style.translate = `0 ${(-motion.liftPx * strength).toFixed(2)}px`
        el.style.filter =
          motion.brightness > 0
            ? `brightness(${(1 + motion.brightness * strength).toFixed(3)})`
            : ''
        el.style.boxShadow = `0 ${(12 + 8 * strength).toFixed(1)}px ${(28 + 12 * strength).toFixed(1)}px -18px rgba(0, 0, 0, ${(0.85 - 0.05 * strength).toFixed(2)})`
      })
      styled.forEach((el) => {
        if (seen.has(el)) return
        clearNeighborCoverStyle(el)
        styled.delete(el)
      })
    }, [])

    const handleGridPointerMove = useCallback(
      (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.pointerType === 'touch') return
        if (reorderActiveRef.current) return
        if (document.documentElement.classList.contains('low-performance')) return
        if (
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
          return
        }
        neighborPointerRef.current = { x: event.clientX, y: event.clientY }
        if (neighborRafRef.current !== null) return
        neighborRafRef.current = requestAnimationFrame(() => {
          neighborRafRef.current = null
          applyNeighborHover()
        })
      },
      [applyNeighborHover]
    )

    useEffect(() => {
      if (reorderPreview) resetNeighborHover()
    }, [reorderPreview, resetNeighborHover])

    useEffect(() => {
      if (!viewActive) resetNeighborHover()
    }, [viewActive, resetNeighborHover])

    useEffect(() => resetNeighborHover, [resetNeighborHover])

    useLayoutEffect(() => {
      const el = scrollRef.current
      if (!el) return
      const measure = () => {
        // 隐藏视图时（display:none）所有布局尺寸都为 0：不能用 0 覆盖最后一次有效视口，
        // 否则列数、行高与虚拟范围会被清空，重新显示时首帧会空白或跳回顶部
        if (!viewActive) return
        // 始终用「外宽 - 固定滚动条槽 10px」计算可用宽度（与 base.css 的
        // ::-webkit-scrollbar width: 10px 对齐），不要用 clientWidth：
        // clientWidth 会随滚动条出现/消失变化 10px，进而改变列宽与行高，
        // 内容总高度一旦在视口阈值附近来回跨越，右侧滚动条就会无限闪烁抖动。
        const outerWidth = el.offsetWidth || el.clientWidth
        const outerHeight = el.clientHeight || el.offsetHeight
        if (outerWidth <= 0 || outerHeight <= 0) return
        const width = Math.max(0, outerWidth - 10)
        const height = outerHeight
        setViewport((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height }
        )
      }
      measure()
      if (typeof ResizeObserver === 'undefined') return
      const observer = new ResizeObserver(measure)
      if (typeof observer.observe !== 'function') return
      observer.observe(el)
      return () => observer.disconnect()
    }, [viewActive])

    const contentWidth = Math.max(0, viewport.width - paddingX * 2)
    const columns = Math.max(
      1,
      contentWidth > 0 ? Math.floor((contentWidth + gapX) / (minColumnWidth + gapX)) : 1
    )
    const columnWidth =
      contentWidth > 0 && columns > 0
        ? (contentWidth - gapX * (columns - 1)) / columns
        : minColumnWidth
    const rowHeight = Math.max(1, columnWidth + CARD_TEXT_HEIGHT)
    const rowStride = rowHeight + gapY
    const hasTrailingItem =
      trailingItem !== undefined && trailingItem !== null && trailingItem !== false
    const totalItemCount = items.length + (hasTrailingItem ? 1 : 0)
    const rowCount = Math.ceil(totalItemCount / columns)

    const virtualizer = useVirtualizer({
      count: rowCount,
      getScrollElement: () => scrollRef.current,
      estimateSize: () => rowStride,
      overscan,
      // 视图常驻隐藏期间保留缓存测量，避免 0 尺寸清空已渲染行
      useCachedMeasurements: !viewActive,
    })

    // 列数 / 卡片高度变化（窗口缩放、侧栏切换）或从隐藏恢复可见时重新计算行高
    useEffect(() => {
      if (!viewActive) return
      virtualizer.measure()
    }, [viewActive, columns, rowStride, virtualizer])

    // 从滚动容器当前 DOM 宽度实时计算列数 / 行高：网格刚挂载（如从歌手切到专辑网格）时
    // React state 里的 viewport 仍是首帧 0，若用闭包 columns=1 计算行号会把目标滚到错误位置。
    const readLiveLayout = useCallback(() => {
      const scroller = scrollRef.current
      const outerWidth = scroller?.offsetWidth || scroller?.clientWidth || 0
      const width = outerWidth > 0 ? Math.max(0, outerWidth - 10) : viewport.width
      if (width <= 0) return { columns, rowHeight, rowStride }
      const liveContentWidth = Math.max(0, width - paddingX * 2)
      const liveColumns = Math.max(
        1,
        Math.floor((liveContentWidth + gapX) / (minColumnWidth + gapX))
      )
      const liveColumnWidth = (liveContentWidth - gapX * (liveColumns - 1)) / liveColumns
      const liveRowHeight = Math.max(1, liveColumnWidth + CARD_TEXT_HEIGHT)
      return {
        columns: liveColumns,
        rowHeight: liveRowHeight,
        rowStride: liveRowHeight + gapY,
      }
    }, [columns, gapX, gapY, minColumnWidth, paddingX, rowHeight, rowStride, viewport.width])

    // 专辑 / 歌手 / 歌单卡片定位：与列表、EntityRail 共用同一套弹性滚动曲线。
    // 行高固定，可直接由行号算出目标 scrollTop；无布局尺寸的测试环境退回原逻辑。
    const scrollToGridRow = useCallback(
      (
        rowIndex: number,
        options?: { align?: 'start' | 'center' | 'end' | 'auto'; behavior?: ScrollBehavior },
        layout?: { rowHeight: number; rowStride: number }
      ) => {
        const scroller = scrollRef.current
        if (!scroller) return
        const align = options?.align ?? 'center'
        const viewportHeight = scroller.clientHeight
        if (viewportHeight <= 0 || scroller.scrollHeight <= 0) {
          const mountedRow = scroller.querySelector<HTMLElement>(`[data-grid-row="${rowIndex}"]`)
          const behavior = options?.behavior ?? 'smooth'
          if (mountedRow && typeof mountedRow.scrollIntoView === 'function') {
            mountedRow.scrollIntoView({ behavior, block: 'center' })
            return
          }
          virtualizer.scrollToIndex(rowIndex, { align, behavior })
          return
        }
        const liveLayout = layout ?? readLiveLayout()
        const { rowHeight: liveRowHeight, rowStride: liveRowStride } = liveLayout
        const rowTop = paddingY + rowIndex * liveRowStride
        let target: number
        if (align === 'start') {
          target = rowTop - paddingY
        } else if (align === 'end') {
          target = rowTop + liveRowHeight - viewportHeight + paddingY
        } else if (align === 'auto') {
          const current = scroller.scrollTop
          if (rowTop >= current && rowTop + liveRowHeight <= current + viewportHeight)
            target = current
          else if (rowTop < current) target = rowTop
          else target = rowTop + liveRowHeight - viewportHeight
        } else {
          target = rowTop + liveRowHeight / 2 - viewportHeight / 2
        }
        animateElasticScroll(scroller, Math.max(0, target), {
          preset: 'rail',
          // 列表 ↔ 详情切换联动时需要在隐藏网格中立即落位，不走弹性滚动动画
          animate: options?.behavior !== 'auto',
        })
      },
      [paddingY, readLiveLayout, virtualizer]
    )

    useImperativeHandle(
      ref,
      () => ({
        scrollToKey: (key, options) => {
          const index = items.findIndex((item) => itemKey(item) === key)
          if (index < 0) return false
          const layout = readLiveLayout()
          scrollToGridRow(Math.floor(index / layout.columns), options, layout)
          return true
        },
        scrollToIndex: (index, options) => {
          if (index < 0 || index >= items.length) return
          const layout = readLiveLayout()
          scrollToGridRow(Math.floor(index / layout.columns), options, layout)
        },
        getScrollElement: () => scrollRef.current,
        getSlotIndexAtPoint: (clientX, clientY, itemCount) => {
          const el = scrollRef.current
          if (!el || itemCount <= 0 || columns <= 0 || columnWidth <= 0) return null
          const rect = el.getBoundingClientRect()
          // 转换到滚动内容坐标系，自动把 scrollTop / scrollLeft 计入
          const contentX = clientX - rect.left + el.scrollLeft - paddingX
          const contentY = clientY - rect.top + el.scrollTop - paddingY
          const col = Math.min(
            columns - 1,
            Math.max(0, Math.floor(contentX / (columnWidth + gapX)))
          )
          const row = Math.max(0, Math.floor(contentY / rowStride))
          return Math.min(itemCount - 1, row * columns + col)
        },
      }),
      [
        items,
        itemKey,
        columns,
        columnWidth,
        gapX,
        rowStride,
        paddingX,
        paddingY,
        readLiveLayout,
        scrollToGridRow,
      ]
    )

    const previewOrderIndex = new Map<string, number>()
    if (reorderPreview) {
      reorderPreview.order.forEach((key, index) => previewOrderIndex.set(key, index))
    }

    const virtualRows = virtualizer.getVirtualItems()
    const scrollOffset = virtualizer.scrollOffset ?? 0
    const viewportHeight = viewport.height > 0 ? viewport.height : 600
    const totalHeight = virtualizer.getTotalSize() + paddingY * 2

    // 预取窗口：当前视口行 + 后方 1 行 + 前方 6 行（快速滚动时提前让后端并行生成 512px 封面）
    const firstVisibleRow = Math.max(0, Math.floor((scrollOffset - paddingY) / rowStride))
    const lastVisibleRow = Math.min(
      Math.max(0, rowCount - 1),
      Math.floor((scrollOffset + viewportHeight - paddingY) / rowStride)
    )
    const prefetchStartIndex = Math.min(items.length, Math.max(0, firstVisibleRow - 1) * columns)
    const prefetchEndIndex = Math.min(items.length, (lastVisibleRow + 6) * columns)
    // 用 layout effect：必须在卡片自己的 useEffect 单张请求之前登记批量 pending promise，
    // 否则快速滚动到新位置时卡片先各发一张单请求，批量合并失效、封面明显慢一拍。
    useLayoutEffect(() => {
      if (!viewActive) return
      if (!onPrefetchWindowChange || items.length === 0) return
      onPrefetchWindowChange(prefetchStartIndex, prefetchEndIndex)
    }, [viewActive, onPrefetchWindowChange, items.length, prefetchStartIndex, prefetchEndIndex])

    useLayoutEffect(() => {
      const previous = previousGridRef.current
      const itemsChanged = Boolean(previous && previous.itemsRef !== items)
      const currentKeys = previous && !itemsChanged ? previous.itemKeys : items.map(itemKey)
      const currentLayout: GridLayoutSnapshot = {
        columns,
        columnWidth,
        rowStride,
        gapX,
        paddingX,
        paddingY,
      }
      const currentVisible = currentGridVisibleRef.current

      if (previous && itemsChanged) {
        const currentKeySet = new Set(currentKeys)
        const removedKeys = previous.itemKeys.filter((key) => !currentKeySet.has(key))
        const layout = previous.layout
        const layoutSame =
          layout.columns === currentLayout.columns &&
          layout.columnWidth === currentLayout.columnWidth &&
          layout.rowStride === currentLayout.rowStride &&
          layout.gapX === currentLayout.gapX &&
          layout.paddingX === currentLayout.paddingX &&
          layout.paddingY === currentLayout.paddingY

        if (
          removedKeys.length > 0 &&
          items.length > 0 &&
          viewActive &&
          layoutSame &&
          !reorderPreview &&
          !shouldReduceGridMotion()
        ) {
          const ghosts: GridRemovalGhost[] = []
          removedKeys.forEach((key) => {
            const snapshot = previous.visible.get(key)
            if (!snapshot) return
            const row = Math.floor(snapshot.index / layout.columns)
            const col = snapshot.index % layout.columns
            leavingSeqRef.current += 1
            ghosts.push({
              id: `${key}:${leavingSeqRef.current}`,
              key,
              node: snapshot.node,
              style: {
                position: 'absolute',
                left: layout.paddingX + col * (layout.columnWidth + layout.gapX),
                top: layout.paddingY + row * layout.rowStride,
                width: layout.columnWidth,
                zIndex: 3,
                pointerEvents: 'none',
              },
            })
          })
          if (ghosts.length > 0) {
            setLeavingCards((prev) => [...prev, ...ghosts])
            ghosts.forEach((ghost) => {
              const timer = window.setTimeout(() => {
                leavingTimersRef.current.delete(ghost.id)
                setLeavingCards((prev) => prev.filter((card) => card.id !== ghost.id))
              }, GRID_CARD_REMOVAL_MS)
              leavingTimersRef.current.set(ghost.id, timer)
            })
          }

          const gridEl = scrollRef.current
          if (gridEl) {
            gridEl.querySelectorAll<HTMLElement>('[data-grid-key]').forEach((el) => {
              const key = el.dataset.gridKey
              if (!key) return
              const oldSnapshot = previous.visible.get(key)
              const newSnapshot = currentVisible.get(key)
              if (!oldSnapshot || !newSnapshot || oldSnapshot.index === newSnapshot.index) return
              const oldRow = Math.floor(oldSnapshot.index / layout.columns)
              const oldCol = oldSnapshot.index % layout.columns
              const newRow = Math.floor(newSnapshot.index / layout.columns)
              const newCol = newSnapshot.index % layout.columns
              const dx = (oldCol - newCol) * (layout.columnWidth + layout.gapX)
              const dy = (oldRow - newRow) * layout.rowStride
              if (dx === 0 && dy === 0) return
              if (typeof el.animate !== 'function') return
              const animation = el.animate(
                [
                  { transform: `translate3d(${dx}px, ${dy}px, 0)` },
                  { transform: 'translate3d(0, 0, 0)' },
                ],
                { duration: 200, easing: GRID_CARD_FLIP_EASE }
              )
              animation.addEventListener('finish', () => animation.cancel(), { once: true })
            })
          }
        }
      }

      previousGridRef.current = {
        itemsRef: items,
        itemKeys: currentKeys,
        visible: currentVisible,
        layout: currentLayout,
      }
    }, [
      items,
      itemKey,
      columns,
      columnWidth,
      rowStride,
      gapX,
      paddingX,
      paddingY,
      reorderPreview,
      viewActive,
    ])

    useEffect(
      () => () => {
        leavingTimersRef.current.forEach((timer) => window.clearTimeout(timer))
        leavingTimersRef.current.clear()
      },
      []
    )

    const currentVisibleNodes = new Map<string, { index: number; node: ReactNode }>()
    currentGridVisibleRef.current = currentVisibleNodes

    return (
      <div
        ref={scrollRef}
        role="list"
        aria-label={ariaLabel}
        data-virtual-cover-grid
        onPointerMove={handleGridPointerMove}
        onPointerLeave={resetNeighborHover}
        onScroll={resetNeighborHover}
        className={cn(
          'flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]',
          className
        )}
      >
        <div className="relative w-full" style={{ height: totalHeight }}>
          {virtualRows.map((row) => {
            const startIndex = row.index * columns
            const rowItems = items.slice(startIndex, startIndex + columns)
            const trailingIndex = hasTrailingItem ? items.length : -1
            const trailingInRow =
              trailingIndex >= startIndex && trailingIndex < startIndex + columns
            // overscan 已挂载的行（视口上下各 2 行）都提前加载封面：与预取窗口重叠，
            // 正常只复用批量 pending promise；批量还没覆盖到时也能先发单张请求，
            // 不再等行真正滑入视口才开始加载而闪占位图。
            const preload =
              row.start + rowHeight >= scrollOffset - rowStride * 2 &&
              row.start <= scrollOffset + viewportHeight + rowStride * 2
            return (
              <div
                key={row.key}
                data-grid-row={row.index}
                className="absolute left-0 right-0"
                style={{
                  top: 0,
                  transform: `translateY(${paddingY + row.start}px)`,
                  paddingLeft: paddingX,
                  paddingRight: paddingX,
                }}
              >
                <div
                  className="grid"
                  style={{
                    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                    columnGap: `${gapX}px`,
                  }}
                >
                  {rowItems.map((item, offset) => {
                    const index = startIndex + offset
                    const key = itemKey(item)
                    const previewIndex = reorderPreview ? previewOrderIndex.get(key) : undefined
                    let wrapperStyle: CSSProperties | undefined
                    if (
                      reorderPreview &&
                      previewIndex !== undefined &&
                      previewIndex !== index &&
                      columns > 0
                    ) {
                      const fromRow = Math.floor(index / columns)
                      const fromCol = index % columns
                      const toRow = Math.floor(previewIndex / columns)
                      const toCol = previewIndex % columns
                      const dx = (toCol - fromCol) * (columnWidth + gapX)
                      const dy = (toRow - fromRow) * rowStride
                      if (dx !== 0 || dy !== 0) {
                        wrapperStyle = {
                          transform: `translate3d(${dx}px, ${dy}px, 0)`,
                          transition: 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
                          zIndex: key === reorderPreview.draggingKey ? 1 : 2,
                          willChange: 'transform',
                        }
                      }
                    }
                    const cardNode = renderItem(item, index, preload)
                    currentVisibleNodes.set(key, { index, node: cardNode })
                    return (
                      <div
                        key={key}
                        data-grid-key={key}
                        data-grid-index={index}
                        data-grid-preview-index={previewIndex}
                        className="relative min-w-0"
                        style={wrapperStyle}
                      >
                        {cardNode}
                      </div>
                    )
                  })}
                  {trailingInRow &&
                    (() => {
                      currentVisibleNodes.set(TRAILING_GRID_KEY, {
                        index: trailingIndex,
                        node: trailingItem,
                      })
                      return (
                        <div
                          key={TRAILING_GRID_KEY}
                          data-grid-key={TRAILING_GRID_KEY}
                          data-grid-trailing
                          data-grid-index={trailingIndex}
                          className="relative min-w-0"
                        >
                          {trailingItem}
                        </div>
                      )
                    })()}
                </div>
              </div>
            )
          })}
          {leavingCards.map((card) => (
            <div key={card.id} data-grid-removal-ghost aria-hidden="true" style={card.style}>
              <div className="grid-card-remove-ghost-inner">{card.node}</div>
            </div>
          ))}
        </div>
      </div>
    )
  }
) as <T>(
  props: VirtualCoverGridProps<T> & { ref?: React.Ref<VirtualCoverGridHandle> }
) => React.ReactElement

const VirtualCoverGrid = VirtualCoverGridInner as <T>(
  props: VirtualCoverGridProps<T> & { ref?: React.Ref<VirtualCoverGridHandle> }
) => React.ReactElement

export default VirtualCoverGrid
