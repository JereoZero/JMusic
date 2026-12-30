import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { useEntityNavStore } from '../stores/entityNavStore'
import {
  resolveExitEnterDirection,
  resolveReturnViewEnterDirection,
  resolveViewEnterDirection,
} from '../app/viewLoaders'
import type { ViewEnterDirection } from '../utils/viewEnterMotion'
import { CLOSE_LYRICS_EVENT, LOCATE_CURRENT_EVENT, RESET_SONG_LIST_SCROLL_EVENT } from './index'
import { captureLyricsEntryOrigin } from '../utils/lyricsEntryMotion'
import {
  requestBrowseResetRoot,
  requestNavigateBack,
  requestNavigateForward,
  VIEW_HISTORY_BACK_EVENT,
} from '../utils/navigationEvents'
import type { ViewType } from '../types'

interface ViewNavigationProps {
  /** 切换视图 / 打开设置前退出 mini（mini 状态机由 useMiniShell 持有） */
  cancelToNormal: () => void
}

/**
 * 顶层视图与歌词页的导航状态：当前视图、历史栈、切页方向与 transition、
 * 歌词页开合、实体导航（行内专辑 / 歌手 / 歌单跳转）与定位事件。
 *
 * 行为与原 App.tsx 保持一致：历史栈深度 60、重复点击本地 / 我喜欢回顶、
 * 详情页优先消费返回 / 前进、设置页返回上一视图。
 */
export function useViewNavigation({ cancelToNormal }: ViewNavigationProps) {
  const [currentView, setCurrentView] = useState<ViewType>('liked')
  // 侧栏高亮是点击反馈，走 urgent 更新；真正的内容切换留在 transition 里，
  // 避免预加载视图同步挂载时把侧栏选中态一起拖到长 render 之后才提交。
  const [activeView, setActiveView] = useState<ViewType>('liked')
  const currentViewRef = useRef<ViewType>('liked')
  const previousViewRef = useRef<ViewType>('liked')
  const [showLyrics, setShowLyricsState] = useState(false)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showCommandPalette, setShowCommandPalette] = useState(false)
  const viewHistoryRef = useRef<{ entries: ViewType[]; index: number }>({
    entries: ['liked'],
    index: 0,
  })
  // 视图切换用 transition：新 view chunk 还在加载时保留旧界面并轻微压暗，加载完再丝滑切入
  const [isViewPending, startViewTransition] = useTransition()
  // 顶层视图入场方向（初始 likes 不走动画，默认 left 即可）
  const [viewEnterDir, setViewEnterDir] = useState<ViewEnterDirection>('left')

  // 热键 / 事件回调里需要读最新的 showLyrics，但不希望它进依赖数组
  // （那样每次开关都会重建回调、破坏 Sidebar 的 memo）。
  // #258 遗留：transition pending 期间 showLyrics 状态可能还没提交；ref 必须由 setter 同步维护，
  // 不能在 render 顶层用已提交的 state 覆盖，否则连续快速切换歌词会读到旧值。
  const showLyricsRef = useRef(false)
  const setShowLyrics = useCallback((value: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof value === 'function' ? value(showLyricsRef.current) : value
    const wasOpen = showLyricsRef.current
    if (!wasOpen && next) captureLyricsEntryOrigin()
    showLyricsRef.current = next
    // 从歌词页退回主界面固定：歌单 / 专辑向左推（不论一级二级），上下方向视图从下到上
    if (wasOpen && !next) {
      setViewEnterDir(resolveExitEnterDirection(currentViewRef.current))
    }
    setShowLyricsState(next)
  }, [])

  useEffect(() => {
    currentViewRef.current = currentView
  }, [currentView])

  const pushViewHistory = useCallback((view: ViewType) => {
    const history = viewHistoryRef.current
    if (history.entries[history.index] === view) return
    const entries = history.entries.slice(0, history.index + 1)
    entries.push(view)
    if (entries.length > 60) entries.shift()
    viewHistoryRef.current = { entries, index: entries.length - 1 }
  }, [])

  const scheduleViewSwitch = useCallback(
    (view: ViewType) => {
      setActiveView(view)
      startViewTransition(() => {
        // 视图切换直接收起歌词，不走公开 setShowLyrics 的「退出歌词回原视图」方向覆盖，
        // 否则会覆盖刚按目标视图算好的切页方向
        showLyricsRef.current = false
        setShowLyricsState(false)
        setCurrentView(view)
      })
    },
    [startViewTransition]
  )

  const handleViewChange = useCallback(
    (view: ViewType, options?: { detailExpected?: boolean; fromEntityNav?: boolean }) => {
      // 明确点了某个导航项就是想看那个视图，mini 卡片不该继续占着主内容区
      cancelToNormal()
      pushViewHistory(view)
      const from = currentViewRef.current
      // 主动左键点侧栏进入专辑 / 歌手：清除跨详情返回标记，按视图记忆恢复或打开
      if (!options?.fromEntityNav && (view === 'albums' || view === 'artists')) {
        useEntityNavStore.getState().setBrowseDetailOrigin(view, null)
      }
      if (view !== 'settings') {
        previousViewRef.current = view
      }
      currentViewRef.current = view
      setViewEnterDir(resolveViewEnterDirection(view, options))
      // 重新点击已激活的「本地 / 我喜欢」：回到列表顶部，不触发「正在播放」的定位锁定
      if (from === view && (view === 'local' || view === 'liked')) {
        window.dispatchEvent(new Event(RESET_SONG_LIST_SCROLL_EVENT))
      }
      // 重新点击已激活的「专辑 / 歌手」：回到本视图根列表并滚动到顶部
      if (from === view && (view === 'albums' || view === 'artists')) {
        useEntityNavStore.getState().setBrowseDetailOrigin(view, null)
        requestBrowseResetRoot(view)
      }
      scheduleViewSwitch(view)
    },
    [cancelToNormal, pushViewHistory, scheduleViewSwitch]
  )

  const stepViewHistory = useCallback(
    (delta: -1 | 1) => {
      const history = viewHistoryRef.current
      const nextIndex = history.index + delta
      if (nextIndex < 0 || nextIndex >= history.entries.length) return
      const target = history.entries[nextIndex]
      const from = currentViewRef.current
      history.index = nextIndex
      if (target === from) return
      cancelToNormal()
      if (target !== 'settings') {
        previousViewRef.current = target
      }
      currentViewRef.current = target
      // 历史返回走返回方向；前进视为进入目标视图，走主动点击方向
      setViewEnterDir(
        delta < 0 ? resolveReturnViewEnterDirection(target) : resolveViewEnterDirection(target)
      )
      scheduleViewSwitch(target)
    },
    [cancelToNormal, scheduleViewSwitch]
  )

  // 视图返回 / 前进：先让当前视图的详情页消费，否则按视图历史切换
  const navigateViewHistory = useCallback(
    (delta: -1 | 1) => {
      if (delta < 0) {
        if (requestNavigateBack()) return
        if (showLyricsRef.current) {
          window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
          return
        }
      } else if (requestNavigateForward()) {
        return
      }
      stepViewHistory(delta)
    },
    [stepViewHistory]
  )

  // 详情页跨实体关联打开后的「返回来源详情」：直接走视图历史后退，不再触发详情页消费
  useEffect(() => {
    const onViewHistoryBack = (e: Event) => {
      e.preventDefault()
      stepViewHistory(-1)
    }
    window.addEventListener(VIEW_HISTORY_BACK_EVENT, onViewHistoryBack)
    return () => window.removeEventListener(VIEW_HISTORY_BACK_EVENT, onViewHistoryBack)
  }, [stepViewHistory])

  // 点击侧栏空白处：歌词模式下退出歌词页。
  // 走事件而不是直接 setShowLyrics(false)，让 LyricsView 自己播完 200ms 退场动画。
  // 非歌词模式下什么都不做（空白处点击不该有副作用）。
  const handleSidebarBlankClick = useCallback(() => {
    if (!showLyricsRef.current) return
    window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
  }, [])

  // 列表行内点击「专辑名 / 歌手名」或全局搜索选择歌单：切到对应视图，详情由视图消费请求后打开
  const entityNavRequest = useEntityNavStore((s) => s.request)
  const consumeEntityNav = useEntityNavStore((s) => s.consume)
  const [pendingLocateView, setPendingLocateView] = useState<ViewType | null>(null)
  useEffect(() => {
    if (!entityNavRequest) return
    if (entityNavRequest.type === 'view') {
      handleViewChange(entityNavRequest.view)
      if (entityNavRequest.locateCurrent) setPendingLocateView(entityNavRequest.view)
      consumeEntityNav()
      return
    }
    if (entityNavRequest.type === 'album') {
      // 从歌手视图点专辑关联时记录来源，目标专辑详情返回时可退回来源歌手详情
      useEntityNavStore
        .getState()
        .setBrowseDetailOrigin('albums', currentViewRef.current === 'artists' ? 'artists' : null)
      handleViewChange('albums', { detailExpected: true, fromEntityNav: true })
      return
    }
    if (entityNavRequest.type === 'artist') {
      useEntityNavStore
        .getState()
        .setBrowseDetailOrigin('artists', currentViewRef.current === 'albums' ? 'albums' : null)
      handleViewChange('artists', { detailExpected: true, fromEntityNav: true })
      return
    }
    if (entityNavRequest.type === 'browse') {
      const target = entityNavRequest.mode
      useEntityNavStore.getState().setBrowseDetailOrigin(target, null)
      handleViewChange(target, { detailExpected: false, fromEntityNav: true })
      return
    }
    if (entityNavRequest.type === 'playlist') {
      handleViewChange('playlists', { detailExpected: true })
    }
  }, [entityNavRequest, handleViewChange, consumeEntityNav])

  // 顶层视图切换完成、列表组件挂载后再触发一次定位（子组件 effect 先于父组件 effect 注册监听）
  useEffect(() => {
    if (!pendingLocateView || currentView !== pendingLocateView) return
    setPendingLocateView(null)
    window.dispatchEvent(new Event(LOCATE_CURRENT_EVENT))
  }, [pendingLocateView, currentView])

  const handleToggleSettings = useCallback(() => {
    cancelToNormal()
    const from = currentViewRef.current
    let target: ViewType
    if (from === 'settings') {
      target = previousViewRef.current
      const history = viewHistoryRef.current
      if (history.index > 0 && history.entries[history.index - 1] === target) {
        history.index -= 1
      } else {
        pushViewHistory(target)
      }
    } else {
      previousViewRef.current = from
      target = 'settings'
      pushViewHistory(target)
    }
    currentViewRef.current = target
    // 点击进入设置走主动方向（从上到下）；再次点击设置退出，与退出歌词回各界面逻辑一致
    setViewEnterDir(
      from === 'settings' ? resolveExitEnterDirection(target) : resolveViewEnterDirection(target)
    )
    scheduleViewSwitch(target)
  }, [cancelToNormal, pushViewHistory, scheduleViewSwitch])

  const handleToggleLyrics = useCallback(() => {
    // 先同步更新 ref 再排 transition：pending 期间连续点击也能按最新意图切换
    const next = !showLyricsRef.current
    showLyricsRef.current = next
    if (!next) {
      setViewEnterDir(resolveExitEnterDirection(currentViewRef.current))
      // 关闭交给 LyricsView 播完退场（普通页含封面反向飞回底栏），不直接卸载丢动画
      window.dispatchEvent(new Event(CLOSE_LYRICS_EVENT))
      return
    }
    // 打开前抓取底栏封面矩形，供普通歌词页挂载后做共享封面入场
    captureLyricsEntryOrigin()
    // #258：歌词页同样是懒加载视图，走 transition 保留旧画面直到 chunk/内容就绪，
    // 不再直接切出空白或 spinner；预热已在首屏后提前加载歌词 chunk。
    startViewTransition(() => setShowLyricsState(true))
  }, [startViewTransition])

  const handleLyricsClosed = useCallback(() => {
    setShowLyrics(false)
  }, [setShowLyrics])

  // #8 修复：useCallback 稳定引用，避免破坏 Sidebar memo
  const handleShowShortcuts = useCallback(() => {
    setShowShortcuts(true)
  }, [])
  const handleCloseCommandPalette = useCallback(() => {
    setShowCommandPalette(false)
  }, [])

  return {
    currentView,
    activeView,
    showLyrics,
    isViewPending,
    viewEnterDir,
    showShortcuts,
    showCommandPalette,
    handleViewChange,
    navigateViewHistory,
    handleToggleSettings,
    handleToggleLyrics,
    handleLyricsClosed,
    handleSidebarBlankClick,
    handleShowShortcuts,
    handleCloseCommandPalette,
    setShowLyrics,
    setShowShortcuts,
    setShowCommandPalette,
    // 供全局热键 / mini shell 读取最新值
    showLyricsRef,
    currentViewRef,
    previousViewRef,
  }
}

export type ViewNavigation = ReturnType<typeof useViewNavigation>
