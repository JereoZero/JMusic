// 从 ts-rs 自动生成的类型重新导出（与后端 Rust 结构体保持一致）
// 运行 `npm run gen:types` 重新生成
import type { Song } from './types/generated/Song'
export type { Song }

export type ViewType = 'liked' | 'history' | 'local' | 'hidden' | 'settings'

export type PlayMode = 'list' | 'loop' | 'shuffle'
