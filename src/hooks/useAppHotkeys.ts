import { useEffect, useRef } from 'react'
import { useHotkeys } from 'react-hotkeys-hook'
import { toast } from 'sonner'
import { usePlayerStore } from '../stores/playerStore'
import { useDialogStore } from '../stores/dialogStore'
import { hasBlockingOverlay, useHasBlockingOverlay } from '../stores/overlayStore'
import { isImeComposing } from '../utils/keyboard'
import { HOTKEYS } from '../config/hotkeys'
import { APP_CONFIG } from '../config'
import {
  isEditableElement,
  isInteractiveHotkeyTarget,
  isSongListKeyboardTarget,
} from '../utils/keyboard'
import { CLEAR_SEARCH_EVENT } from './index'
import type { RefObject } from 'react'
import type { ViewType } from '../types'

interface AppHotkeysProps {
  // 导航 / mini 动作（来自 useViewNavigation / useMiniShell）
  handleViewChange: (view: ViewType) => void
  navigateViewHistory: (delta: -1 | 1) => void
  handleToggleSettings: () => void
  handleToggleLyrics: () => void
  handleToggleMini: () => void
  exitMini: () => void
  showLyrics: boolean
  miniPhase: string
  currentView: ViewType
  miniModeRef: RefObject<boolean>
  previousViewRef: RefObject<ViewType>
  setShowLyrics: (open: boolean | ((v: boolean) => boolean)) => void
  setShowShortcuts: (open: boolean | ((v: boolean) => boolean)) => void
  setShowCommandPalette: (open: boolean | ((v: boolean) => boolean)) => void
}

/**
 * 全局热键绑定：播放控制 / seek / 音量 / 搜索聚焦 / 命令面板 / 设置 / 歌词 / mini /
 * 数字键直跳视图 / ESC 分层兜底 / Alt+←→ 与鼠标侧键历史导航。
 *
 * 键位、enableOnFormTags 策略、回调内的目标元素判断与原 App.tsx 保持一致。
 */
export function useAppHotkeys({
  handleViewChange,
  navigateViewHistory,
  handleToggleSettings,
  handleToggleLyrics,
  handleToggleMini,
  exitMini,
  showLyrics,
  miniPhase,
  currentView,
  miniModeRef,
  previousViewRef,
  setShowLyrics,
  setShowShortcuts,
  setShowCommandPalette,
}: AppHotkeysProps) {
  const togglePlay = usePlayerStore((s) => s.togglePlay)
  const playNext = usePlayerStore((s) => s.playNext)
  const playPrev = usePlayerStore((s) => s.playPrev)
  const setVolume = usePlayerStore((s) => s.setVolume)
  const seek = usePlayerStore((s) => s.seek)
  // 模态层打开期间停用全局热键，避免 Cmd+K/设置/播放控制/切页穿透到下层：
  // 确认框（dialogStore）、命令面板/快捷键帮助/取色浮层/其他模态弹窗（overlayStore）、设置整页（currentView）
  const dialogOpen = useDialogStore((s) => s.open)
  const overlayBlocked = useHasBlockingOverlay()
  const settingsOpen = currentView === 'settings'
  const hotkeysBlocked = dialogOpen || overlayBlocked || settingsOpen
  // Esc 保持可用：设置整页没有 useEscapeLayer，需要全局 Esc 兜底退出；
  // 其余浮层自身会在 escape 栈顶层 stopImmediatePropagation，轮不到全局热键
  const escapeHotkeyEnabled = !dialogOpen && !overlayBlocked
  const currentViewRef = useRef(currentView)
  currentViewRef.current = currentView

  useHotkeys(
    HOTKEYS.playPause,
    (e) => {
      // 焦点在按钮 / 链接 / 菜单项上时让原生 Space 激活控件，避免与全局播放暂停叠加。
      // 注意不能给 useHotkeys 传 preventDefault: true：它会在回调前就 preventDefault，
      // 即使这里 return 也会阻止按钮的原生 Space 激活；改为只在自己处理时阻止滚动。
      if (isInteractiveHotkeyTarget(e.target)) return
      e.preventDefault()
      togglePlay()
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [togglePlay]
  )

  useHotkeys(
    HOTKEYS.prev,
    () => playPrev(),
    {
      preventDefault: true,
      enableOnFormTags: false,
      enabled: !hotkeysBlocked,
      ignoreEventWhen: isImeComposing,
    },
    [playPrev]
  )
  useHotkeys(
    HOTKEYS.next,
    () => playNext(),
    {
      preventDefault: true,
      enableOnFormTags: false,
      enabled: !hotkeysBlocked,
      ignoreEventWhen: isImeComposing,
    },
    [playNext]
  )

  // Cmd+F 聚焦当前视图的搜索框
  useHotkeys(
    HOTKEYS.focusSearch,
    (e) => {
      e.preventDefault()
      const searchInput = document.getElementById('search-input') as HTMLInputElement | null
      if (!searchInput) {
        toast('当前页面没有可搜索的列表', { duration: 1500 })
        return
      }
      searchInput.focus()
      searchInput.select()
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing }
  )

  // Cmd+? 或 Cmd+/ 打开快捷键帮助（表单中也应可用，macOS 系统约定）
  useHotkeys(
    HOTKEYS.shortcutsHelp,
    (e) => {
      e.preventDefault()
      setShowShortcuts((v) => !v)
    },
    { enableOnFormTags: true, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing }
  )

  // C24 修复：热键回调内读 store，依赖数组只保留 setter，避免切歌/调音量重绑监听
  useHotkeys(
    HOTKEYS.seekBack,
    () => {
      const { currentTime, currentSong } = usePlayerStore.getState()
      if (currentSong) seek(Math.max(0, currentTime - APP_CONFIG.player.seekStepSecs))
    },
    {
      preventDefault: true,
      enableOnFormTags: false,
      enabled: !hotkeysBlocked,
      ignoreEventWhen: isImeComposing,
    },
    [seek]
  )

  useHotkeys(
    HOTKEYS.seekForward,
    () => {
      const { currentTime, duration, currentSong } = usePlayerStore.getState()
      if (!currentSong) return
      // 时长未知（duration=0）时不能 min(0, ...) 把进度重置回 0：按步进前进，
      // 后端会按实际可 seek 范围处理
      const target =
        duration > 0
          ? Math.min(duration, currentTime + APP_CONFIG.player.seekStepSecs)
          : currentTime + APP_CONFIG.player.seekStepSecs
      seek(target)
    },
    {
      preventDefault: true,
      enableOnFormTags: false,
      enabled: !hotkeysBlocked,
      ignoreEventWhen: isImeComposing,
    },
    [seek]
  )

  useHotkeys(
    HOTKEYS.volumeUp,
    (e) => {
      if (isSongListKeyboardTarget(e.target)) return
      e.preventDefault()
      const v = usePlayerStore.getState().volume
      setVolume(Math.min(1, v + APP_CONFIG.player.volumeStep))
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [setVolume]
  )
  useHotkeys(
    HOTKEYS.volumeDown,
    (e) => {
      if (isSongListKeyboardTarget(e.target)) return
      e.preventDefault()
      const v = usePlayerStore.getState().volume
      setVolume(Math.max(0, v - APP_CONFIG.player.volumeStep))
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [setVolume]
  )

  // 扩展热键：Cmd/Ctrl+K 全局搜索、Cmd+, 设置、Cmd+L 歌词、Cmd+Shift+M mini
  useHotkeys(
    HOTKEYS.commandPalette,
    (e) => {
      e.preventDefault()
      setShowCommandPalette((v) => !v)
    },
    { enableOnFormTags: true, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    []
  )
  useHotkeys(
    HOTKEYS.settings,
    (e) => {
      e.preventDefault()
      handleToggleSettings()
    },
    { enableOnFormTags: true, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [handleToggleSettings]
  )
  useHotkeys(
    HOTKEYS.lyrics,
    (e) => {
      e.preventDefault()
      if (miniModeRef.current) exitMini()
      handleToggleLyrics()
    },
    { enableOnFormTags: true, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [exitMini, handleToggleLyrics]
  )
  useHotkeys(
    HOTKEYS.mini,
    (e) => {
      e.preventDefault()
      handleToggleMini()
    },
    { enableOnFormTags: true, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [handleToggleMini]
  )

  // Ctrl+1..6 直接切换前 6 个视图
  useHotkeys(
    'ctrl+1',
    (e) => {
      e.preventDefault()
      handleViewChange('liked')
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [handleViewChange]
  )
  useHotkeys(
    'ctrl+2',
    (e) => {
      e.preventDefault()
      handleViewChange('history')
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [handleViewChange]
  )
  useHotkeys(
    'ctrl+3',
    (e) => {
      e.preventDefault()
      handleViewChange('local')
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [handleViewChange]
  )
  useHotkeys(
    'ctrl+4',
    (e) => {
      e.preventDefault()
      handleViewChange('albums')
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [handleViewChange]
  )
  useHotkeys(
    'ctrl+5',
    (e) => {
      e.preventDefault()
      handleViewChange('playlists')
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [handleViewChange]
  )
  useHotkeys(
    'ctrl+6',
    (e) => {
      e.preventDefault()
      handleViewChange('hidden')
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [handleViewChange]
  )

  // ESC 兜底（浮层 / 多选 / 详情 / 歌词通过 useEscapeLayer 分层栈优先消费）：
  // 退出 mini → 设置输入框失焦 / 退出设置 → 清空搜索
  useHotkeys(
    HOTKEYS.escape,
    () => {
      if (showLyrics) {
        setShowLyrics(false)
        return
      }
      if (miniPhase !== 'normal') {
        exitMini()
        return
      }
      if (currentView === 'settings') {
        const active = document.activeElement
        if (isEditableElement(active)) {
          ;(active as HTMLElement).blur()
          return
        }
        handleViewChange(previousViewRef.current)
        return
      }
      // 清空搜索：必须走 React 状态（自定义事件），不能直接改 input.value ——
      // React 19 的 value tracker 会认为值未变化，受控组件收不到 onChange。
      const searchInput = document.getElementById('search-input') as HTMLInputElement | null
      if (searchInput) {
        window.dispatchEvent(new Event(CLEAR_SEARCH_EVENT))
        searchInput.blur()
      }
    },
    { enableOnFormTags: true, enabled: escapeHotkeyEnabled, ignoreEventWhen: isImeComposing },
    [showLyrics, miniPhase, exitMini, currentView, handleViewChange]
  )

  // Alt+← / Alt+→ 与鼠标侧键：详情返回 / 视图历史前进后退
  useHotkeys(
    'alt+left',
    (e) => {
      e.preventDefault()
      navigateViewHistory(-1)
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [navigateViewHistory]
  )
  useHotkeys(
    'alt+right',
    (e) => {
      e.preventDefault()
      navigateViewHistory(1)
    },
    { enableOnFormTags: false, enabled: !hotkeysBlocked, ignoreEventWhen: isImeComposing },
    [navigateViewHistory]
  )

  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      if (
        useDialogStore.getState().open ||
        hasBlockingOverlay() ||
        currentViewRef.current === 'settings'
      ) {
        return
      }
      if (e.button === 3) {
        e.preventDefault()
        navigateViewHistory(-1)
      } else if (e.button === 4) {
        e.preventDefault()
        navigateViewHistory(1)
      }
    }
    const onAuxClick = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) e.preventDefault()
    }
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('auxclick', onAuxClick)
    return () => {
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('auxclick', onAuxClick)
    }
  }, [navigateViewHistory])
}
