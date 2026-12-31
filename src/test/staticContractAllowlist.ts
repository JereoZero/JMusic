/**
 * 静态契约测试 allowlist 规范与汇总入口。
 *
 * 规则：
 * 1. 任何读取生产源码（CSS/TS/TSX/配置文本）做字符串/结构断言的测试，
 *    都必须在对应领域文件（src/test/allowlist/<领域>.ts）登记后才能长期保留；
 * 2. 每条必须写明 testFile、sources、owner、reviewBy（YYYY-MM-DD）和 rationale；
 * 3. 新增静态契约测试不得绕过登记；各领域只改自己的文件，避免并发分支在同一登记表冲突；
 * 4. 本文件只做类型导出、聚合和校验，不再直接追加登记项。
 */

import { COMPONENTS_ALLOWLIST } from './allowlist/components'
import { COVER_ALLOWLIST } from './allowlist/cover'
import { INTERACTION_ALLOWLIST } from './allowlist/interaction'
import { LYRICS_ALLOWLIST } from './allowlist/lyrics'
import { MINI_ALLOWLIST } from './allowlist/mini'
import type { StaticContractAllowlistEntry } from './staticContractTypes'

export type { StaticContractAllowlistEntry } from './staticContractTypes'

/** 按领域汇总后的静态契约登记表。 */
export const STATIC_CONTRACT_ALLOWLIST: readonly StaticContractAllowlistEntry[] = [
  ...COMPONENTS_ALLOWLIST,
  ...MINI_ALLOWLIST,
  ...INTERACTION_ALLOWLIST,
  ...COVER_ALLOWLIST,
  ...LYRICS_ALLOWLIST,
]

const REPO_PATH_PATTERN = /^(?:src|scripts|src-tauri)\//
/** 架构/配置契约会读取仓库根目录的构建配置文件，仅放行明确的配置文件。 */
const ROOT_CONFIG_SOURCE_PATTERN =
  /^(?:tsconfig(?:\.base|\.pro|\.aura)?\.json|vite\.config\.ts|vitest\.config\.ts|package\.json)$/
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function isAllowedSourcePath(path: string): boolean {
  return REPO_PATH_PATTERN.test(path) || ROOT_CONFIG_SOURCE_PATTERN.test(path)
}

/** 校验登记项（返回问题列表，空数组表示通过）；供 1B 落地及后续门禁复用。 */
export function validateStaticContractAllowlist(
  entries: readonly StaticContractAllowlistEntry[],
  today = new Date()
): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  const todayIso = today.toISOString().slice(0, 10)

  for (const [index, entry] of entries.entries()) {
    const label = `allowlist[${index}] ${entry.testFile || '<empty>'}`
    if (!entry.testFile || !REPO_PATH_PATTERN.test(entry.testFile)) {
      problems.push(`${label}: testFile 必须是仓库内 src/scripts/src-tauri 相对路径`)
    }
    if (!entry.testFile.includes('__tests__/') && !entry.testFile.includes('.test.')) {
      problems.push(`${label}: testFile 必须指向测试文件`)
    }
    if (!Array.isArray(entry.sources) || entry.sources.length === 0) {
      problems.push(`${label}: sources 不能为空`)
    } else {
      for (const source of entry.sources) {
        if (!isAllowedSourcePath(source)) {
          problems.push(`${label}: source 路径无效: ${source}`)
        }
      }
    }
    if (!entry.owner || entry.owner.trim() === '') {
      problems.push(`${label}: owner 不能为空`)
    }
    if (!DATE_PATTERN.test(entry.reviewBy)) {
      problems.push(`${label}: reviewBy 必须是 YYYY-MM-DD`)
    } else if (entry.reviewBy < todayIso) {
      problems.push(`${label}: 已超过复核期限 ${entry.reviewBy}`)
    }
    if (!entry.rationale || entry.rationale.trim() === '') {
      problems.push(`${label}: rationale 不能为空`)
    }
    const key = `${entry.testFile}\n${entry.sources.join('\n')}`
    if (seen.has(key)) problems.push(`${label}: 重复登记`)
    seen.add(key)
  }

  return problems
}
