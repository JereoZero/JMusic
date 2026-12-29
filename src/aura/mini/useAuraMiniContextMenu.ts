import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react'
import { isWindows } from '../../utils/platform'
import type { Song } from '../../types'
import { showAuraMiniSongMenu } from './contextMenu'
import { prewarmAuraMiniPopup, hideAuraMiniPopup } from './popup'

/**
 * Aura Mini 右键菜单与 Windows 弹窗生命周期：
 * 不提供最小化 / 返回主界面；Windows 预创建 Aura 弹窗，其余平台直接走 Aura 原生菜单。
 */
export function useAuraMiniContextMenu(song: Song | null, _onExit?: () => void) {
  useEffect(() => {
    if (!isWindows) return
    void prewarmAuraMiniPopup()
    return () => {
      void hideAuraMiniPopup()
    }
  }, [])

  const openingRef = useRef(false)
  const handleContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault()
      if (openingRef.current) return
      openingRef.current = true
      void showAuraMiniSongMenu(song, { x: event.clientX, y: event.clientY }).finally(() => {
        openingRef.current = false
      })
    },
    [song]
  )

  return { handleContextMenu }
}
