#!/usr/bin/env node
/**
 * 自动同步「可安全覆盖」的文档版本号/日期头。
 * 跨平台 Node 入口，替代原 sync-docs.sh 的 bash / grep / perl 依赖。
 *
 * 覆盖范围（与 .githooks/pre-push 的校验口径一致）：
 *   1. docs/DEVELOPMENT_LOG.md 的 `> 文档版本：vX` 与 `**当前版本**: vX`
 *   2. docs/BUGS.md 顶部的 `> 版本：vX` 与 `> 最后更新：YYYY-MM-DD`（若存在）
 *
 * 不会自动生成版本内容条目：CHANGELOG.md、README.md、README-zh.md、
 * src/config/versionHistory.ts、docs/DEVELOPMENT_LOG.md（记录正文）、
 * docs/BUGS_HISTORY.md、根目录 DEVELOPMENT_LOG.md（若存在）仍需按版本手动补条目，
 * 由 pre-push 钩子校验是否存在对应版本标识。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.resolve(scriptDir, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'))
const version = pkg.version

function localDateString() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function updateFileIfExists(relPath, update) {
  const filePath = path.join(projectDir, relPath)
  if (!fs.existsSync(filePath)) return
  const before = fs.readFileSync(filePath, 'utf8')
  const after = update(before)
  if (after !== before) fs.writeFileSync(filePath, after, 'utf8')
}

console.log(`Syncing syncable doc headers to version ${version}...`)

updateFileIfExists('docs/DEVELOPMENT_LOG.md', (content) =>
  content
    .replace(/^> 文档版本：v\d+(?:\.\d+)+/gm, `> 文档版本：v${version}`)
    .replace(/\*\*当前版本\*\*: v\d+(?:\.\d+)+/g, `**当前版本**: v${version}`),
)

const today = localDateString()
updateFileIfExists('docs/BUGS.md', (content) =>
  content
    .replace(/^> 版本：v\d+(?:\.\d+)+/gm, `> 版本：v${version}`)
    .replace(/^> 最后更新：\d{4}-\d{2}-\d{2}/gm, `> 最后更新：${today}`),
)

console.log(`✅ Syncable doc headers synced to v${version}`)
console.log(
  'ℹ️  仍需手动确认版本内容条目：CHANGELOG.md、README.md、README-zh.md、src/config/versionHistory.ts、docs/DEVELOPMENT_LOG.md（正文）、docs/BUGS_HISTORY.md（若存在）、DEVELOPMENT_LOG.md（若存在）。',
)
