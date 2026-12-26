import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import * as api from '../api/modules'
import { handleSettingsError } from '../components/settings/settingsError'
import { handleUnknownWriteOutcome } from '../utils/writeOutcome'
import { useOperationLogStore } from '../stores/operationLogStore'

function formatBackupSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function useSettingsDataProtection() {
  const [dataStatus, setDataStatus] = useState<api.DataProtectionStatus | null>(null)
  const [dataBackupBusy, setDataBackupBusy] = useState(false)
  const [dataFolderBusy, setDataFolderBusy] = useState(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const loadDataProtectionStatus = useCallback(async () => {
    if (typeof api.getDataProtectionStatus !== 'function') return
    try {
      const status = await api.getDataProtectionStatus()
      if (mountedRef.current) setDataStatus(status)
    } catch (error) {
      console.warn('读取数据保护状态失败:', error)
    }
  }, [])

  useEffect(() => {
    void loadDataProtectionStatus()
  }, [loadDataProtectionStatus])

  const handleBackupDatabaseNow = useCallback(async () => {
    if (dataBackupBusy) return
    const startedAt = Date.now()
    setDataBackupBusy(true)
    try {
      const record = await api.backupDatabaseNow()
      useOperationLogStore.getState().log('备份数据库', record.file_name, undefined, {
        fields: { file: record.file_name, sizeBytes: record.size_bytes },
        durationMs: Date.now() - startedAt,
      })
      toast.success('数据库备份已生成', {
        description: `${record.file_name} · ${formatBackupSize(record.size_bytes)}`,
        duration: 5000,
      })
      await loadDataProtectionStatus()
    } catch (error) {
      if (
        await handleUnknownWriteOutcome(error, {
          action: '备份数据库',
          resync: loadDataProtectionStatus,
        })
      ) {
        return
      }
      handleSettingsError(error, '备份数据库', '备份数据库失败')
    } finally {
      if (mountedRef.current) setDataBackupBusy(false)
    }
  }, [dataBackupBusy, loadDataProtectionStatus])

  const handleOpenBackupFolder = useCallback(async () => {
    if (dataFolderBusy) return
    setDataFolderBusy(true)
    try {
      await api.openDataBackupFolder()
    } catch (error) {
      handleSettingsError(error, '打开备份目录', '打开备份目录失败')
    } finally {
      if (mountedRef.current) setDataFolderBusy(false)
    }
  }, [dataFolderBusy])

  const latestDataBackup = dataStatus?.backups?.[0] ?? null

  return {
    dataStatus,
    latestDataBackup,
    dataBackupBusy,
    dataFolderBusy,
    handleBackupDatabaseNow,
    handleOpenBackupFolder,
  }
}
