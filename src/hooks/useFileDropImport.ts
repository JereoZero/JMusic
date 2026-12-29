import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import * as api from '../api/modules'
import { createErrorHandler } from '../utils/errorHandler'
import { handleUnknownWriteOutcome } from '../utils/writeOutcome'
import type { DropImportResult } from '../types/generated/DropImportResult'
import type { ScanSummary } from '../types/generated/ScanSummary'

/** 可替换的导入 API 子集：便于单测依赖注入 */
export interface DropImportApi {
  importDroppedPaths: (paths: string[]) => Promise<DropImportResult>
}

export interface UseFileDropImportOptions {
  /** 导入完成后刷新曲库（App 侧传入的 libraryStore 回调） */
  fetchSongsAfterScan: (summary?: ScanSummary | null) => Promise<void> | void
  /** 可选依赖注入：替换导入 API，便于单测 */
  api?: DropImportApi
}

/**
 * 原生文件拖入导入：监听 webview 拖入事件，drop 时把路径入队并串行调用后端导入。
 * 歌曲不在主目录时后端会自动把所在文件夹添加为副文件夹，再扫描并刷新曲库。
 *
 * 返回 `osDragActive`：当前是否有系统拖拽悬停在窗口上，App 据此渲染拖入遮罩。
 */
export function useFileDropImport({
  fetchSongsAfterScan,
  api: apiImpl = api,
}: UseFileDropImportOptions) {
  const [osDragActive, setOsDragActive] = useState(false)
  const dropImportQueueRef = useRef<string[]>([])
  const dropImportRunningRef = useRef(false)

  const flushDroppedImports = useCallback(async () => {
    if (dropImportRunningRef.current) return
    dropImportRunningRef.current = true
    const reportError = createErrorHandler('导入拖入的歌曲')
    try {
      while (dropImportQueueRef.current.length > 0) {
        const paths = dropImportQueueRef.current.splice(0)
        try {
          const result = await apiImpl.importDroppedPaths(paths)
          await fetchSongsAfterScan(result.summary)
          const secondary = result.added_secondary_folders.length
          const ignored = result.ignored_paths.length
          if (ignored >= paths.length) {
            toast('没有可导入的音频文件', { description: `已忽略 ${ignored} 项` })
            continue
          }
          const details: string[] = []
          if (secondary > 0) details.push(`已自动添加 ${secondary} 个副文件夹`)
          if (ignored > 0) details.push(`已忽略 ${ignored} 项`)
          if (result.summary.metadata_errors > 0) {
            details.push(`${result.summary.metadata_errors} 首元数据读取失败`)
          }
          toast.success('已导入拖入的内容并刷新曲库', {
            description: details.length > 0 ? details.join('；') : undefined,
          })
        } catch (error) {
          if (
            await handleUnknownWriteOutcome(error, {
              action: '导入拖入的歌曲',
              resync: fetchSongsAfterScan,
            })
          ) {
            continue
          }
          reportError(error)
        }
      }
    } finally {
      dropImportRunningRef.current = false
    }
  }, [fetchSongsAfterScan, apiImpl])

  useEffect(() => {
    let cancelled = false
    let unlisten: (() => void) | null = null
    const register = async () => {
      try {
        const fn = await getCurrentWebview().onDragDropEvent((event) => {
          if (cancelled) return
          const payload = event.payload
          if (payload.type === 'enter' || payload.type === 'over') {
            setOsDragActive(true)
          } else if (payload.type === 'leave') {
            setOsDragActive(false)
          } else if (payload.type === 'drop') {
            setOsDragActive(false)
            if (payload.paths.length > 0) {
              dropImportQueueRef.current.push(...payload.paths)
              void flushDroppedImports()
            }
          }
        })
        if (cancelled) fn()
        else unlisten = fn
      } catch (error) {
        console.error('注册文件拖入监听失败:', error)
      }
    }
    void register()
    return () => {
      cancelled = true
      unlisten?.()
      setOsDragActive(false)
    }
  }, [flushDroppedImports])

  return { osDragActive }
}
