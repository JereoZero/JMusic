import { useEffect, useRef } from 'react'
import { listen } from '@tauri-apps/api/event'
import { IS_PRO_EDITION } from '../config/edition'
import * as api from '../api/modules'
import { AUTOMIX_PREWARM_PROGRESS_EVENT, type AutoMixPrewarmProgress } from '../api/modules/automix'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { useAutoMixPrewarmStore } from '../stores/automixPrewarmStore'

/**
 * AutoMix 整库后台预热桥接（仅 Pro 构建）：
 * - 监听 automix_prewarm_progress，写入独立进度 store；
 * - AutoMix 非 Off 或制作人模式开启时，按当前曲库启动/替换预热任务；
 * - 两者都关闭时取消进行中的预热，避免白耗 CPU。
 *
 * 不订阅进度 store，因此逐曲进度事件不会导致根组件重渲染。
 */
export function useAutoMixPrewarmBridge() {
  const automixMode = usePlayerStore((s) => s.automixMode)
  const producerMode = usePlayerStore((s) => s.producerMode)
  const songs = useLibraryStore((s) => s.songs)
  const lastPathsRef = useRef<string[] | null>(null)
  const startedRef = useRef(false)
  const requestSeqRef = useRef(0)

  useEffect(() => {
    if (!IS_PRO_EDITION) return
    let cancelled = false
    let unlisten: (() => void) | null = null
    const setProgress = (progress: AutoMixPrewarmProgress) => {
      if (!cancelled) useAutoMixPrewarmStore.getState().setProgress(progress)
    }
    listen<AutoMixPrewarmProgress>(AUTOMIX_PREWARM_PROGRESS_EVENT, (event) => {
      setProgress(event.payload)
    })
      .then((fn) => {
        if (cancelled) fn()
        else unlisten = fn
      })
      .catch((e) => console.error('automix_prewarm_progress listen failed:', e))
    void api
      .getAutoMixPrewarmStatus()
      .then((progress) => {
        if (progress.status !== 'idle') setProgress(progress)
      })
      .catch((e) => console.error('get_automix_prewarm_status failed:', e))
    return () => {
      cancelled = true
      unlisten?.()
    }
  }, [])

  useEffect(() => {
    if (!IS_PRO_EDITION) return
    const active = automixMode !== 'off' || producerMode
    if (!active) {
      if (startedRef.current) {
        startedRef.current = false
        lastPathsRef.current = null
        const seq = ++requestSeqRef.current
        void api
          .cancelAutoMixPrewarm()
          .then((progress) => {
            if (requestSeqRef.current === seq) {
              useAutoMixPrewarmStore.getState().setProgress(progress)
            }
          })
          .catch((e) => console.error('cancel_automix_prewarm failed:', e))
      }
      return
    }
    const paths = songs.map((song) => song.path)
    const previous = lastPathsRef.current
    if (
      previous &&
      previous.length === paths.length &&
      previous.every((path, index) => path === paths[index])
    ) {
      return
    }
    lastPathsRef.current = paths
    startedRef.current = true
    const seq = ++requestSeqRef.current
    void api
      .startAutoMixPrewarm(paths)
      .then((progress) => {
        if (requestSeqRef.current === seq) {
          useAutoMixPrewarmStore.getState().setProgress(progress)
        }
      })
      .catch((e) => {
        if (requestSeqRef.current === seq) lastPathsRef.current = null
        console.error('start_automix_prewarm failed:', e)
      })
  }, [automixMode, producerMode, songs])
}
