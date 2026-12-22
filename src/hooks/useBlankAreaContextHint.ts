import { useEffect } from 'react'
import { toast } from 'sonner'

export const BLANK_AREA_CONTEXT_HINT = 'JlocalMusic 就想简单听个音乐怎么了？'

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]'

function shouldShowBlankAreaContextHint(event: MouseEvent): boolean {
  // 歌曲 / 专辑 / 歌单 / 歌词 / 侧栏 / mini 等已有自定义右键菜单的区域都会先 preventDefault，
  // 这里只接住没有自定义菜单的空白区域，避免重复弹提示。
  if (event.defaultPrevented) return false
  const target = event.target as HTMLElement | null
  if (!target || typeof target.closest !== 'function') return true
  // 输入框等可编辑区域保留原生复制 / 粘贴菜单
  return !target.closest(EDITABLE_SELECTOR)
}

/**
 * 空白区域右键：不弹 WebView 原生菜单，也不留空，改为一句轻量提示。
 */
export function useBlankAreaContextHint(): void {
  useEffect(() => {
    const handleContextMenu = (event: MouseEvent) => {
      if (!shouldShowBlankAreaContextHint(event)) return
      event.preventDefault()
      toast(BLANK_AREA_CONTEXT_HINT, {
        id: 'blank-area-context-hint',
        duration: 1800,
      })
    }

    window.addEventListener('contextmenu', handleContextMenu)
    return () => window.removeEventListener('contextmenu', handleContextMenu)
  }, [])
}
