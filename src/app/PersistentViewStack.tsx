import {
  Activity,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import ErrorBoundary from '../components/ErrorBoundary'
import { ViewActiveContext } from './viewActivity'
import { VIEW_ENTER_ORDER } from './viewLoaders'
import { playViewEnterMotion, type ViewEnterDirection } from '../utils/viewEnterMotion'
import type { ViewType } from '../types'

interface PersistentViewStackProps {
  currentView: ViewType
  showLyrics: boolean
  viewEnterDir: ViewEnterDirection
  renderView: (view: ViewType) => ReactNode
  renderLyrics: () => ReactNode
}

interface PersistentViewProps {
  view: ViewType
  active: boolean
  enterDirection: ViewEnterDirection
  animateOnMount: boolean
  renderView: (view: ViewType) => ReactNode
}

/**
 * 单个常驻视图：只在首次访问或 `renderView` 变化时创建一次元素。
 * 顶层切换只更新 Activity / Context 状态，不再给所有已访问视图生成新元素，
 * 从而避免隐藏视图和未变化视图跟着当前页切换一起重渲染。
 */
function PersistentView({
  view,
  active,
  enterDirection,
  animateOnMount,
  renderView,
}: PersistentViewProps) {
  const content = useMemo(() => renderView(view), [renderView, view])
  const stageRef = useRef<HTMLDivElement>(null)
  const wasActiveRef = useRef(active)
  const hasAnimatedRef = useRef(false)
  const animationRef = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    const wasActive = wasActiveRef.current
    wasActiveRef.current = active

    if (!active) {
      animationRef.current?.cancel()
      animationRef.current = null
      return
    }

    const shouldAnimate = !wasActive || (animateOnMount && !hasAnimatedRef.current)
    if (!shouldAnimate) return

    const stage = stageRef.current
    if (!stage) return
    hasAnimatedRef.current = true
    animationRef.current?.cancel()
    animationRef.current = playViewEnterMotion(stage, enterDirection)
  }, [active, enterDirection, animateOnMount])

  return (
    <ViewActiveContext.Provider value={active}>
      <Activity mode={active ? 'visible' : 'hidden'}>
        <ErrorBoundary fullScreen={false} title="页面加载出错">
          <div ref={stageRef} className="view-enter h-full">
            <Suspense fallback={null}>{content}</Suspense>
          </div>
        </ErrorBoundary>
      </Activity>
    </ViewActiveContext.Provider>
  )
}

/** 歌词层同理：覆盖期间父组件重渲染时复用同一个歌词元素，不重复挂载内容树。 */
function PersistentLyrics({ renderLyrics }: { renderLyrics: () => ReactNode }) {
  const content = useMemo(() => renderLyrics(), [renderLyrics])
  return (
    <ErrorBoundary fullScreen={false} title="页面加载出错">
      <div className="view-enter h-full">
        <Suspense fallback={null}>{content}</Suspense>
      </div>
    </ErrorBoundary>
  )
}

/**
 * 顶层视图常驻容器：已访问过的视图保留在 DOM 中，通过 React Activity 隐藏而非卸载，
 * 切回时保留滚动位置、搜索/排序与详情状态，并跳过 chunk 加载与首次渲染等待。
 *
 * - 懒加载视图首次访问才挂载；未访问过的视图不会提前进入 DOM。
 * - 每个视图拥有独立 ErrorBoundary，单个视图崩溃不影响其他视图；重试按钮留在原视图内。
 * - 歌词页覆盖时所有视图进入隐藏态，关闭歌词后恢复原视图，状态不丢失。
 * - ViewActiveContext 与外层 Activity 在同一次更新中切换，供虚拟列表暂停隐藏态测量。
 */
export default function PersistentViewStack({
  currentView,
  showLyrics,
  viewEnterDir,
  renderView,
  renderLyrics,
}: PersistentViewStackProps) {
  const [visitedViews, setVisitedViews] = useState<ViewType[]>(() => [currentView])
  const isInitialRenderRef = useRef(true)

  useEffect(() => {
    setVisitedViews((prev) => (prev.includes(currentView) ? prev : [...prev, currentView]))
  }, [currentView])

  useLayoutEffect(() => {
    isInitialRenderRef.current = false
  }, [])

  // 已经切到新视图但 effect 尚未记录时，也在本次渲染立即挂载，避免出现空白帧。
  const orderedViews = useMemo(() => {
    const visited = new Set(visitedViews)
    visited.add(currentView)
    return VIEW_ENTER_ORDER.filter((view) => visited.has(view))
  }, [visitedViews, currentView])

  const animateNewViewOnMount = !isInitialRenderRef.current

  return (
    <>
      {orderedViews.map((view) => (
        <PersistentView
          key={view}
          view={view}
          active={!showLyrics && view === currentView}
          enterDirection={viewEnterDir}
          animateOnMount={animateNewViewOnMount}
          renderView={renderView}
        />
      ))}
      {showLyrics && <PersistentLyrics renderLyrics={renderLyrics} />}
    </>
  )
}
