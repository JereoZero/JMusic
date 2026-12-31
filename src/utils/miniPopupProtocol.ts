import type { Song } from '../types'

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
/** 统一二级子菜单宽度：歌单列表 / 设置单项；面板内边距与主菜单一致 */
export const MINI_POPUP_SUBMENU_WIDTH = 224
export const MINI_POPUP_SETTINGS_SUBMENU_WIDTH = 172
export const MINI_POPUP_SUBMENU_PADDING = 6
/** 二级菜单贴住主菜单：与主面板边缘重叠 2px，视觉上不悬空 */
export const MINI_POPUP_SUBMENU_OVERLAP = 2
/** 二级菜单收起延迟：给指针从主菜单移入二级面板留出缓冲，避免斜向移动时闪关 */
export const MINI_POPUP_SUBMENU_CLOSE_DELAY_MS = 140
/** 透明弹窗四周留给阴影的透明边距（逻辑像素）：24px 足以容纳面板 48px 模糊 / -16px 扩散的外投影，避免投影被窗口边界裁出硬边 */
export const MINI_POPUP_SHADOW_PAD = 24

/** 统一小窗右键弹窗的版次能力：只保留退出目标与设置入口两处版本差异。 */
export interface MiniPopupCapabilities {
  /** 退出/展开小窗后的去向：main=普通主界面（标准/Pro），lyrics=歌词（Aura） */
  exitTarget: 'main' | 'lyrics'
  /** 是否在右键主菜单显示「设置」二级入口（仅 Aura 开启） */
  showSettings: boolean
}

/** 从版次 profile 的 mini 能力表解析统一弹窗能力开关，不按版次复制菜单实现。 */
export function resolveMiniPopupCapabilities(mini: {
  activationMode: 'exit' | 'lyrics'
  settingsEntry: boolean
}): MiniPopupCapabilities {
  return {
    exitTarget: mini.activationMode === 'lyrics' ? 'lyrics' : 'main',
    showSettings: mini.settingsEntry,
  }
}

export interface MiniPopupWorkArea {
  x: number
  y: number
  width: number
  height: number
}

/** 透明弹窗内容共用的基础字段：与版次无关，标准/Pro 与 Aura 统一复用。 */
export interface MiniPopupBasePayload {
  primaryColor: string
  surfaceColor: string
  surfaceRaised: string
  hairlineColor: string
  /** 鼠标在屏幕上的逻辑坐标（弹窗据此贴边并避开屏幕边缘） */
  anchorX: number
  anchorY: number
  /** 右键发生时所在显示器的工作区（逻辑像素）；弹窗直接用这份数据贴边，省去每次弹窗内的 currentMonitor IPC */
  workArea: MiniPopupWorkArea | null
}

export interface MiniPopupMenuOptions {
  /** 点击处的 mini 窗口内坐标：用于把弹窗锚定在鼠标附近 */
  x: number
  y: number
  /** 「返回主界面」动作（标准/Pro mini 模式下退出回正常主界面） */
  onBackToMain?: () => void
  /** mini 窗口提供的「最小化」动作（Windows / macOS） */
  onMinimize?: () => void
}

export type MiniPopupSubmenuKind = 'switch-playlist' | 'add-to-playlist' | 'settings'

/**
 * 统一的小窗右键弹窗协议：标准/Pro 与 Aura 共用同一份 payload / action 定义。
 * `canMinimize` / `canBackToMain` 为阶段1标准/Pro 旧弹窗视图的过渡兼容字段；
 * 后续切片把标准/Pro 视图迁到统一菜单后，改由 `capabilities` 驱动退出项与版次差异。
 */
export interface MiniPopupPayload extends MiniPopupBasePayload {
  song: Song | null
  /** 当前歌曲是否已在「我喜欢」收藏中（用于加入歌单二级的勾选/禁用状态） */
  liked: boolean
  /** 阶段1标准/Pro 旧弹窗视图兼容字段；Aura 统一菜单不读取 */
  canMinimize: boolean
  /** 阶段1标准/Pro 旧弹窗视图兼容字段；Aura 统一菜单不读取 */
  canBackToMain: boolean
  lyricsOpen: boolean
  queueOpen: boolean
  /** 统一版次能力：退出目标与 Aura 专属设置入口 */
  capabilities: MiniPopupCapabilities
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
