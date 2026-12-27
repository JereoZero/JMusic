import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as api from '../api/modules'
import type { LibraryPromptItem } from '../config/libraryPrompts'
import { buildLibraryPromptItems } from '../config/libraryPrompts'
import { translateUiText } from '../i18n/translations'
import { useUpdateCheck, useScanProgress } from '.'
import { useSettingsPlayback } from './useSettingsPlayback'
import { useSettingsSystem } from './useSettingsSystem'
import { useSettingsDataProtection } from './useSettingsDataProtection'
import { confirmDialog } from '../stores/dialogStore'
import { useLanguageStore, getLanguage } from '../stores/languageStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { useOperationLogStore } from '../stores/operationLogStore'
import { copyTextToClipboard } from '../utils/clipboard'
import { resetPlayHistoryCache } from '../utils/playHistoryCache'
import { migrateLyricOffsets } from './useLyricOffset'
import { handleError } from '../utils/errorHandler'
import { handleUnknownWriteOutcome } from '../utils/writeOutcome'
import { handleSettingsError } from '../components/settings/settingsError'
import { handleFileExportUnknownOutcome } from '../components/settings/fileWriteOutcome'
import { toast } from 'sonner'
import type { SettingsGeneralTabProps } from '../components/settings/SettingsGeneralTab'

export function useSettingsGeneral() {
  const [loading, setLoading] = useState(false)
  const language = useLanguageStore((s) => s.language)
  const setLanguage = useLanguageStore((s) => s.setLanguage)

  const [copiedLibraryPromptId, setCopiedLibraryPromptId] = useState<
    LibraryPromptItem['id'] | null
  >(null)
  const [musicFolder, setMusicFolder] = useState<string>('')
  // 以「链接名（name）+ 目标（target）」整体跟踪副文件夹：链接名才是删除时的唯一标识，
  // 两个副文件夹指向同一目标时按 target 查找会删错条目
  const [secondaryFolders, setSecondaryFolders] = useState<Array<{ name: string; target: string }>>(
    []
  )
  const libraryPromptItems = useMemo(
    () =>
      buildLibraryPromptItems({
        primaryFolder: musicFolder,
        secondaryFolders,
      }),
    [musicFolder, secondaryFolders]
  )

  // 域 hook：播放选项 / 系统集成 / 数据保护
  const {
    gaplessEnabled,
    replayGainMode,
    automixMode,
    outputDevice,
    outputDevices,
    playbackBusy,
    handleToggleGapless,
    handleChangeReplayGain,
    handleChangeAutoMix,
    handleChangeOutputDevice,
    handleRefreshOutputDevices,
  } = useSettingsPlayback()
  const {
    closeToTray,
    autostart,
    systemBusy,
    folderWatch,
    handleToggleCloseToTray,
    handleToggleAutostart,
    handleToggleFolderWatch,
  } = useSettingsSystem()
  const {
    dataStatus,
    latestDataBackup,
    dataBackupBusy,
    dataFolderBusy,
    handleBackupDatabaseNow,
    handleOpenBackupFolder,
  } = useSettingsDataProtection()
  const [backupBusy, setBackupBusy] = useState(false)
  const [cancellingScan, setCancellingScan] = useState(false)
  const [backupPreview, setBackupPreview] = useState<api.BackupRestorePreview | null>(null)
  const [restorePrimary, setRestorePrimary] = useState('')
  const [restoreSecondaries, setRestoreSecondaries] = useState<
    Array<{ name: string; oldTarget: string; target: string }>
  >([])
  const [missingSongs, setMissingSongs] = useState<api.MissingSong[] | null>(null)
  const [missingBusy, setMissingBusy] = useState(false)
  const fetchSongs = useLibraryStore((s) => s.fetchSongs)
  const fetchSongsAfterScan = useLibraryStore((s) => s.fetchSongsAfterScan)
  const fetchLikedPaths = useLibraryStore((s) => s.fetchLikedPaths)
  const fetchHiddenPaths = useLibraryStore((s) => s.fetchHiddenPaths)
  const fetchPlayCounts = useLibraryStore((s) => s.fetchPlayCounts)
  const clearOperationLogs = useOperationLogStore((s) => s.clear)
  const {
    updateInfo,
    isChecking,
    error: updateError,
    checkUpdate,
    clearUpdateInfo,
  } = useUpdateCheck()
  const { progressText, percent, reset: resetScanProgress } = useScanProgress()
  // unmount 守卫：async handler 在 await 完成后若组件已卸载，跳过 setState/reset
  // React 18+ 虽不再打印 warning，但显式守卫可避免无意义的渲染与 store 操作
  const mountedRef = useRef(true)
  useEffect(() => {
    // StrictMode 开发环境会模拟一次卸载再重新挂载，这里重新置 true，
    // 否则后续异步 handler 的 mountedRef 守卫会一直为 false
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // 打开设置页时自动检查一次更新（命中 5 分钟缓存则不重复请求；失败不打扰）
  useEffect(() => {
    void checkUpdate()
  }, [checkUpdate])

  // 统一的 async handler 收尾：unmount 后无操作
  const finishLoading = useCallback(
    (resetScan: boolean = false) => {
      if (!mountedRef.current) return
      setLoading(false)
      if (resetScan) resetScanProgress()
    },
    [resetScanProgress]
  )

  useEffect(() => {
    let cancelled = false
    const loadSettings = async () => {
      try {
        const [primaryFolder, secondary] = await Promise.all([
          api.getPrimaryMusicFolder(),
          api.getSecondaryFolders(),
        ])
        if (cancelled) return
        setMusicFolder(primaryFolder)
        setSecondaryFolders(secondary)
      } catch (error) {
        if (cancelled) return
        handleError(error, '加载设置')
      }
    }
    loadSettings()
    return () => {
      cancelled = true
    }
  }, [])

  const handleCopyLibraryPrompt = async (item: LibraryPromptItem) => {
    const ok = await copyTextToClipboard(item.prompt)
    if (ok) {
      setCopiedLibraryPromptId(item.id)
      toast.success(`${item.title}提示词已复制到剪贴板`)
    } else {
      toast.error('复制失败')
    }
  }
  const handleClearPlayHistory = async () => {
    if (
      !(await confirmDialog({
        title: '清空播放历史？',
        description: '播放历史与播放次数都会被清零，此操作不可恢复。',
        variant: 'danger',
        confirmText: '清空',
      }))
    )
      return
    setLoading(true)
    try {
      await api.clearPlayHistory()
      resetPlayHistoryCache()
      // 清空历史会同时清掉 play_counts，前端次数同步归零，避免本地列表残留旧次数
      await fetchPlayCounts()
      useOperationLogStore.getState().log('清空播放历史', undefined)
      toast.success('已清空播放历史')
    } catch (error) {
      handleSettingsError(error, '清空历史', '清空失败')
    } finally {
      finishLoading()
    }
  }

  /** 格式化扫描结果消息：显示发现/入库数、跳过未变数与失败数 */
  const formatScanMessage = (
    prefix: string,
    result: {
      normal: number
      encrypted: number
      skipped?: number
      save_failed?: number
      metadata_errors?: number
    }
  ) => {
    const total = result.normal + result.encrypted
    const skipped = result.skipped || 0
    if (getLanguage() === 'en') {
      const enPrefix = translateUiText(prefix)
      const parts =
        skipped > 0
          ? [`Found ${total} songs`, `Skipped ${skipped} unchanged`]
          : [`Found ${total} songs`]
      if (result.save_failed) parts.push(`${result.save_failed} failed to save`)
      if (result.metadata_errors) parts.push(`${result.metadata_errors} metadata errors`)
      return `${enPrefix}${parts.join(', ')}`
    }
    const parts =
      skipped > 0 ? [`发现 ${total} 首`, `跳过 ${skipped} 首未变`] : [`发现 ${total} 首`]
    if (result.save_failed) parts.push(`${result.save_failed} 首写库失败`)
    if (result.metadata_errors) parts.push(`${result.metadata_errors} 首元数据异常`)
    return `${prefix}${parts.join('，')}`
  }

  // ==================== 播放选项 / 系统集成 / 曲库维护 ====================

  const refreshLibraryAfterRestore = async () => {
    resetPlayHistoryCache()
    await Promise.all([
      fetchSongsAfterScan(),
      fetchLikedPaths(),
      fetchHiddenPaths(),
      fetchPlayCounts(),
      usePlaylistStore.getState().fetchPlaylists({ force: true }),
    ])
  }

  const handleExportBackup = async () => {
    const startedAt = Date.now()
    setBackupBusy(true)
    try {
      const path = await api.exportLibraryBackup()
      if (path) {
        useOperationLogStore.getState().log('导出曲库备份', path, undefined, {
          fields: { path },
          durationMs: Date.now() - startedAt,
        })
        toast.success('曲库备份已导出', { description: path, duration: 6000 })
      }
    } catch (error) {
      if (
        handleFileExportUnknownOutcome(
          error,
          '导出曲库备份',
          '请检查所选保存位置是否已生成备份文件'
        )
      ) {
        return
      }
      handleSettingsError(error, '导出曲库备份', '导出备份失败')
    } finally {
      setBackupBusy(false)
    }
  }

  const normalizeFolderForCompare = (value: string) =>
    value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

  /** 选择备份文件后先展示预览，让用户手动指定新机器上的主 / 副文件夹 */
  const handlePickBackup = async () => {
    setBackupBusy(true)
    try {
      const preview = await api.pickLibraryBackupFile()
      if (!preview) return
      setBackupPreview(preview)
      setRestorePrimary(preview.current_primary_music_folder || preview.music_folder || '')
      setRestoreSecondaries(
        preview.secondary_folders.map((folder) => {
          const current = preview.current_secondary_folders.find(
            (item) =>
              item.name === folder.name ||
              (folder.target &&
                normalizeFolderForCompare(item.target) === normalizeFolderForCompare(folder.target))
          )
          return {
            name: folder.name,
            oldTarget: folder.target,
            target: current?.target ?? '',
          }
        })
      )
    } catch (error) {
      handleSettingsError(error, '选择备份文件', '读取备份失败')
    } finally {
      setBackupBusy(false)
    }
  }

  const handlePickRestorePrimary = async () => {
    try {
      const picked = await api.selectFolder()
      if (picked) setRestorePrimary(picked)
    } catch (error) {
      handleSettingsError(error, '选择恢复主文件夹', '选择主文件夹失败')
    }
  }

  const handlePickRestoreSecondary = async (index: number) => {
    try {
      const picked = await api.selectFolder()
      if (picked) {
        setRestoreSecondaries((prev) =>
          prev.map((item, i) => (i === index ? { ...item, target: picked } : item))
        )
      }
    } catch (error) {
      handleSettingsError(error, '选择恢复副文件夹', '选择副文件夹失败')
    }
  }

  const closeBackupPreview = () => {
    setBackupPreview(null)
    setRestoreSecondaries([])
  }

  const handleConfirmRestore = async () => {
    if (!backupPreview) return
    if (!restorePrimary.trim()) {
      toast.error('请先选择新的主文件夹')
      return
    }
    const skipped = restoreSecondaries.filter((item) => !item.target.trim())
    const skippedHint =
      skipped.length > 0
        ? `\n未选择新位置的副文件夹（${skipped.map((item) => item.name).join('、')}）里的歌曲将无法匹配。`
        : ''
    if (
      !(await confirmDialog({
        title: '开始恢复曲库数据？',
        description:
          '将覆盖当前歌单、喜欢、隐藏、播放次数与播放历史等数据；歌曲文件本身不会被修改。' +
          skippedHint +
          '\n恢复时会先扫描所选文件夹，再按相对路径重新关联歌曲。',
        variant: 'danger',
        confirmText: '开始恢复',
      }))
    ) {
      return
    }
    const startedAt = Date.now()
    setBackupBusy(true)
    try {
      const stats = await api.restoreLibraryBackupFromFile(
        backupPreview.file_path,
        restorePrimary.trim(),
        restoreSecondaries.map((item) => ({ name: item.name, target: item.target.trim() }))
      )
      await refreshLibraryAfterRestore()
      useOperationLogStore
        .getState()
        .log('恢复曲库备份', `匹配 ${stats.matched_songs}/${stats.total_songs} 首`, undefined, {
          fields: {
            file: backupPreview.file_path,
            primary: restorePrimary.trim(),
            secondaryCount: restoreSecondaries.length,
            matched: stats.matched_songs,
            total: stats.total_songs,
            unmatched: stats.unmatched.length,
            playlists: stats.playlists,
            liked: stats.liked,
            playHistory: stats.play_history,
          },
          durationMs: Date.now() - startedAt,
        })
      setMusicFolder(restorePrimary.trim())
      try {
        setSecondaryFolders(await api.getSecondaryFolders())
      } catch {
        // 刷新副文件夹列表失败不影响恢复结果
      }
      closeBackupPreview()
      const unmatchedHint = stats.unmatched.length > 0 ? `，${stats.unmatched.length} 首未匹配` : ''
      toast.success(
        `已恢复曲库数据：匹配 ${stats.matched_songs}/${stats.total_songs} 首${unmatchedHint}`,
        {
          description: `歌单 ${stats.playlists} 个 · 喜欢 ${stats.liked} 首 · 历史 ${stats.play_history} 条`,
          duration: 7000,
        }
      )
    } catch (error) {
      if (
        await handleUnknownWriteOutcome(error, {
          action: '恢复曲库备份',
          resync: refreshLibraryAfterRestore,
        })
      ) {
        return
      }
      useOperationLogStore
        .getState()
        .log(
          '恢复曲库备份失败',
          backupPreview.file_path,
          error instanceof Error ? error.message : String(error),
          { fields: { file: backupPreview.file_path } }
        )
      handleSettingsError(error, '恢复曲库备份', '恢复备份失败')
    } finally {
      setBackupBusy(false)
    }
  }

  const isScanCancelledError = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error ?? '')
    return /scan cancelled|扫描已取消/i.test(message)
  }

  const handleCancelScan = async () => {
    if (cancellingScan) return
    setCancellingScan(true)
    try {
      await api.cancelScan()
      useOperationLogStore.getState().log('取消扫描', musicFolder)
    } catch (error) {
      setCancellingScan(false)
      handleError(error, '取消扫描')
    }
  }

  const handleScanFailure = async (error: unknown, action: string, fallback = '扫描失败') => {
    if (isScanCancelledError(error)) {
      useOperationLogStore.getState().log('取消扫描', action, undefined, {
        fields: { action },
      })
      toast('已取消扫描')
      resetScanProgress()
      await fetchSongsAfterScan()
      return
    }
    if (
      await handleUnknownWriteOutcome(error, {
        action,
        resync: refreshLibraryAfterRestore,
      })
    ) {
      resetScanProgress()
      return
    }
    useOperationLogStore
      .getState()
      .log(`${action}失败`, undefined, error instanceof Error ? error.message : String(error), {
        fields: { action },
      })
    handleSettingsError(error, action, fallback)
  }

  const handleCheckMissingSongs = async () => {
    setMissingBusy(true)
    try {
      const list = await api.getMissingSongs()
      setMissingSongs(list)
      if (list.length === 0) {
        toast.success('曲库检查完成：没有缺失的歌曲文件')
      } else {
        toast.warning(`发现 ${list.length} 首缺失歌曲，可选择新位置重新定位`)
      }
    } catch (error) {
      handleSettingsError(error, '检查缺失歌曲', '检查缺失歌曲失败')
    } finally {
      setMissingBusy(false)
    }
  }

  const handleRelocateMissingSongs = async () => {
    if (missingBusy) return
    try {
      setMissingBusy(true)
      const folder = await api.pickRelocationFolder()
      if (!folder) return
      const startedAt = Date.now()
      const report = await api.relocateMissingSongs(folder)
      // 先迁移旧路径的歌词偏移，再刷新曲库；否则 App 的 prune 会先把旧路径记录清理掉
      migrateLyricOffsets(report.relocated)
      await refreshLibraryAfterRestore()
      const remaining = await api.getMissingSongs()
      setMissingSongs(remaining)
      useOperationLogStore
        .getState()
        .log(
          '重新定位缺失歌曲',
          `已定位 ${report.relocated.length} 首，仍未找到 ${remaining.length} 首`,
          undefined,
          {
            fields: {
              folder,
              relocated: report.relocated.length,
              skipped: report.skipped.length,
              remaining: remaining.length,
            },
            durationMs: Date.now() - startedAt,
          }
        )
      if (report.relocated.length === 0 && report.skipped.length === 0) {
        toast.info('没有需要重新定位的缺失歌曲')
      } else {
        toast.success(`已重新定位 ${report.relocated.length} 首歌曲`, {
          description:
            report.skipped.length > 0
              ? `${report.skipped.length} 首未匹配（${report.skipped[0].reason}）`
              : folder,
          duration: 7000,
        })
      }
    } catch (error) {
      if (
        await handleUnknownWriteOutcome(error, {
          action: '重新定位缺失歌曲',
          resync: async () => {
            await refreshLibraryAfterRestore()
            try {
              setMissingSongs(await api.getMissingSongs())
            } catch {
              // 重新同步后读取缺失列表失败不覆盖核心结果提示
            }
          },
        })
      ) {
        return
      }
      handleSettingsError(error, '重新定位缺失歌曲', '重新定位缺失歌曲失败')
    } finally {
      setMissingBusy(false)
    }
  }

  const handleClearAllData = async () => {
    if (
      !(await confirmDialog({
        title: '清除全部历史数据？',
        description: '这将清空播放历史、喜欢列表、隐藏列表、操作日志。\n此操作不可恢复！',
        variant: 'danger',
        confirmText: '清除全部',
      }))
    )
      return
    setLoading(true)
    try {
      await api.clearPlayHistory()
      resetPlayHistoryCache()
      await api.clearLikedSongs()
      await api.clearHiddenSongs()
      clearOperationLogs()
      await fetchLikedPaths()
      await fetchHiddenPaths()
      await fetchPlayCounts()
      await fetchSongs()
      const startedAt = Date.now()
      const result = await api.scanFolder(musicFolder)
      useOperationLogStore
        .getState()
        .log('清除全部历史数据', formatScanMessage('重新扫描：', result), undefined, {
          fields: {
            folder: musicFolder,
            normal: result.normal,
            encrypted: result.encrypted,
            skipped: result.skipped ?? 0,
            saveFailed: result.save_failed ?? 0,
            metadataErrors: result.metadata_errors ?? 0,
          },
          durationMs: Date.now() - startedAt,
        })
      toast.success(formatScanMessage('已清除全部历史数据，重新扫描', result))
      await fetchSongsAfterScan()
    } catch (error) {
      await handleScanFailure(error, '清除全部数据', '清除失败')
    } finally {
      finishLoading(true)
      setCancellingScan(false)
    }
  }

  const handleClearHiddenSongs = async () => {
    if (!(await confirmDialog({ title: '清空隐藏列表？', variant: 'danger', confirmText: '清空' })))
      return
    setLoading(true)
    try {
      const count = await api.clearHiddenSongs()
      useOperationLogStore.getState().log('清空隐藏列表', `${count} 首`, undefined, {
        fields: { count },
      })
      toast.success(`已清空 ${count} 首隐藏歌曲`)
      await fetchHiddenPaths()
      await fetchSongs()
    } catch (error) {
      handleSettingsError(error, '清空隐藏列表', '清空失败')
    } finally {
      finishLoading()
    }
  }

  const handleSelectPrimaryFolder = async () => {
    setLoading(true)
    try {
      const selected = await api.selectFolder()
      if (selected && selected !== musicFolder) {
        // 换音乐文件夹会清掉旧目录的曲库记录（否则那些歌会留在列表中但所有操作
        // 都被「路径越权」拒绝，成为点不动的幽灵条目）。清理由后端 set_setting 完成，
        // 需要让用户事先知情，因为喜欢/播放历史会一并删除且不可恢复。
        const confirmed = await confirmDialog({
          title: '更换音乐文件夹？',
          description:
            '旧文件夹的歌曲记录将被移出曲库，其「喜欢」与「播放历史」会一并删除，此操作不可恢复。',
          variant: 'danger',
          confirmText: '更换',
        })
        if (!confirmed) return

        setMusicFolder(selected)
        const startedAt = Date.now()
        await api.setSetting('music_folder', selected)
        const result = await api.scanFolder(selected)
        useOperationLogStore.getState().log('更换音乐文件夹', selected, undefined, {
          fields: {
            folder: selected,
            normal: result.normal,
            encrypted: result.encrypted,
            skipped: result.skipped ?? 0,
          },
          durationMs: Date.now() - startedAt,
        })
        toast.success(formatScanMessage('主文件夹已更新，', result))
        await fetchSongsAfterScan()
      }
    } catch (error) {
      await handleScanFailure(error, '选择主文件夹', '选择文件夹失败')
    } finally {
      finishLoading(true)
      setCancellingScan(false)
    }
  }

  const handleAddSecondaryFolder = async () => {
    setLoading(true)
    try {
      const selected = await api.selectFolders()
      if (selected.length > 0) {
        // 与拖入导入共用同一导入链路：批量建副文件夹、父子重叠去重，且只扫描新增范围
        const result = await api.importDroppedPaths(selected)
        // 重新拉取完整链接列表，拿到后端生成的真实链接名（重名时会加 _1 后缀）
        setSecondaryFolders(await api.getSecondaryFolders())
        const added = result.added_secondary_folders.length
        useOperationLogStore
          .getState()
          .log(
            '添加副文件夹',
            `新增 ${added} 个，忽略 ${result.ignored_paths.length} 项`,
            undefined,
            {
              fields: {
                selected: selected.length,
                added,
                ignored: result.ignored_paths.length,
                normal: result.summary.normal,
                encrypted: result.summary.encrypted,
              },
            }
          )
        if (added > 0) {
          toast.success(`已添加 ${added} 个副文件夹`)
        } else {
          toast('所选文件夹已在曲库内或与现有副文件夹重叠')
        }
        if (result.ignored_paths.length > 0) {
          toast(`已忽略 ${result.ignored_paths.length} 项`)
        }
        await fetchSongsAfterScan()
      }
    } catch (error) {
      await handleScanFailure(error, '选择二级文件夹', '选择文件夹失败')
    } finally {
      finishLoading(true)
      setCancellingScan(false)
    }
  }

  const handleRemoveSecondaryFolder = async (index: number) => {
    if (
      !(await confirmDialog({
        title: '删除这个副文件夹？',
        description: '歌曲会从列表中移除，但不会删除文件。',
        variant: 'danger',
        confirmText: '删除',
      }))
    )
      return
    setLoading(true)
    try {
      const folderToRemove = secondaryFolders[index]
      if (!folderToRemove) {
        toast.error('未找到指定的副文件夹')
        return
      }
      // 按链接名（相对主目录的组件路径）删除，唯一且支持深层链接
      const startedAt = Date.now()
      await api.removeSecondaryFolder(folderToRemove.name)
      setSecondaryFolders((prev) => prev.filter((_, i) => i !== index))
      const result = await api.scanFolder(musicFolder)
      useOperationLogStore
        .getState()
        .log('删除副文件夹', `${folderToRemove.name}（${folderToRemove.target}）`, undefined, {
          fields: {
            name: folderToRemove.name,
            target: folderToRemove.target,
            normal: result.normal,
            encrypted: result.encrypted,
            skipped: result.skipped ?? 0,
          },
          durationMs: Date.now() - startedAt,
        })
      toast.success(formatScanMessage('已删除副文件夹，扫描完成！', result))
      await fetchSongsAfterScan()
    } catch (error) {
      await handleScanFailure(error, '删除副文件夹', '删除失败')
    } finally {
      finishLoading(true)
      setCancellingScan(false)
    }
  }

  const handleRescan = async () => {
    setLoading(true)
    try {
      const startedAt = Date.now()
      const result = await api.scanFolder(musicFolder)
      useOperationLogStore
        .getState()
        .log('重新扫描曲库', formatScanMessage('扫描完成：', result), undefined, {
          fields: {
            folder: musicFolder,
            normal: result.normal,
            encrypted: result.encrypted,
            skipped: result.skipped ?? 0,
            saveFailed: result.save_failed ?? 0,
            metadataErrors: result.metadata_errors ?? 0,
          },
          durationMs: Date.now() - startedAt,
        })
      toast.success(formatScanMessage('扫描完成！', result))
      await fetchSongsAfterScan()
    } catch (error) {
      await handleScanFailure(error, '重新扫描')
    } finally {
      finishLoading(true)
      setCancellingScan(false)
    }
  }

  const tabProps: Omit<SettingsGeneralTabProps, 'primaryColor' | 'onShowShortcuts'> = {
    musicFolder,
    secondaryFolders,
    loading,
    progressText,
    percent,
    cancellingScan,
    libraryPromptItems,
    copiedLibraryPromptId,
    language,
    gaplessEnabled,
    playbackBusy,
    replayGainMode,
    automixMode,
    outputDevice,
    outputDevices,
    closeToTray,
    autostart,
    systemBusy,
    folderWatch,
    backupBusy,
    backupPreview,
    restorePrimary,
    restoreSecondaries,
    missingSongs,
    missingBusy,
    dataStatus,
    latestDataBackup,
    dataBackupBusy,
    dataFolderBusy,
    updateInfo,
    isChecking,
    updateError,
    checkUpdate,
    clearUpdateInfo,
    setLanguage,
    handleRemoveSecondaryFolder,
    handleSelectPrimaryFolder,
    handleAddSecondaryFolder,
    handleRescan,
    handleCancelScan,
    handleCopyLibraryPrompt,
    handleToggleGapless,
    handleChangeReplayGain,
    handleChangeAutoMix,
    handleChangeOutputDevice,
    handleRefreshOutputDevices,
    handleToggleCloseToTray,
    handleToggleAutostart,
    handleToggleFolderWatch,
    handleExportBackup,
    handlePickBackup,
    closeBackupPreview,
    handlePickRestorePrimary,
    handlePickRestoreSecondary,
    handleConfirmRestore,
    handleRelocateMissingSongs,
    handleCheckMissingSongs,
    handleClearPlayHistory,
    handleClearHiddenSongs,
    handleBackupDatabaseNow,
    handleOpenBackupFolder,
  }

  return {
    tabProps,
    loading,
    setLoading,
    finishLoading,
    handleClearAllData,
    handleClearPlayHistory,
  }
}
