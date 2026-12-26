import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import * as api from '../api/modules'
import { handleError } from '../utils/errorHandler'
import { useOperationLogStore } from '../stores/operationLogStore'
import { handleSettingsError } from '../components/settings/settingsError'

export function useSettingsSystem() {
  // 新用户默认开启关闭窗口缩小到托盘；读取系统设置后以数据库值为准
  const [closeToTray, setCloseToTray] = useState(true)
  const [autostart, setAutostart] = useState(false)
  const [systemBusy, setSystemBusy] = useState<string | null>(null)
  const [folderWatch, setFolderWatch] = useState(false)

  // 加载系统集成 / 文件夹监听设置
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (
        typeof api.getSystemSettings !== 'function' ||
        typeof api.getFolderWatchEnabled !== 'function'
      ) {
        return
      }
      try {
        const [system, watch] = await Promise.all([
          api.getSystemSettings(),
          api.getFolderWatchEnabled(),
        ])
        if (cancelled) return
        if (system) {
          setCloseToTray(Boolean(system.close_to_tray))
          setAutostart(Boolean(system.autostart))
        }
        setFolderWatch(Boolean(watch))
      } catch (error) {
        if (!cancelled) handleError(error, '加载系统设置')
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const handleToggleCloseToTray = async () => {
    if (systemBusy) return
    const next = !closeToTray
    const startedAt = Date.now()
    setSystemBusy('tray')
    try {
      await api.setCloseToTray(next)
      setCloseToTray(next)
      useOperationLogStore
        .getState()
        .log('切换关闭窗口行为', next ? '最小化到托盘' : '直接退出', undefined, {
          fields: { closeToTrayFrom: !next, closeToTrayTo: next },
          durationMs: Date.now() - startedAt,
        })
      toast.success(next ? '已开启：关闭窗口时最小化到托盘' : '已关闭：关闭窗口直接退出')
    } catch (error) {
      useOperationLogStore
        .getState()
        .log(
          '保存托盘设置失败',
          undefined,
          error instanceof Error ? error.message : String(error),
          { fields: { requested: next } }
        )
      handleSettingsError(error, '保存托盘设置', '保存托盘设置失败')
    } finally {
      setSystemBusy(null)
    }
  }

  const handleToggleAutostart = async () => {
    if (systemBusy) return
    const next = !autostart
    const startedAt = Date.now()
    setSystemBusy('autostart')
    try {
      const actual = await api.setAutostart(next)
      setAutostart(actual)
      useOperationLogStore
        .getState()
        .log(
          '切换开机自启',
          actual === next ? (next ? '开启' : '关闭') : `期望 ${next}，实际 ${actual}`,
          undefined,
          {
            level: actual === next ? 'info' : 'warn',
            fields: { requested: next, actual, previous: !next },
            durationMs: Date.now() - startedAt,
          }
        )
      if (actual === next) {
        toast.success(next ? '已开启开机自启' : '已关闭开机自启')
      } else {
        toast.warning('开机自启状态未能按预期修改，请检查系统权限')
      }
    } catch (error) {
      useOperationLogStore
        .getState()
        .log(
          '设置开机自启失败',
          undefined,
          error instanceof Error ? error.message : String(error),
          { fields: { requested: next } }
        )
      handleSettingsError(error, '设置开机自启', '设置开机自启失败')
    } finally {
      setSystemBusy(null)
    }
  }

  const handleToggleFolderWatch = async () => {
    if (systemBusy) return
    const next = !folderWatch
    const startedAt = Date.now()
    setSystemBusy('watch')
    try {
      await api.setFolderWatchEnabled(next)
      setFolderWatch(next)
      useOperationLogStore.getState().log('切换文件夹自动监听', next ? '开启' : '关闭', undefined, {
        fields: { from: !next, to: next },
        durationMs: Date.now() - startedAt,
      })
      toast.success(next ? '已开启音乐文件夹自动监听' : '已关闭音乐文件夹自动监听')
    } catch (error) {
      useOperationLogStore
        .getState()
        .log(
          '保存文件夹监听设置失败',
          undefined,
          error instanceof Error ? error.message : String(error),
          { fields: { requested: next } }
        )
      handleSettingsError(error, '保存文件夹监听设置', '保存文件夹监听设置失败')
    } finally {
      setSystemBusy(null)
    }
  }

  return {
    closeToTray,
    autostart,
    systemBusy,
    folderWatch,
    handleToggleCloseToTray,
    handleToggleAutostart,
    handleToggleFolderWatch,
  }
}
