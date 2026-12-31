import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { toast } from 'sonner'
import { EDITION_PROFILE } from '@edition-profile'
import MiniPlayerView, { type MiniEmptyAction } from '../views/MiniPlayerView'
import LyricsView from '../views/LyricsView'
import AuraSongContextMenu from './mini/AuraSongContextMenu'
import WindowControls from '../components/WindowControls'
import PlaylistPickerPopover from '../components/PlaylistPickerPopover'
import AuraToaster from './AuraToaster'
import ThemeShellSync from '../components/ThemeShellSync'
import AlbumSurfaceThemeSync from '../components/AlbumSurfaceThemeSync'
import ErrorBoundary from '../components/ErrorBoundary'
import { useTheme } from '../hooks/useTheme'
import { useDragRegion } from '../hooks/useDragRegion'
import { useMiniWindow } from '../hooks/useMiniWindow'
import { useAppLifecycle } from '../hooks/useAppLifecycle'
import { useRetainedSongCover } from '../hooks/useSongCover'
import { resolveSongAlbumCoverPath } from '../utils/albumCoverCache'
import { coverDataUrl } from '../utils/coverImage'
import { shouldAnimateDetailMotion } from '../utils/coverMorph'
import { cn } from '../utils/cn'
import {
  AURA_ENTER_REVEAL_MS,
  AURA_ENTER_TRAVEL_MS,
  AURA_EXIT_REVEAL_MS,
  AURA_EXIT_VEIL_MS,
  AURA_MINI_PRELUDE_MS,
  AURA_MOTION_FALLBACK_MS,
  isAuraStagePhase,
  type AuraTransitionPhase,
} from '../utils/auraTransitionMotion'
import type { MiniExitMotion } from '../utils/miniTransitionMotion'
import AuraTransitionStage from './AuraTransitionStage'
import { isInteractiveHotkeyTarget } from '../utils/keyboard'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { ensurePlayQueueHydrated } from '../stores/playQueueStore'
import { invokeRaw } from '../api/core'
import { selectMiniMusicFolder, switchMiniPlaylist } from './mini/actions'
import { resolveAuraMiniEmptyActionKind } from './mini/emptyAction'

/**
 * Aura (Beta) 极简听歌端根组件。
 *
 * 打开即进入 Mini；在 Mini 双击专辑封面（或右上角展开键）进入全屏沉浸歌词，
 * 歌词界面复用标准版布局与全部可用样式；歌词界面退出按钮 / Esc / 右键「返回主界面」都直接回 Mini。
 * 主界面 UI 永不渲染，但 useAppLifecycle 等核心能力
 * 仍然挂载（曲库、播放器、主题、封面、右键菜单、歌单浮层与操作提示），与标准版/Pro 共用曲库与数据库。
 *
 * 窗口形态复用 useMiniWindow：
 * - 启动阶段 initialMini=true：隐藏窗口按 mini 尺寸/位置落位后再 show；
 * - 首次进入歌词后 initialMini 永久置 false：歌词 ↔ Mini 通过 restoreRef 互相恢复窗口尺寸与位置。
 */
type AuraView = 'mini' | 'lyrics'

const AURA_CURTAIN_BG = '#09090b'

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

export default function AuraRoot() {
  useTheme()
  useDragRegion(true)
  useAppLifecycle()

  const [view, setView] = useState<AuraView>('mini')
  const viewRef = useRef<AuraView>('mini')
  viewRef.current = view
  // 仅启动首帧为 true；第一次进入歌词后永久关闭，后续歌词 → Mini 走正常 restoreRef 流程
  const initialMiniRef = useRef(true)

  const [phase, setPhase] = useState<AuraTransitionPhase>('idle')
  const phaseRef = useRef<AuraTransitionPhase>('idle')
  const transitionTimerRef = useRef<number | null>(null)
  const motionFallbackTimerRef = useRef<number | null>(null)
  const [exitMotion, setExitMotion] = useState<MiniExitMotion | null>(null)
  const [motionResolved, setMotionResolved] = useState(false)

  const setTransitionPhase = useCallback((next: AuraTransitionPhase) => {
    phaseRef.current = next
    setPhase(next)
  }, [])

  const clearTransitionTimer = useCallback(() => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current)
      transitionTimerRef.current = null
    }
  }, [])

  const clearMotionFallbackTimer = useCallback(() => {
    if (motionFallbackTimerRef.current !== null) {
      window.clearTimeout(motionFallbackTimerRef.current)
      motionFallbackTimerRef.current = null
    }
  }, [])

  // useMiniWindow 在窗口还原前上报 Mini 相对主窗的方向锚点；首次启动恢复居中时为 null
  const handleExitMotion = useCallback(
    (motion: MiniExitMotion | null) => {
      clearMotionFallbackTimer()
      setExitMotion(motion)
      setMotionResolved(true)
    },
    [clearMotionFallbackTimer]
  )

  const enterLyrics = useCallback(() => {
    if (viewRef.current !== 'mini' || phaseRef.current !== 'idle') return
    ensurePlayQueueHydrated()
    toast.dismiss()
    if (!shouldAnimateDetailMotion()) {
      initialMiniRef.current = false
      viewRef.current = 'lyrics'
      setView('lyrics')
      return
    }
    // 先在 Mini 里轻压蓄力 70ms，再换到歌词窗口；旧 Mini 层不会留在被拉大的窗口里变形。
    // initialMiniRef 必须与 view 在同一批更新里翻转：若提前置 false，useMiniWindow 会在
    // 蓄力期看到「miniMode=true + initialMini=false」而重跑一次进入 Mini 流程，把恢复尺寸覆盖成 240。
    clearTransitionTimer()
    setTransitionPhase('mini-prelude')
    transitionTimerRef.current = window.setTimeout(() => {
      transitionTimerRef.current = null
      initialMiniRef.current = false
      setExitMotion(null)
      setMotionResolved(false)
      viewRef.current = 'lyrics'
      setView('lyrics')
      setTransitionPhase('expanding')
    }, AURA_MINI_PRELUDE_MS)
  }, [clearTransitionTimer, setTransitionPhase])

  const exitLyrics = useCallback(() => {
    if (viewRef.current !== 'lyrics' || phaseRef.current !== 'idle') return
    if (!shouldAnimateDetailMotion()) {
      viewRef.current = 'mini'
      setView('mini')
      return
    }
    // 歌词不先自己淡出：Aura 舞台先用模糊封面幕布盖住歌词，再让窗口缩回 Mini
    clearTransitionTimer()
    setTransitionPhase('lyrics-veil')
    transitionTimerRef.current = window.setTimeout(() => {
      transitionTimerRef.current = null
      viewRef.current = 'mini'
      setView('mini')
      setTransitionPhase('shrinking')
    }, AURA_EXIT_VEIL_MS)
  }, [clearTransitionTimer, setTransitionPhase])

  const { miniReady, normalReady, initialMiniFrameReady } = useMiniWindow(
    view === 'mini',
    enterLyrics,
    {
      initialMini: view === 'mini' && initialMiniRef.current,
      onExitMotion: handleExitMotion,
    }
  )

  // 进入歌词：等窗口还原完成且拿到方向锚点后，袖卡才开始从 Mini 锚点滑向中央；
  // 走完固定行程后再进入揭示阶段，避免窗口刚恢复就急着淡出。
  useEffect(() => {
    if (phase !== 'expanding') return
    if (!motionResolved) {
      clearMotionFallbackTimer()
      motionFallbackTimerRef.current = window.setTimeout(() => {
        motionFallbackTimerRef.current = null
        setExitMotion(null)
        setMotionResolved(true)
      }, AURA_MOTION_FALLBACK_MS)
      return clearMotionFallbackTimer
    }
    if (!normalReady) return
    clearTransitionTimer()
    transitionTimerRef.current = window.setTimeout(() => {
      transitionTimerRef.current = null
      if (phaseRef.current === 'expanding') setTransitionPhase('lyrics-reveal')
    }, AURA_ENTER_TRAVEL_MS)
    return clearTransitionTimer
  }, [
    phase,
    motionResolved,
    normalReady,
    clearMotionFallbackTimer,
    clearTransitionTimer,
    setTransitionPhase,
  ])

  // 歌词已挂载在幕布下方：揭示结束后撤掉舞台
  useEffect(() => {
    if (phase !== 'lyrics-reveal') return
    clearTransitionTimer()
    transitionTimerRef.current = window.setTimeout(() => {
      transitionTimerRef.current = null
      if (phaseRef.current === 'lyrics-reveal') setTransitionPhase('idle')
    }, AURA_ENTER_REVEAL_MS)
    return clearTransitionTimer
  }, [phase, clearTransitionTimer, setTransitionPhase])

  // 窗口缩回 Mini 并挂载真实 Mini 后，进入弹性落位 + 幕布淡出
  useEffect(() => {
    if (phase !== 'shrinking' || !miniReady) return
    setTransitionPhase('mini-reveal')
  }, [phase, miniReady, setTransitionPhase])

  useEffect(() => {
    if (phase !== 'mini-reveal') return
    clearTransitionTimer()
    transitionTimerRef.current = window.setTimeout(() => {
      transitionTimerRef.current = null
      if (phaseRef.current === 'mini-reveal') setTransitionPhase('idle')
    }, AURA_EXIT_REVEAL_MS)
    return clearTransitionTimer
  }, [phase, clearTransitionTimer, setTransitionPhase])

  useEffect(
    () => () => {
      clearTransitionTimer()
      clearMotionFallbackTimer()
    },
    [clearTransitionTimer, clearMotionFallbackTimer]
  )

  // 界面模式同步给 Rust（托盘 / Dock / 单实例恢复按当前形态处理）
  useEffect(() => {
    void invokeRaw<void>('set_interface_mode', {
      mode: view === 'lyrics' ? 'lyrics' : 'mini',
      nativeMini: false,
    }).catch((err) => {
      console.warn('[aura] 同步界面模式失败:', err)
    })
  }, [view])

  // 启动首屏显示：等 mini 窗口落位与封面解码后再 show，避免中间位置/空封面闪现（与标准版启动 Mini 同口径）
  const currentSong = usePlayerStore((s) => s.currentSong)
  const librarySongs = useLibraryStore((s) => s.songs)
  const libraryLoading = useLibraryStore((s) => s.isLoading)
  const currentPath = currentSong ? resolveSongAlbumCoverPath(currentSong) : undefined
  // Aura 首启没有主界面列表可点：无当前歌曲时给出最小入口（空曲库选文件夹 / 已有曲库直接播放本地）
  const emptyActionKind: MiniEmptyAction['kind'] | null = resolveAuraMiniEmptyActionKind({
    hasCurrentSong: Boolean(currentSong),
    libraryLoading,
    songCount: librarySongs?.length ?? 0,
  })
  const handleEmptyAction = useCallback(async () => {
    if (emptyActionKind === 'choose-folder') await selectMiniMusicFolder()
    else if (emptyActionKind === 'play-local') await switchMiniPlaylist({ kind: 'local' })
  }, [emptyActionKind])
  const miniEmptyAction = useMemo(
    () => (emptyActionKind ? { kind: emptyActionKind, onTrigger: handleEmptyAction } : undefined),
    [emptyActionKind, handleEmptyAction]
  )
  const { cover: startupCover, isSettled: startupCoverSettled } = useRetainedSongCover(
    currentPath,
    'xlarge'
  )
  // 封面 hook 持有的是裸 base64（不含 data URL 前缀），直接塞给 <img src> 会变成无效 URL；
  // 幕布与袖卡必须和 Mini 封面同样经 coverDataUrl 转换。
  const startupCoverSrc = useMemo(() => coverDataUrl(startupCover), [startupCover])
  const windowShownRef = useRef(false)
  useEffect(() => {
    if (view !== 'mini' || !initialMiniFrameReady || windowShownRef.current) return
    let cancelled = false
    let timer: number | null = null
    const revealWindow = async () => {
      if (cancelled || windowShownRef.current) return
      if (startupCoverSrc && typeof Image !== 'undefined') {
        try {
          const img = new Image()
          img.src = startupCoverSrc
          if (typeof img.decode === 'function') await img.decode()
        } catch {
          // 解码失败不阻塞窗口显示，交由 Mini 视图自身兜底
        }
      }
      if (cancelled || windowShownRef.current) return
      windowShownRef.current = true
      const docEl = document.documentElement
      let shown = false
      let opacitySafetyTimer: number | null = null
      try {
        const win = getCurrentWindow()
        docEl.style.opacity = '0'
        opacitySafetyTimer = window.setTimeout(() => {
          docEl.style.opacity = '1'
        }, 400)
        await win.show()
        shown = true
        await new Promise<void>((resolve) => {
          if (typeof requestAnimationFrame !== 'function') {
            resolve()
            return
          }
          let frames = 0
          const onFrame = () => {
            frames += 1
            if (frames >= 4) resolve()
            else requestAnimationFrame(onFrame)
          }
          requestAnimationFrame(onFrame)
        })
        await wait(60)
        docEl.style.opacity = '1'
        await win.setFocus()
      } catch (err) {
        docEl.style.opacity = '1'
        if (!shown) windowShownRef.current = false
        console.error('[aura] 显示 Mini 窗口失败:', err)
      } finally {
        if (opacitySafetyTimer !== null) window.clearTimeout(opacitySafetyTimer)
      }
    }
    const coverReady = Boolean(currentPath && (startupCoverSrc || startupCoverSettled))
    if (coverReady) {
      void revealWindow()
    } else {
      timer = window.setTimeout(() => {
        void revealWindow()
      }, 500)
    }
    return () => {
      cancelled = true
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [view, initialMiniFrameReady, currentPath, startupCoverSrc, startupCoverSettled])

  // 启动期读取喜欢状态 + 稍后放行 Rust 启动扫描（Aura 没有退出 Mini 去主界面的时机）
  useEffect(() => {
    const likedTimer = window.setTimeout(() => {
      void useLibraryStore.getState().fetchLikedPaths()
    }, 0)
    const scanTimer = window.setTimeout(() => {
      void invokeRaw<void>('trigger_startup_scan').catch((err) => {
        console.warn('[aura] 放行启动扫描失败:', err)
      })
    }, 1000)
    return () => {
      window.clearTimeout(likedTimer)
      window.clearTimeout(scanTimer)
    }
  }, [])

  // 极简播放热键：Space 播放/暂停、Ctrl+←/→ 上一首/下一首（Esc 由歌词页退出层处理）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const player = usePlayerStore.getState()
      if (event.code === 'Space') {
        if (isInteractiveHotkeyTarget(event.target) || event.repeat) return
        event.preventDefault()
        void player.togglePlay()
        return
      }
      if (event.code === 'ArrowLeft' && event.ctrlKey) {
        event.preventDefault()
        void player.playPrev()
        return
      }
      if (event.code === 'ArrowRight' && event.ctrlKey) {
        event.preventDefault()
        void player.playNext()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const showMini = view === 'mini' && miniReady
  const showLyrics = view === 'lyrics' && normalReady
  const stagePhase = isAuraStagePhase(phase) ? phase : null

  return (
    <ErrorBoundary>
      <AlbumSurfaceThemeSync />
      <ThemeShellSync />
      {showLyrics ? (
        <div
          data-aura-view="lyrics"
          className="h-screen w-screen overflow-hidden"
          style={{ background: AURA_CURTAIN_BG }}
        >
          <LyricsView
            onClose={exitLyrics}
            immersiveExitMode={EDITION_PROFILE.capabilities.lyrics.exitMode}
            immersiveExitLabel={EDITION_PROFILE.capabilities.lyrics.exitLabel}
            immersiveExitAriaLabel={EDITION_PROFILE.capabilities.lyrics.exitAriaLabel}
          />
        </div>
      ) : showMini ? (
        <div
          data-aura-view="mini"
          className={cn(
            'h-screen w-screen overflow-hidden bg-transparent',
            phase === 'mini-prelude' && 'aura-mini-launching',
            phase === 'mini-reveal' && 'aura-mini-settling'
          )}
        >
          <MiniPlayerView
            onExit={enterLyrics}
            activationMode={EDITION_PROFILE.capabilities.mini.activationMode}
            emptyAction={miniEmptyAction}
          />
        </div>
      ) : stagePhase ? null : (
        // 兜底静态幕布：正常路径都会由 AuraTransitionStage 接管；仅在无动效降级或
        // 极端状态（首帧就绪前）下用它撑住窗口尺寸变化，不露透明桌面、不闪黑
        <div
          data-aura-transition-curtain
          className="fixed inset-0 z-[9999] overflow-hidden"
          style={{ background: AURA_CURTAIN_BG }}
        >
          {startupCoverSrc ? (
            <img
              src={startupCoverSrc}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="pointer-events-none h-full w-full scale-110 object-cover opacity-80 blur-2xl"
            />
          ) : null}
          <div className="pointer-events-none absolute inset-0 bg-black/35" />
        </div>
      )}
      {stagePhase ? (
        <AuraTransitionStage
          phase={stagePhase}
          coverSrc={startupCoverSrc}
          motion={exitMotion}
          canStart={stagePhase === 'expanding' ? normalReady && motionResolved : true}
        />
      ) : null}
      {/* Windows 无原生装饰框：只在歌词态显示自绘最小化 / 最大化 / 关闭；
          Mini 态保持纯专辑卡片，不渲染系统三键，进入歌词走 Mini 自带展开键。
          macOS 用原生窗口装饰保留左上角交通灯（Mini 下绿键置灰），不渲染 DOM 胶囊。 */}
      {view === 'lyrics' ? <WindowControls showMacTrafficPill={false} /> : null}
      <AuraSongContextMenu />
      <PlaylistPickerPopover />
      <AuraToaster />
    </ErrorBoundary>
  )
}
