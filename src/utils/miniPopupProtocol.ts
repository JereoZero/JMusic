import type { Song } from '../types'
import type { MiniContextMenuVariant } from './miniContextMenuShared'

/** Windows mini 右键菜单 / 加入歌单弹出窗口的窗口标签 */
export const MINI_POPUP_LABEL = 'mini-popup'
/** 弹出窗口加载的前端入口（main.tsx 根据该查询参数渲染 MiniPopupView） */
export const MINI_POPUP_URL = '/?miniPopup=1'
/** 常驻弹窗完成前端监听注册后向主窗口发送的就绪事件（用于避免首条更新事件丢失） */
export const MINI_POPUP_READY_EVENT = 'mini-popup-ready'
/** 主窗口每次右键时把最新 payload 发给常驻弹窗的事件名 */
export const MINI_POPUP_UPDATE_EVENT = 'mini-popup-update'
/** 弹窗把用户动作发回主窗口的事件名 */
export const MINI_POPUP_ACTION_EVENT = 'mini-popup-action'
export const MINI_POPUP_WIDTH = 208
export const MINI_POPUP_PLAYLIST_WIDTH = 280
/** Aura 二级子菜单宽度：歌单列表 / 设置单项；面板内边距与主菜单一致 */
export const MINI_POPUP_SUBMENU_WIDTH = 224
export const MINI_POPUP_SETTINGS_SUBMENU_WIDTH = 172
export const MINI_POPUP_SUBMENU_PADDING = 6
/** 二级菜单贴住主菜单：与主面板边缘重叠 2px，视觉上不悬空 */
export const MINI_POPUP_SUBMENU_OVERLAP = 2
/** 透明弹窗四周留给阴影的透明边距（逻辑像素）：24px 足以容纳面板 48px 模糊 / -16px 扩散的外投影，避免投影被窗口边界裁出硬边 */
export const MINI_POPUP_SHADOW_PAD = 24

export interface MiniPopupMenuOptions {
  /** 点击处的 mini 窗口内坐标：用于把弹窗锚定在鼠标附近 */
  x: number
  y: number
  /** 「返回主界面」动作（mini 模式下退出回正常主界面） */
  onBackToMain?: () => void
  /** mini 窗口提供的「最小化」动作（Windows / macOS） */
  onMinimize?: () => void
  /** 菜单版本：标准 / 精简 */
  variant?: MiniContextMenuVariant
  /** 菜单底部版本信息（由调用方注入） */
  versionLabel?: string
}

export interface MiniPopupPayload {
  song: Song | null
  variant: MiniContextMenuVariant
  /** 菜单底部版本信息（精简菜单传入后展示） */
  versionLabel?: string
  /** 当前歌曲是否已在「我喜欢」收藏中（Aura 下用于第一歌单的勾选/已加入状态） */
  liked: boolean
  canMinimize: boolean
  canBackToMain: boolean
  lyricsOpen: boolean
  queueOpen: boolean
  primaryColor: string
  /** 与主界面右键菜单同源的表面色 / 上抬表面色 / 发丝边，弹窗通过 CSS 变量复用同一套视觉 */
  surfaceColor: string
  surfaceRaised: string
  hairlineColor: string
  /** 鼠标在屏幕上的逻辑坐标（弹窗据此贴边并避开屏幕边缘） */
  anchorX: number
  anchorY: number
  /** 右键发生时所在显示器的工作区（逻辑像素）；弹窗直接用这份数据贴边，省去每次弹窗内的 currentMonitor IPC */
  workArea: {
    x: number
    y: number
    width: number
    height: number
  } | null
}

export type MiniPopupAction =
  | { type: 'toggle-lyrics' }
  | { type: 'toggle-queue' }
  | { type: 'minimize' }
  | { type: 'back-to-main' }
  | { type: 'add-liked'; path: string }
  | { type: 'add-to-playlist'; path: string; playlistId: string; playlistName: string }
  | { type: 'create-playlist-and-add'; path: string; name: string }
  | { type: 'switch-playlist'; kind: 'liked' | 'local' }
  | { type: 'switch-playlist'; kind: 'playlist'; playlistId: string; playlistName: string }
  | { type: 'new-playlist'; path: string }
  | { type: 'select-folder' }
