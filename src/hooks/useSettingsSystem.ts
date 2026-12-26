import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import * as api from '../api/modules'
import { handleError } from '../utils/errorHandler'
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
    setSystemBusy('tray')
    try {
      await api.setCloseToTray(next)
      setCloseToTray(next)
      toast.success(next ? '已开启：关闭窗口时最小化到托盘' : '已关闭：关闭窗口直接退出')
    } catch (error) {
      handleSettingsError(error, '保存托盘设置', '保存托盘设置失败')
    } finally {
      setSystemBusy(null)
    }
  }

  const handleToggleAutostart = async () => {
    if (systemBusy) return
    const next = !autostart
    setSystemBusy('autostart')
    try {
      const actual = await api.setAutostart(next)
      setAutostart(actual)
      if (actual === next) {
        toast.success(next ? '已开启开机自启' : '已关闭开机自启')
      } else {
        toast.warning('开机自启状态未能按预期修改，请检查系统权限')
      }
    } catch (error) {
      handleSettingsError(error, '设置开机自启', '设置开机自启失败')
    } finally {
      setSystemBusy(null)
    }
  }

  const handleToggleFolderWatch = async () => {
    if (systemBusy) return
    const next = !folderWatch
    setSystemBusy('watch')
    try {
      await api.setFolderWatchEnabled(next)
      setFolderWatch(next)
      toast.success(next ? '已开启音乐文件夹自动监听' : '已关闭音乐文件夹自动监听')
    } catch (error) {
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
