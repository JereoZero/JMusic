import { Activity, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import ErrorBoundary from '../components/ErrorBoundary'
import { ViewActiveContext } from './viewActivity'
import { VIEW_ENTER_ORDER } from './viewLoaders'
import type { ViewType } from '../types'

interface PersistentViewStackProps {
  currentView: ViewType
  showLyrics: boolean
  viewEnterDir: 'left' | 'right'
  renderView: (view: ViewType) => ReactNode
  renderLyrics: () => ReactNode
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

  useEffect(() => {
    setVisitedViews((prev) => (prev.includes(currentView) ? prev : [...prev, currentView]))
  }, [currentView])

  // 已经切到新视图但 effect 尚未记录时，也在本次渲染立即挂载，避免出现空白帧。
  const orderedViews = useMemo(() => {
    const visited = new Set(visitedViews)
    visited.add(currentView)
    return VIEW_ENTER_ORDER.filter((view) => visited.has(view))
  }, [visitedViews, currentView])

  const enterClass = viewEnterDir === 'left' ? 'view-enter-left' : 'view-enter-right'

  return (
    <>
      {orderedViews.map((view) => {
        const active = !showLyrics && view === currentView
        return (
          <ViewActiveContext.Provider key={view} value={active}>
            <Activity mode={active ? 'visible' : 'hidden'}>
              <ErrorBoundary fullScreen={false} title="页面加载出错">
                <div className={`view-enter h-full ${enterClass}`}>
                  <Suspense fallback={null}>{renderView(view)}</Suspense>
                </div>
              </ErrorBoundary>
            </Activity>
          </ViewActiveContext.Provider>
        )
      })}
      {showLyrics && (
        <ErrorBoundary key="lyrics" fullScreen={false} title="页面加载出错">
          <div className={`view-enter h-full ${enterClass}`}>
            <Suspense fallback={null}>{renderLyrics()}</Suspense>
          </div>
        </ErrorBoundary>
      )}
    </>
  )
}
