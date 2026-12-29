import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isWindows } from '../../utils/platform'
import { showMiniSongMenu } from '../../utils/miniContextMenu'
import { prewarmMiniPopup, hideMiniPopup } from '../../utils/miniPopup'
import type { Song } from '../../types'

/**
 * 标准版 / Pro Mini 右键菜单与 Windows 弹窗生命周期：
 * Windows 进入 mini 预创建独立弹窗；其余平台直接走原生完整菜单；
 * 提供最小化与返回主界面。
 */
export function useMiniPlayerContextMenu(song: Song | null, onExit?: () => void) {
  useEffect(() => {
    if (!isWindows) return
    void prewarmMiniPopup()
    return () => {
      void hideMiniPopup()
    }
  }, [])

  const openingRef = useRef(false)
  const handleContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault()
      if (openingRef.current) return
      openingRef.current = true
      void showMiniSongMenu(song, {
        x: event.clientX,
        y: event.clientY,
        ...(onExit ? { onBackToMain: onExit } : {}),
        onMinimize: () => {
          void getCurrentWindow()
            .minimize()
            .catch((err) => {
              console.error('[mini] 最小化窗口失败:', err)
            })
        },
      }).finally(() => {
        openingRef.current = false
      })
    },
    [song, onExit]
  )

  return { handleContextMenu }
}
