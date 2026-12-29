import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type AnimationEvent as ReactAnimationEvent,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../utils/cn'
import { HORIZONTAL_VIEW_ENTER_MOTION } from '../utils/viewEnterMotion'
import {
  canUseCoverMorph,
  captureCoverSnapshot,
  compensateScaledRadius,
  computeCoverMorph,
  isRectVisibleWithin,
  toRectLike,
  shouldAnimateDetailMotion,
  type CoverSnapshot,
  type RectLike,
} from '../utils/coverMorph'

interface DetailMotionStageProps {
  /** 当前详情 key（如 `album:xxx` / `artist:xxx` / `playlist:xxx`）；null 表示显示列表网格 */
  detailKey: string | null
  grid: ReactNode
  detail: ReactNode
  className?: string
  /**
   * 详情内切换实体（左侧二级菜单 / 跨实体跳转）时，通知列表把隐藏网格定位到当前实体，
   * 保证退出详情时网格已停在最后查看的专辑/歌手/歌单位置，共享封面也能飞回真实可见的卡片。
   */
  onRevealDetailKey?: (detailKey: string) => void
}

interface MorphState {
  direction: 'enter' | 'leave'
  source: CoverSnapshot
  targetRect: RectLike
  targetBorderRadius: string
  key: string
}

const DETAIL_ENTER_MS = 300
const MORPH_ENTER_MS = 380
const MORPH_LEAVE_MS = 320
const MORPH_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

/**
 * 专辑 / 歌手 / 歌单：列表 ↔ 二级详情过渡容器。
 *
 * - 网格常驻 DOM，进入详情时通过 aria-hidden + inert + 淡出隐藏，返回时保留原来的滚动位置与虚拟列表；
 * - 点击卡片时在 capture 阶段抓取封面快照，详情挂载后把同一张封面用 FLIP overlay 从卡片位置
 *   平滑飞到详情封面位置；返回时反向飞回卡片；
 * - 面板内容做轻量方向性淡入/位移；减少动态效果、低性能模式或不支持 WAAPI 时自动跳过共享封面与动画。
 */
export default function DetailMotionStage({
  detailKey,
  grid,
  detail,
  className,
  onRevealDetailKey,
}: DetailMotionStageProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const gridStageRef = useRef<HTMLDivElement>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const pendingSourceRef = useRef<CoverSnapshot | null>(null)
  const lastDetailSnapshotRef = useRef<CoverSnapshot | null>(null)
  const hiddenCoverRef = useRef<Element | null>(null)
  const animRef = useRef<Animation | null>(null)
  const prevKeyRef = useRef<string | null>(detailKey)
  const [morph, setMorph] = useState<MorphState | null>(null)
  const [entering, setEntering] = useState(false)
  const [returning, setReturning] = useState(false)

  const releaseHiddenCover = useCallback(() => {
    hiddenCoverRef.current?.classList.remove('motion-cover-hidden')
    hiddenCoverRef.current = null
  }, [])

  const cancelMorphAnimation = useCallback(() => {
    if (animRef.current) {
      animRef.current.onfinish = null
      animRef.current.cancel()
      animRef.current = null
    }
    releaseHiddenCover()
  }, [releaseHiddenCover])

  // 卸载时清理正在进行的覆盖层与隐藏类，避免快速切页留下永久隐藏的封面
  useEffect(
    () => () => {
      cancelMorphAnimation()
    },
    [cancelMorphAnimation]
  )

  // 点击网格卡片时，在详情状态更新前抓取封面快照
  const handleClickCapture = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (detailKey || !gridStageRef.current) return
      const target = event.target as Element | null
      const card = target?.closest?.('[data-motion-card]')
      if (!card || !gridStageRef.current.contains(card)) return
      const visual = card.querySelector('[data-cover-visual]')
      if (!visual) return
      const snapshot = captureCoverSnapshot(visual)
      if (snapshot) pendingSourceRef.current = snapshot
    },
    [detailKey]
  )

  // 列表 ↔ 详情边界切换：抓目标封面、启动共享封面 FLIP 与面板入场
  useLayoutEffect(() => {
    const prevKey = prevKeyRef.current
    if (prevKey === detailKey) {
      // 初始即带详情（或 Activity 恢复）时补抓一次反向快照
      if (detailKey && !lastDetailSnapshotRef.current) {
        const cover =
          detailRef.current?.querySelector<HTMLElement>(
            '[data-detail-cover] [data-cover-visual]'
          ) ?? null
        lastDetailSnapshotRef.current = cover ? captureCoverSnapshot(cover) : null
      }
      return
    }
    prevKeyRef.current = detailKey

    cancelMorphAnimation()
    setMorph(null)

    if (detailKey && !prevKey) {
      setReturning(false)
      const detailCover =
        detailRef.current?.querySelector<HTMLElement>('[data-detail-cover] [data-cover-visual]') ??
        null
      const target = detailCover ? captureCoverSnapshot(detailCover) : null
      // 此刻 detail 容器尚未加上入场 transform，抓到的就是最终落位矩形，供返回时反向飞回
      lastDetailSnapshotRef.current = target

      const source = pendingSourceRef.current
      pendingSourceRef.current = null
      // 非卡片点击进入（搜索、歌曲列表跨视图跳转）时列表此前没定位到当前实体，先让隐藏网格落位
      if (!source) onRevealDetailKey?.(detailKey)
      if (!shouldAnimateDetailMotion()) return
      setEntering(true)
      if (canUseCoverMorph() && source && target && detailCover) {
        detailCover.classList.add('motion-cover-hidden')
        hiddenCoverRef.current = detailCover
        setMorph({
          direction: 'enter',
          source,
          targetRect: target.rect,
          targetBorderRadius: target.borderRadius,
          key: detailKey,
        })
      }
      return
    }

    if (!detailKey && prevKey) {
      pendingSourceRef.current = null
      setEntering(false)
      if (shouldAnimateDetailMotion()) setReturning(true)
      const source = lastDetailSnapshotRef.current
      lastDetailSnapshotRef.current = null
      const gridRoot = gridStageRef.current
      if (!canUseCoverMorph() || !source || !gridRoot) return

      const cards = Array.from(gridRoot.querySelectorAll<HTMLElement>('[data-motion-card]'))
      const card = cards.find((el) => el.getAttribute('data-motion-key') === prevKey)
      const targetCover = card?.querySelector<HTMLElement>('[data-cover-visual]') ?? null
      const target = targetCover ? captureCoverSnapshot(targetCover) : null
      if (!targetCover || !target) return

      // 虚拟列表 overscan 行可能位于视口外；此时不要飞向屏外坐标，直接保持网格淡入
      const scrollEl = gridRoot.querySelector<HTMLElement>('[data-virtual-cover-grid]')
      const viewportRect = scrollEl?.getBoundingClientRect()
      if (
        viewportRect &&
        viewportRect.width > 0 &&
        viewportRect.height > 0 &&
        !isRectVisibleWithin(target.rect, toRectLike(viewportRect))
      ) {
        return
      }

      targetCover.classList.add('motion-cover-hidden')
      hiddenCoverRef.current = targetCover
      setMorph({
        direction: 'leave',
        source,
        targetRect: target.rect,
        targetBorderRadius: target.borderRadius,
        key: prevKey,
      })
      return
    }

    // 详情内切换（二级菜单条目 / 专辑详情点歌手名）：不触发网格过渡，只刷新反向快照，
    // 并让隐藏网格提前滚到新实体，退出详情时看到的就是当前实体所在的卡片。
    if (detailKey && prevKey) {
      onRevealDetailKey?.(detailKey)
      const detailCover =
        detailRef.current?.querySelector<HTMLElement>('[data-detail-cover] [data-cover-visual]') ??
        null
      lastDetailSnapshotRef.current = detailCover ? captureCoverSnapshot(detailCover) : null
    }
  }, [detailKey, cancelMorphAnimation, onRevealDetailKey])

  // 面板入场动画结束（或测试环境没有 animationend 时的兜底）
  useLayoutEffect(() => {
    if (!entering) return
    const timer = window.setTimeout(() => setEntering(false), DETAIL_ENTER_MS + 80)
    return () => window.clearTimeout(timer)
  }, [entering])

  // 返回列表的淡入动画结束后移除标记，避免长期保留 transform animation 状态
  useLayoutEffect(() => {
    if (!returning) return
    const timer = window.setTimeout(() => setReturning(false), 280)
    return () => window.clearTimeout(timer)
  }, [returning])

  const handleDetailAnimationEnd = useCallback((event: ReactAnimationEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && event.animationName === 'detail-pane-in') {
      setEntering(false)
    }
  }, [])

  // 覆盖层渲染后执行 WAAPI FLIP 动画
  useLayoutEffect(() => {
    if (!morph) return
    const overlay = overlayRef.current
    if (!overlay || !canUseCoverMorph()) {
      releaseHiddenCover()
      setMorph(null)
      return
    }

    overlay.replaceChildren(morph.source.content.cloneNode(true))
    const metrics = computeCoverMorph(morph.source.rect, morph.targetRect)
    const duration = morph.direction === 'enter' ? MORPH_ENTER_MS : MORPH_LEAVE_MS
    let finished = false
    let fallbackTimer = 0
    let anim: Animation | null = null

    const finish = () => {
      if (finished) return
      finished = true
      window.clearTimeout(fallbackTimer)
      if (animRef.current === anim) animRef.current = null
      overlay.replaceChildren()
      releaseHiddenCover()
      setMorph((current) => (current === morph ? null : current))
    }

    anim = overlay.animate(
      [
        {
          transform: 'translate3d(0px, 0px, 0) scale(1, 1)',
          borderRadius: morph.source.borderRadius,
        },
        {
          transform: `translate3d(${metrics.dx}px, ${metrics.dy}px, 0) scale(${metrics.scaleX}, ${metrics.scaleY})`,
          borderRadius: compensateScaledRadius(morph.targetBorderRadius, metrics.scaleX),
        },
      ],
      { duration, easing: MORPH_EASE, fill: 'both' }
    )
    animRef.current = anim
    anim.onfinish = finish
    fallbackTimer = window.setTimeout(finish, duration + 140)

    return () => {
      window.clearTimeout(fallbackTimer)
      if (animRef.current === anim) {
        anim.onfinish = null
        anim.cancel()
        animRef.current = null
      }
    }
  }, [morph, releaseHiddenCover])

  const gridHidden = detailKey !== null
  // 二级详情统一向右轻推（从左侧进入），与横向一级视图的向左推共用横向切页参数
  const detailEnterStyle = entering
    ? ({
        '--detail-enter-from-x': `-${HORIZONTAL_VIEW_ENTER_MOTION.distanceX}px`,
        '--detail-enter-scale': String(HORIZONTAL_VIEW_ENTER_MOTION.scaleFrom),
        '--detail-enter-duration': `${HORIZONTAL_VIEW_ENTER_MOTION.durationMs}ms`,
        '--detail-enter-easing': HORIZONTAL_VIEW_ENTER_MOTION.easing,
      } as CSSProperties)
    : undefined

  return (
    <div
      ref={rootRef}
      className={cn('detail-motion-stage', className)}
      onClickCapture={handleClickCapture}
    >
      <div
        ref={gridStageRef}
        className={cn(
          'detail-grid-stage',
          gridHidden && 'detail-grid-covered',
          !gridHidden && returning && 'detail-grid-returning'
        )}
        aria-hidden={gridHidden || undefined}
        inert={gridHidden || undefined}
      >
        {grid}
      </div>

      {detailKey !== null && detail && (
        <div
          ref={detailRef}
          className={cn('detail-pane-stage', entering && 'detail-pane-enter')}
          style={detailEnterStyle}
          data-detail-motion-stage
          onAnimationEnd={handleDetailAnimationEnd}
        >
          {detail}
        </div>
      )}

      {morph &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={overlayRef}
            aria-hidden="true"
            data-cover-morph={morph.direction}
            className="detail-cover-morph"
            style={{
              left: morph.source.rect.left,
              top: morph.source.rect.top,
              width: morph.source.rect.width,
              height: morph.source.rect.height,
              backgroundColor: morph.source.backgroundColor,
              backgroundImage: morph.source.backgroundImage || undefined,
              borderRadius: morph.source.borderRadius,
            }}
          />,
          document.body
        )}
    </div>
  )
}
