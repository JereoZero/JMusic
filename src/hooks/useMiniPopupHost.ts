import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { getCurrentWindow, LogicalPosition, LogicalSize } from '@tauri-apps/api/window'
import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event'
import { isImeComposing } from '../utils/keyboard'
import { EDGE, SHADOW_PAD } from '../components/miniPopup/miniPopupStyles'
import { sendAction } from '../components/miniPopup/sendAction'
import { MINI_POPUP_READY_EVENT, MINI_POPUP_UPDATE_EVENT } from '../utils/miniPopupProtocol'
import {
  computeMaxPanelHeight,
  computeMiniPopupLayout,
  computePanelHeight,
  resolveWorkAreaBounds,
  type MiniPopupLayout,
} from '../utils/miniPopupFit'
import type { MiniPopupBasePayload, MiniPopupWorkArea } from '../utils/miniPopupHost'

export interface MiniPopupFitRequest {
  mainWidth: number
  submenu?: { width: number; anchorTop: number } | null
}

interface UseMiniPopupHostOptions<TPayload extends MiniPopupBasePayload> {
  /** 打开弹窗 / 预创建时刷新歌单等数据；需保持稳定引用 */
  refreshData: () => void
  /** 主窗口发来新的右键 payload */
  onUpdate: (payload: TPayload) => void
  /** 弹窗隐藏时清理视图私有状态（如 submenu / creating） */
  onHide: () => void
}

export interface MiniPopupHostState<TPayload, TAction> {
  payload: TPayload | null
  panelLayout: MiniPopupLayout | null
  maxPanelHeight: number | null
  mainPanelRef: RefObject<HTMLDivElement | null>
  submenuPanelRef: RefObject<HTMLDivElement | null>
  hideSelf: () => void
  sendAndHide: (action: TAction) => void
  fitWindow: (request: MiniPopupFitRequest) => Promise<void>
}

/**
 * 常驻透明弹窗前端宿主（与版次无关）：
 * 负责更新事件订阅、就绪握手、失焦 / Esc 隐藏、主题色同步、窗口尺寸与位置计算。
 * 标准版与 Aura 只负责自己的菜单内容、数据加载与二级菜单状态。
 */
export function useMiniPopupHost<TPayload extends MiniPopupBasePayload, TAction>(
  options: UseMiniPopupHostOptions<TPayload>
): MiniPopupHostState<TPayload, TAction> {
  const { refreshData, onUpdate, onHide } = options
  const onUpdateRef = useRef(onUpdate)
  const onHideRef = useRef(onHide)
  onUpdateRef.current = onUpdate
  onHideRef.current = onHide

  const [payload, setPayload] = useState<TPayload | null>(null)
  const [maxPanelHeight, setMaxPanelHeight] = useState<number | null>(null)
  const [panelLayout, setPanelLayout] = useState<MiniPopupLayout | null>(null)

  const mainPanelRef = useRef<HTMLDivElement>(null)
  const submenuPanelRef = useRef<HTMLDivElement>(null)
  const shownRef = useRef(false)
  const pendingShowRef = useRef(false)
  const lastFrameRef = useRef('')
  const lastSizeRef = useRef('')
  const lastPosRef = useRef('')
  const fitSeqRef = useRef(0)

  // 常驻隐藏弹窗：用完只隐藏，不销毁窗口，避免下次右键重新冷启动 WebView2
  const hideSelf = useCallback(() => {
    shownRef.current = false
    pendingShowRef.current = false
    lastFrameRef.current = ''
    fitSeqRef.current += 1
    onHideRef.current()
    void getCurrentWindow()
      .hide()
      .catch((err) => {
        console.error('[mini-popup] 隐藏弹窗失败:', err)
      })
  }, [])

  const sendAndHide = useCallback(
    (action: TAction) => {
      void sendAction(action).then(() => hideSelf())
    },
    [hideSelf]
  )

  // 建立监听后向主窗口握手，之后每次右键由更新事件驱动显示
  useEffect(() => {
    let canceled = false
    let unlisten: UnlistenFn | null = null
    void refreshData()
    void listen<TPayload>(MINI_POPUP_UPDATE_EVENT, (event) => {
      shownRef.current = false
      pendingShowRef.current = true
      lastFrameRef.current = ''
      fitSeqRef.current += 1
      setMaxPanelHeight(null)
      setPayload(event.payload)
      onUpdateRef.current(event.payload)
      refreshData()
    })
      .then((fn) => {
        if (canceled) {
          fn()
          return
        }
        unlisten = fn
        return emitTo('main', MINI_POPUP_READY_EVENT)
      })
      .catch((err) => {
        console.error('[mini-popup] 初始化常驻弹窗失败:', err)
      })
    return () => {
      canceled = true
      unlisten?.()
    }
  }, [refreshData])

  // 读取主窗口传入的强调色，让菜单与主界面右键菜单同源
  useEffect(() => {
    if (!payload) return
    document.documentElement.style.setProperty('--primary-color', payload.primaryColor)
  }, [payload])

  // 失焦 / Esc 关闭：只隐藏常驻窗口，不销毁，下次右键直接复用
  useEffect(() => {
    let armed = false
    const armTimer = setTimeout(() => {
      armed = true
    }, 150)
    const onBlur = () => {
      if (armed) hideSelf()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposing(event)) return
      if (event.key === 'Escape') hideSelf()
    }
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      clearTimeout(armTimer)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [hideSelf])

  // 按当前内容量尺寸并把主/二级面板一起包进透明窗口；主面板屏幕位置在展开二级菜单时保持不变
  const fitWindow = useCallback(
    async (request: MiniPopupFitRequest) => {
      const mainEl = mainPanelRef.current
      if (!mainEl || !payload) return
      // 已被隐藏（点击动作 / 失焦 / Esc）时，后续由数据刷新或子菜单收起触发的布局重算只忽略，
      // 绝不把常驻隐藏窗口重新 show 出来；只有主窗口发来新的右键更新事件才重新允许显示。
      if (!pendingShowRef.current && !shownRef.current) return
      const seq = ++fitSeqRef.current
      const bounds = resolveWorkAreaBounds(payload.workArea as MiniPopupWorkArea | null)
      if (seq !== fitSeqRef.current) return
      const maxPanel = computeMaxPanelHeight(bounds, EDGE, SHADOW_PAD)
      setMaxPanelHeight((prev) =>
        prev !== null && Math.abs(prev - maxPanel) < 1 ? prev : maxPanel
      )

      const mainNaturalHeight = Math.max(mainEl.scrollHeight, mainEl.offsetHeight) + 2
      const mainHeight = computePanelHeight(mainNaturalHeight, maxPanel)
      const submenuEl = request.submenu ? submenuPanelRef.current : null
      const submenu =
        request.submenu && submenuEl
          ? {
              width: request.submenu.width,
              height: computePanelHeight(
                Math.max(submenuEl.scrollHeight, submenuEl.offsetHeight) + 2,
                maxPanel
              ),
              anchorTop: request.submenu.anchorTop,
            }
          : null

      const layout = computeMiniPopupLayout({
        anchorX: payload.anchorX ?? 0,
        anchorY: payload.anchorY ?? 0,
        mainWidth: request.mainWidth,
        mainHeight,
        submenu,
        bounds,
        edge: EDGE,
        shadowPad: SHADOW_PAD,
      })
      setPanelLayout((prev) => {
        if (
          prev &&
          prev.windowWidth === layout.windowWidth &&
          prev.windowHeight === layout.windowHeight &&
          prev.windowLeft === layout.windowLeft &&
          prev.windowTop === layout.windowTop &&
          prev.mainLeft === layout.mainLeft &&
          prev.mainTop === layout.mainTop &&
          prev.submenu?.left === layout.submenu?.left &&
          prev.submenu?.top === layout.submenu?.top
        ) {
          return prev
        }
        return layout
      })

      const { windowWidth: winWidth, windowHeight: winHeight, windowLeft, windowTop } = layout
      const roundedLeft = Math.round(windowLeft)
      const roundedTop = Math.round(windowTop)
      const key = `${winWidth}:${winHeight}:${roundedLeft}:${roundedTop}`
      if (lastFrameRef.current === key && shownRef.current) return
      if (seq !== fitSeqRef.current) return

      try {
        const win = getCurrentWindow()
        const sizeKey = `${winWidth}:${winHeight}`
        const posKey = `${roundedLeft}:${roundedTop}`
        const layoutOps: Promise<unknown>[] = []
        if (lastSizeRef.current !== sizeKey) {
          layoutOps.push(win.setSize(new LogicalSize(winWidth, winHeight)))
        }
        if (lastPosRef.current !== posKey) {
          layoutOps.push(win.setPosition(new LogicalPosition(roundedLeft, roundedTop)))
        }
        if (layoutOps.length > 0) await Promise.all(layoutOps)
        if (seq !== fitSeqRef.current) return
        if (!shownRef.current) {
          pendingShowRef.current = false
          await win.show()
          if (seq !== fitSeqRef.current) return
          shownRef.current = true
          await win.setFocus()
          if (seq !== fitSeqRef.current) return
        }
        if (seq === fitSeqRef.current) {
          lastSizeRef.current = sizeKey
          lastPosRef.current = posKey
          lastFrameRef.current = key
        }
      } catch (err) {
        console.error('[mini-popup] 调整弹窗尺寸失败:', err)
      }
    },
    [payload]
  )

  return {
    payload,
    panelLayout,
    maxPanelHeight,
    mainPanelRef,
    submenuPanelRef,
    hideSelf,
    sendAndHide,
    fitWindow,
  }
}
