import { useCallback, type MouseEvent as ReactMouseEvent } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { showMiniSongMenu } from '../utils/miniContextMenu'
import type { Song } from '../types'

/**
 * mini 视图的右键菜单。
 * Windows：直接在 mini 窗口内渲染主界面同款 SongContextMenu（半透毛玻璃，不再预创建独立弹窗）；
 * macOS / Linux：直接走原生菜单；
 * 各平台 mini 右键菜单均提供「最小化」。
 */
export function useMiniSongContextMenu(song: Song | null, onExit?: () => void) {
  const handleContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault()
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
      })
    },
    [song, onExit]
  )

  return { handleContextMenu }
}
