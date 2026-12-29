import { APP_CONFIG } from '../../config'

/**
 * Aura (Beta) 内部开发号：跟随主版本号，但单独递增用于区分 Aura 自身的开发批次。
 * 唯一来源为仓库根 `.env.aura` 的 `VITE_AURA_DEV_VERSION`（Rust 侧由 `scripts`/`build.rs` 读取同一项）；
 * 不进入 package/Tauri 版本号、安装包文件名或 Git tag。
 */
export const AURA_DEV_VERSION = (import.meta.env.VITE_AURA_DEV_VERSION ?? '').trim()

/** 生成 Aura 版本展示文案，例如 `Aura (Beta) 1.14.4 · Dev A017` */
export function formatAuraVersionLabel(devVersion: string = AURA_DEV_VERSION): string {
  const base = `Aura (Beta) ${APP_CONFIG.version}`
  const normalized = devVersion.trim()
  return normalized ? `${base} · ${normalized}` : base
}

export const AURA_VERSION_LABEL = formatAuraVersionLabel()
