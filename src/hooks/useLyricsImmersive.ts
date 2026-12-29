import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { useOperationLogStore } from '../stores/operationLogStore'
import { IS_PRO_EDITION } from '../config/edition'
import {
  isImmersiveLyricsStyle,
  normalizeImmersiveLyricsStyle,
  readImmersiveLyricsStyle,
  writeImmersiveLyricsStyle,
  type ImmersiveLyricsStyle,
} from '../utils/lyricsStyle'

interface UseLyricsImmersiveOptions {
  agentStyleRequest?: { style: ImmersiveLyricsStyle; seq: number } | null
  setFontMenu: Dispatch<SetStateAction<{ x: number; y: number } | null>>
  /** 初始即为沉浸模式（Aura 进入歌词即沉浸，不经过普通歌词页） */
  initialImmersive?: boolean
  /** 锁定沉浸样式（Aura 固定样式 1 classic，不读写用户持久化偏好，也不允许切样式/退回普通歌词页） */
  forcedStyle?: ImmersiveLyricsStyle
}

function getImmersiveStyleLogLabel(style: ImmersiveLyricsStyle): string {
  switch (style) {
    case 'windows':
      return 'Windows 适配版 · 平面'
    case 'flat-fx':
      return '平面特效版'
    case 'wild':
      return '狂野平面版'
    case 'apple-css':
      return 'Apple 歌词 · CSS Mask 版 · 6-1 克制逐字'
    case 'apple-css-611':
      return 'Apple 歌词 · 6-1-1 平面倾斜扶正'
    case 'apple-css-612':
      return 'Apple 歌词 · 6-1-2 轻 3D 倾斜扶正'
    case 'apple-css-2':
      return IS_PRO_EDITION ? 'Apple 歌词 · 6-2 纯白优雅扫光' : 'Apple 歌词 · 6-2 强化逐字'
    case 'apple-token':
      return 'Apple 歌词 · 逐词 Token 版'
    case 'apple-token-71':
      return 'Apple 歌词 · 7-1 整行柔光扫过'
    case 'apple-token-72':
      return 'Apple 歌词 · 7-2 整行渐亮轻浮'
    default:
      return '原版'
  }
}

export function useLyricsImmersive({
  agentStyleRequest,
  setFontMenu,
  initialImmersive = false,
  forcedStyle,
}: UseLyricsImmersiveOptions) {
  // 沉浸全屏歌词：独立内部状态，只影响本视图渲染方式，不改动 App 的侧栏 / 底栏状态
  const [isImmersive, setIsImmersive] = useState(initialImmersive)
  const [immersiveLeaving, setImmersiveLeaving] = useState(false)
  // 沉浸样式之间切换时屏蔽根节点的入场透明度动画，避免旧根卸载后主界面从透明中闪出来
  const [suppressImmersiveEnter, setSuppressImmersiveEnter] = useState(false)
  // 放大歌词界面风格：原版（macOS 玻璃舞台）/ Windows 适配版，默认按平台选择并持久化；Aura 使用锁定样式
  const [immersiveStyle, setImmersiveStyle] = useState<ImmersiveLyricsStyle>(
    () => forcedStyle ?? readImmersiveLyricsStyle()
  )
  const agentStyleSeqRef = useRef<number | null>(null)
  const immersiveTimerRef = useRef<number | null>(null)
  const isImmersiveRef = useRef(initialImmersive)
  const immersiveLeavingRef = useRef(false)
  const immersiveStyleRef = useRef<ImmersiveLyricsStyle>(immersiveStyle)
  isImmersiveRef.current = isImmersive
  immersiveLeavingRef.current = immersiveLeaving
  immersiveStyleRef.current = immersiveStyle

  // 进入沉浸模式：纯 CSS transform/opacity 入场
  const handleEnterImmersive = useCallback(() => {
    if (immersiveTimerRef.current) {
      window.clearTimeout(immersiveTimerRef.current)
      immersiveTimerRef.current = null
    }
    setFontMenu(null)
    setImmersiveLeaving(false)
    setSuppressImmersiveEnter(false)
    setIsImmersive(true)
    useOperationLogStore.getState().log('歌词模式', '进入沉浸全屏歌词')
  }, [setFontMenu])

  // 退出沉浸模式：先播 140ms 退场（只做 opacity，避免整页缩放重栅格化），再切回正常歌词页
  // 切换放大歌词界面风格：只重渲染对应布局，不动播放状态；选择持久化
  const changeImmersiveStyle = useCallback(
    (style: ImmersiveLyricsStyle) => {
      if (forcedStyle) return
      if (!isImmersiveLyricsStyle(style)) return
      const nextStyle = normalizeImmersiveLyricsStyle(style)
      setFontMenu(null)
      // 已经在沉浸模式下切换样式：新旧沉浸根节点瞬间交接，不播入场淡入
      if (isImmersiveRef.current) setSuppressImmersiveEnter(true)
      setImmersiveStyle(nextStyle)
      writeImmersiveLyricsStyle(nextStyle)
      useOperationLogStore
        .getState()
        .log('歌词模式', `切换放大歌词界面：${getImmersiveStyleLogLabel(nextStyle)}`)
    },
    [forcedStyle, setFontMenu]
  )

  // Agent 指定样式：写入持久化偏好并直接进入沉浸全屏；seq 变化时再次触发
  useEffect(() => {
    if (forcedStyle || !agentStyleRequest) return
    if (agentStyleSeqRef.current === agentStyleRequest.seq) return
    agentStyleSeqRef.current = agentStyleRequest.seq
    changeImmersiveStyle(agentStyleRequest.style)
    setFontMenu(null)
    setImmersiveLeaving(false)
    setIsImmersive(true)
  }, [agentStyleRequest, changeImmersiveStyle, forcedStyle, setFontMenu])

  const handleExitImmersive = useCallback(() => {
    // Aura 锁定沉浸样式：歌词页的唯一出口由 LyricsView 走 onClose 回 Mini，不允许退回普通歌词页
    if (forcedStyle) return
    if (immersiveTimerRef.current) {
      window.clearTimeout(immersiveTimerRef.current)
      immersiveTimerRef.current = null
    }
    setFontMenu(null)
    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null
    const reduceMotion = mediaQuery?.matches === true
    if (reduceMotion) {
      setIsImmersive(false)
      setImmersiveLeaving(false)
    } else {
      setImmersiveLeaving(true)
      immersiveTimerRef.current = window.setTimeout(() => {
        immersiveTimerRef.current = null
        setIsImmersive(false)
        setImmersiveLeaving(false)
      }, 140)
    }
    useOperationLogStore.getState().log('歌词模式', '退出沉浸全屏歌词')
  }, [forcedStyle, setFontMenu])

  useEffect(() => {
    return () => {
      if (immersiveTimerRef.current) {
        window.clearTimeout(immersiveTimerRef.current)
        immersiveTimerRef.current = null
      }
    }
  }, [])

  return {
    isImmersive,
    immersiveLeaving,
    suppressImmersiveEnter,
    immersiveStyle,
    isImmersiveRef,
    immersiveLeavingRef,
    immersiveStyleRef,
    handleEnterImmersive,
    handleExitImmersive,
    changeImmersiveStyle,
  }
}
