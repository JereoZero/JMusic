import type { Song } from '../types'

/** Windows mini 右键菜单 / 加入歌单弹出窗口的窗口标签 */
export const MINI_POPUP_LABEL = 'mini-popup'
/** 弹出窗口加载的前端入口（main.tsx 根据该查询参数渲染 MiniPopupView） */
export const MINI_POPUP_URL = '/?miniPopup=1'
/** 主窗口在创建弹窗前写入，弹窗读取的初始数据（localStorage 同源共享） */
export const MINI_POPUP_STORAGE_KEY = 'jlocal:mini-popup-payload'
/** 弹窗把用户动作发回主窗口的事件名 */
export const MINI_POPUP_ACTION_EVENT = 'mini-popup-action'
export const MINI_POPUP_WIDTH = 208
export const MINI_POPUP_PLAYLIST_WIDTH = 280
/** 透明弹窗四周留给阴影的透明边距（逻辑像素）：24px 足以容纳面板 48px 模糊 / -16px 扩散的外投影，避免投影被窗口边界裁出硬边 */
export const MINI_POPUP_SHADOW_PAD = 24

export interface MiniPopupMenuOptions {
  /** 点击处的 mini 窗口内坐标：用于把弹窗锚定在鼠标附近 */
  x: number
  y: number
  /** 「返回主界面」动作（mini 模式下退出回正常主界面） */
  onBackToMain?: () => void
  /** Windows 标题栏隐藏后提供的「最小化」动作 */
  onMinimize?: () => void
}

export interface MiniPopupPayload {
  song: Song | null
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
}

export type MiniPopupAction =
  | { type: 'toggle-lyrics' }
  | { type: 'toggle-queue' }
  | { type: 'reveal' }
  | { type: 'minimize' }
  | { type: 'back-to-main' }
  | { type: 'add-liked'; path: string }
  | { type: 'add-to-playlist'; path: string; playlistId: string; playlistName: string }
  | { type: 'create-playlist-and-add'; path: string; name: string }
