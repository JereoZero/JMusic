import { invokeApi, invokeWriteApi } from './types'
import type { AutoMixMode } from '../../config/automix'

// 曲库工具 / 播放选项 / 系统集成相关命令。
// Tauri 命令参数在 JS 侧按 camelCase 传入。

export interface PlaybackSettings {
  gapless: boolean
  replay_gain_mode: 'off' | 'track' | 'album'
  output_device: string | null
  /** AutoMix 档位（仅 Pro 后端返回；标准版省略，前端按 off 处理） */
  automix_mode?: AutoMixMode
  /** 制作人模式开关（仅 Pro 后端返回；开启后随机热播按 BPM 锚点选曲） */
  producer_mode?: boolean
}

export interface SystemSettings {
  close_to_tray: boolean
  autostart: boolean
}

export interface AudioFormatCapabilities {
  supported_extensions: string[]
  pro_formats: boolean
}

/** 当前构建（标准版 / Pro）支持的音频扩展名及 Pro 能力标记 */
export async function getAudioFormatCapabilities(): Promise<AudioFormatCapabilities> {
  return invokeApi<AudioFormatCapabilities>('get_audio_format_capabilities')
}

export interface ProFormatSwitchItem {
  format: string
  enabled: boolean
}

export interface ProFormatSwitchesResponse {
  pro_formats: boolean
  switches: ProFormatSwitchItem[]
}

/** 读取 Pro 扩展格式运行时开关（标准版返回 pro_formats=false 与空列表） */
export async function getProFormatSwitches(): Promise<ProFormatSwitchesResponse> {
  return invokeApi<ProFormatSwitchesResponse>('get_pro_format_switches')
}

/** 修改单个 Pro 扩展格式开关；后端持久化成功后返回完整开关状态 */
export async function setProFormatSwitch(
  formatId: string,
  enabled: boolean
): Promise<ProFormatSwitchesResponse> {
  return invokeWriteApi<ProFormatSwitchesResponse>('set_pro_format_switch', { formatId, enabled })
}

export interface OutputDeviceInfo {
  id: string
  name: string
  is_default: boolean
}

export interface MissingSong {
  path: string
  title: string
  artist: string
  album: string
  duration: number
}

export interface RelocatedSong {
  old_path: string
  new_path: string
}

export interface SkippedSong {
  old_path: string
  reason: string
}

export interface RelocateReport {
  relocated: RelocatedSong[]
  skipped: SkippedSong[]
}

export interface RestoreStats {
  total_songs: number
  matched_songs: number
  unmatched: string[]
  liked: number
  hidden: number
  unhidden_overrides: number
  playlists: number
  playlist_songs: number
  play_counts: number
  play_history: number
}

export interface BackupSecondaryFolder {
  name: string
  target: string
}

export interface BackupRestorePreview {
  file_path: string
  app_version: string
  exported_at: string
  music_folder: string
  secondary_folders: BackupSecondaryFolder[]
  total_songs: number
  playlist_count: number
  liked_count: number
  current_primary_music_folder: string
  current_secondary_folders: BackupSecondaryFolder[]
}

export interface DataBackupRecord {
  file_name: string
  path: string
  created_at: string
  size_bytes: number
  is_auto: boolean
}

export interface DataProtectionStatus {
  backup_dir: string
  auto_backup_enabled: boolean
  keep_count: number
  backups: DataBackupRecord[]
  last_run_app_version: string | null
  current_app_version: string
}

export interface MediaInfoPayload {
  title: string
  artist: string
  album: string
  duration: number | null
  position: number
  is_playing: boolean
  /** 当前专辑封面 base64（macOS 系统「正在播放」小组件直接显示专辑图） */
  artwork_base64?: string | null
}

// 原生文件 / 文件夹对话框需要用户操作时间，给足超时
const DIALOG_TIMEOUT_MS = 10 * 60 * 1000
const LONG_TASK_TIMEOUT_MS = 5 * 60 * 1000

// ==================== 外部文件 ====================

export async function playExternalFile(path: string, operationId?: number): Promise<void> {
  await invokeWriteApi<void>(
    'play_external_file',
    operationId === undefined ? { path } : { path, operationId }
  )
}

export async function takePendingOpenFiles(): Promise<string[]> {
  return invokeApi<string[]>('take_pending_open_files')
}

// ==================== 曲库备份 / 恢复 / 缺失歌曲 / 文件夹监听 ====================

export async function getDataProtectionStatus(): Promise<DataProtectionStatus> {
  return invokeApi<DataProtectionStatus>('get_data_protection_status')
}

export async function backupDatabaseNow(): Promise<DataBackupRecord> {
  return invokeWriteApi<DataBackupRecord>('backup_database_now', undefined, LONG_TASK_TIMEOUT_MS)
}

export async function openDataBackupFolder(): Promise<string> {
  return invokeWriteApi<string>('open_data_backup_folder')
}

/** 在系统默认浏览器中打开外部链接（仅允许 http/https） */
export async function openExternalUrl(url: string): Promise<void> {
  await invokeWriteApi<void>('open_external_url', { url })
}

export async function exportLibraryBackup(): Promise<string | null> {
  return invokeWriteApi<string | null>('export_library_backup', undefined, DIALOG_TIMEOUT_MS)
}

export async function importLibraryBackup(): Promise<RestoreStats | null> {
  return invokeWriteApi<RestoreStats | null>(
    'import_library_backup',
    undefined,
    LONG_TASK_TIMEOUT_MS
  )
}

/** 选择备份文件并返回预览（只读取，不修改曲库） */
export async function pickLibraryBackupFile(): Promise<BackupRestorePreview | null> {
  return invokeApi<BackupRestorePreview | null>(
    'pick_library_backup_file',
    undefined,
    DIALOG_TIMEOUT_MS
  )
}

/**
 * 按用户手动指定的主文件夹 + 各副文件夹新位置恢复备份（支持 Windows ↔ macOS）。
 * secondaryFolders 中 target 为空表示跳过该副文件夹（对应歌曲将无法匹配）。
 */
export async function restoreLibraryBackupFromFile(
  filePath: string,
  primaryFolder: string,
  secondaryFolders: BackupSecondaryFolder[]
): Promise<RestoreStats> {
  return invokeWriteApi<RestoreStats>(
    'restore_library_backup_from_file',
    { filePath, primaryFolder, secondaryFolders },
    LONG_TASK_TIMEOUT_MS
  )
}

export async function getMissingSongs(): Promise<MissingSong[]> {
  return invokeApi<MissingSong[]>('get_missing_songs')
}

export async function pickRelocationFolder(): Promise<string | null> {
  return invokeApi<string | null>('pick_relocation_folder', undefined, DIALOG_TIMEOUT_MS)
}

export async function relocateMissingSongs(newRoot: string): Promise<RelocateReport> {
  return invokeWriteApi<RelocateReport>('relocate_missing_songs', { newRoot }, LONG_TASK_TIMEOUT_MS)
}

export async function getFolderWatchEnabled(): Promise<boolean> {
  return invokeApi<boolean>('get_folder_watch_enabled')
}

export async function setFolderWatchEnabled(enabled: boolean): Promise<void> {
  await invokeWriteApi<void>('set_folder_watch_enabled', { enabled })
}

// ==================== 播放选项 ====================

export async function getPlaybackSettings(): Promise<PlaybackSettings> {
  return invokeApi<PlaybackSettings>('get_playback_settings')
}

export async function setPlaybackOptions(
  gapless: boolean,
  replayGainMode: 'off' | 'track' | 'album'
): Promise<void> {
  await invokeWriteApi<void>('set_playback_options', { gapless, replayGainMode })
}

export async function listOutputDevices(): Promise<OutputDeviceInfo[]> {
  return invokeApi<OutputDeviceInfo[]>('list_output_devices', undefined, 30_000)
}

export async function setOutputDevice(deviceId: string | null): Promise<void> {
  await invokeWriteApi<void>('set_output_device', { deviceId })
}

export async function prepareNextSong(path: string | null, seq: number): Promise<void> {
  await invokeWriteApi<void>('prepare_next_song', { path, seq })
}

// ==================== 系统媒体控制 / 托盘 / 自启 ====================

export async function updateMediaControls(info: MediaInfoPayload): Promise<void> {
  await invokeWriteApi<void>('update_media_controls', { info })
}

export async function clearMediaControls(): Promise<void> {
  await invokeWriteApi<void>('clear_media_controls')
}

/** 同步托盘 / Dock 菜单的「正在播放」歌名；空字符串表示未在播放 */
export async function setNowPlayingTitle(title: string): Promise<void> {
  await invokeWriteApi<void>('set_now_playing_title', { title })
}

export async function getSystemSettings(): Promise<SystemSettings> {
  return invokeApi<SystemSettings>('get_system_settings')
}

export async function setCloseToTray(enabled: boolean): Promise<void> {
  await invokeWriteApi<void>('set_close_to_tray', { enabled })
}

export async function setAutostart(enabled: boolean): Promise<boolean> {
  return invokeWriteApi<boolean>('set_autostart', { enabled })
}
