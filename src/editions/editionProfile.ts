import type { AppEdition } from '../config/edition'

/** Mini 窗口激活后的去向：标准/Pro 返回主界面，Aura 进入全屏歌词 */
export type MiniActivationMode = 'exit' | 'lyrics'

/** Mini 右键菜单版本：标准完整菜单 / 精简菜单 */
export type MiniMenuVariant = 'standard' | 'compact'

/** 沉浸歌词退出语义：back 退回普通歌词页，close 直接关闭歌词组件（Aura 回 Mini） */
export type LyricsExitMode = 'back' | 'close'

export interface EditionCapabilities {
  /** 是否渲染完整主界面（标准/Pro true；Aura false） */
  mainInterface: boolean
  /** 是否允许 macOS 原生 SwiftUI Mini（Aura 不使用） */
  nativeMini: boolean
  /** 是否启用标准版更新检查与「设置 → 关于」提示（Aura 无设置页，关闭） */
  updateCheck: boolean
  /** 主窗口关闭是否强制隐藏到托盘（Aura 只能通过托盘 / 应用菜单退出） */
  closeToTrayForced: boolean
  lyrics: {
    /** 挂载即沉浸全屏歌词 */
    initialImmersive: boolean
    /** 沉浸退出语义 */
    exitMode: LyricsExitMode
    /** 沉浸退出按钮文案（仅 exitMode='close' 时覆盖） */
    exitLabel?: string
    /** 沉浸退出按钮无障碍标签（仅 exitMode='close' 时覆盖） */
    exitAriaLabel?: string
  }
  mini: {
    /** Mini 双击封面 / 右上角展开键的语义 */
    activationMode: MiniActivationMode
    /** Mini 右键菜单使用哪套版式 */
    contextMenuVariant: MiniMenuVariant
  }
}

export interface EditionProfile {
  id: AppEdition
  /** 仅 Aura 传入：版本展示信息（由 Aura devVersion 生成） */
  versionLabel?: string
  capabilities: EditionCapabilities
}

/**
 * 给各 edition profile 提供同一类型约束，避免字段名在标准/Pro/Aura 间漂移。
 * 返回统一宽类型 EditionProfile，确保跨 edition 编译 Aura 入口时可选字段（exitLabel/versionLabel）仍可访问。
 */
export function defineEditionProfile(profile: EditionProfile): EditionProfile {
  return profile
}
