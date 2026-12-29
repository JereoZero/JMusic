import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isWindows } from '../utils/platform'
import { showMiniSongMenu } from '../utils/miniContextMenu'
import type { MiniContextMenuVariant } from '../utils/miniContextMenuShared'
import { prewarmMiniPopup, hideMiniPopup } from '../utils/miniPopup'
import type { Song } from '../types'

/**
 * mini 视图的右键菜单与 Windows 弹窗生命周期。
 * Windows：进入 mini 时后台预创建独立菜单弹窗（可超出 mini 窗口并保存半透视觉）；
 * macOS / Linux：直接走原生菜单，不预创建弹窗；
 * 标准 / Pro 各平台提供「最小化」；Aura 在 macOS 由红黄绿交通灯负责最小化，右键不再提供。
 */
export function useMiniSongContextMenu(
  song: Song | null,
  onExit?: () => void,
  variant: MiniContextMenuVariant = 'standard',
  versionLabel?: string
) {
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
      const canMinimize = variant !== 'compact' || isWindows
      void showMiniSongMenu(song, {
        x: event.clientX,
        y: event.clientY,
        variant,
        ...(versionLabel ? { versionLabel } : {}),
        ...(onExit ? { onBackToMain: onExit } : {}),
        ...(canMinimize
          ? {
              onMinimize: () => {
                void getCurrentWindow()
                  .minimize()
                  .catch((err) => {
                    console.error('[mini] 最小化窗口失败:', err)
                  })
              },
            }
          : {}),
      }).finally(() => {
        openingRef.current = false
      })
    },
    [song, onExit, variant, versionLabel]
  )

  return { handleContextMenu }
}
