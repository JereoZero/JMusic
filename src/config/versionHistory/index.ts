import type { VersionEntry } from './types'
import { BRIEF_VERSION_HISTORY } from './brief'
import { VERSION_HISTORY_V1_16, VERSION_HISTORY_EN_V1_16 } from './v1_16'
import { VERSION_HISTORY_V1_15, VERSION_HISTORY_EN_V1_15 } from './v1_15'
import { VERSION_HISTORY_V1_14, VERSION_HISTORY_EN_V1_14 } from './v1_14'
import { VERSION_HISTORY_V1_13, VERSION_HISTORY_EN_V1_13 } from './v1_13'
import { VERSION_HISTORY_V1_12, VERSION_HISTORY_EN_V1_12 } from './v1_12'
import { VERSION_HISTORY_V1_11_TO_1_9, VERSION_HISTORY_EN_V1_11_TO_1_9 } from './v1_11_to_1_9'
import { VERSION_HISTORY_V1_8, VERSION_HISTORY_EN_V1_8 } from './v1_8'
import { VERSION_HISTORY_V1_7, VERSION_HISTORY_EN_V1_7 } from './v1_7'
import { VERSION_HISTORY_V1_6, VERSION_HISTORY_EN_V1_6 } from './v1_6'
import { VERSION_HISTORY_V1_5, VERSION_HISTORY_EN_V1_5 } from './v1_5'
import { VERSION_HISTORY_V1_4_TO_1_0, VERSION_HISTORY_EN_V1_4_TO_1_0 } from './v1_4_to_1_0'
import { VERSION_HISTORY_V0 } from './v0'

export type { BriefVersionEntry, VersionEntry } from './types'
export { BRIEF_VERSION_HISTORY }

// 发布约定：每次版本更新必须在 VERSION_HISTORY / VERSION_HISTORY_EN 顶部追加/更新本版本条目，
// 同步写入用户可见的更新内容；pre-push 钩子会校验当前版本条目是否存在。
// 文案约定：只写用户可见的功能新增、体验变化和问题修复；禁止写测试用例/数量、
// typecheck/lint/clippy/fmt、Rust/Swift/Cargo、构建打包、验收、提交/tag/push、
// 版本号推进等内部验证与协作流程信息（这些只用于双方沟通，不进入设置页版本历史）。
export const VERSION_HISTORY: VersionEntry[] = [
  ...VERSION_HISTORY_V1_16,
  ...VERSION_HISTORY_V1_15,
  ...VERSION_HISTORY_V1_14,
  ...VERSION_HISTORY_V1_13,
  ...VERSION_HISTORY_V1_12,
  ...VERSION_HISTORY_V1_11_TO_1_9,
  ...VERSION_HISTORY_V1_8,
  ...VERSION_HISTORY_V1_7,
  ...VERSION_HISTORY_V1_6,
  ...VERSION_HISTORY_V1_5,
  ...VERSION_HISTORY_V1_4_TO_1_0,
  ...VERSION_HISTORY_V0,
]

export const VERSION_HISTORY_EN: VersionEntry[] = [
  ...VERSION_HISTORY_EN_V1_16,
  ...VERSION_HISTORY_EN_V1_15,
  ...VERSION_HISTORY_EN_V1_14,
  ...VERSION_HISTORY_EN_V1_13,
  ...VERSION_HISTORY_EN_V1_12,
  ...VERSION_HISTORY_EN_V1_11_TO_1_9,
  ...VERSION_HISTORY_EN_V1_8,
  ...VERSION_HISTORY_EN_V1_7,
  ...VERSION_HISTORY_EN_V1_6,
  ...VERSION_HISTORY_EN_V1_5,
  ...VERSION_HISTORY_EN_V1_4_TO_1_0,
]
