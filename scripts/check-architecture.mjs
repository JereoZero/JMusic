#!/usr/bin/env node
/**
 * 前端生产代码架构守卫：
 * 1. 检查 TypeScript/TSX 生产代码中的静态运行时依赖环（只统计值导入与值重导出，
 *    忽略 `import type` / 纯类型具名导入）。
 * 2. 解析相对路径与 tsconfig.json 中声明的本地路径别名（含 edition alias；
 *    外部 npm 包忽略；别名目标按默认 tsconfig.json 解析）。
 * 3. 检查 stores → hooks 分层边界（歌词冻结白名单除外）。
 *
 * 用法：node scripts/check-architecture.mjs
 * 退出码：存在运行时循环依赖或 stores → hooks 越界时返回 1。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDir, '..')
const srcRoot = path.join(projectRoot, 'src')

const PROD_EXCLUDE_DIRS = new Set(['__tests__', 'test'])
const PROD_EXCLUDE_RE = /\.(test|spec)\.[cm]?[jt]sx?$|\.d\.ts$/
const ASSET_IMPORT_RE = /\.(css|json|svg|png|webp|html|wasm|md)(\?|$)/

/**
 * 从默认 tsconfig.json 读取本地路径别名（与 Vite 默认标准版配置一致）。
 * 精确匹配优先，其次按通配前缀长度降序；不匹配任何规则的非相对导入视为外部包。
 */
function loadAliasRules() {
  const configPath = path.join(projectRoot, 'tsconfig.json')
  const parsed = ts.readConfigFile(configPath, ts.sys.readFile)
  if (parsed.error) {
    const message = ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n')
    throw new Error(`无法读取 tsconfig.json：${message}`)
  }
  const paths = parsed.config?.compilerOptions?.paths ?? {}
  return Object.entries(paths)
    .filter(([, targets]) => Array.isArray(targets))
    .map(([pattern, targets]) => ({
      pattern,
      wildcard: pattern.includes('*'),
      targets: targets.map((target) => path.resolve(projectRoot, target)),
    }))
    .sort((a, b) => {
      if (a.wildcard !== b.wildcard) return a.wildcard ? 1 : -1
      return b.pattern.length - a.pattern.length
    })
}

const aliasRules = loadAliasRules()

/** @param {string} dir @param {string[]} out */
function collectSourceFiles(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (PROD_EXCLUDE_DIRS.has(entry.name)) continue
      collectSourceFiles(abs, out)
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      const rel = path.relative(projectRoot, abs).replace(/\\/g, '/')
      if (!PROD_EXCLUDE_RE.test(rel)) out.push(rel)
    }
  }
}

/** @param {ts.ImportDeclaration} node */
function isTypeOnlyImport(node) {
  const clause = node.importClause
  if (!clause) return false // side-effect import
  if (clause.isTypeOnly) return true
  if (clause.name) return false
  const bindings = clause.namedBindings
  if (!bindings) return false
  if (ts.isNamespaceImport(bindings)) return false
  return bindings.elements.length > 0 && bindings.elements.every((el) => el.isTypeOnly)
}

/** @param {ts.ExportDeclaration} node */
function isTypeOnlyExport(node) {
  if (node.isTypeOnly) return true
  const clause = node.exportClause
  if (!clause) return false // export * from
  if (ts.isNamespaceExport(clause)) return false
  return clause.elements.length > 0 && clause.elements.every((el) => el.isTypeOnly)
}

/** @param {string} baseAbs */
function resolveFileCandidate(baseAbs) {
  const candidates = [baseAbs, `${baseAbs}.ts`, `${baseAbs}.tsx`]
  if (baseAbs.endsWith('.js'))
    candidates.push(baseAbs.slice(0, -3) + '.ts', baseAbs.slice(0, -3) + '.tsx')
  candidates.push(path.join(baseAbs, 'index.ts'), path.join(baseAbs, 'index.tsx'))
  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      const rel = path.relative(projectRoot, cand).replace(/\\/g, '/')
      if (/\.(ts|tsx)$/.test(rel)) return rel
      return null
    }
  }
  return undefined
}

/**
 * @param {string} fromRel
 * @param {string} spec
 * @returns {string | null | undefined} 解析到项目内 TS/TSX 返回相对路径；外部包返回 null；本地别名未解析返回 undefined
 */
function resolveImport(fromRel, spec) {
  if (spec.startsWith('.')) {
    const fromAbs = path.join(projectRoot, fromRel)
    return resolveFileCandidate(path.resolve(path.dirname(fromAbs), spec))
  }
  for (const rule of aliasRules) {
    let matched = false
    let wildcardValue = ''
    if (rule.wildcard) {
      const starIndex = rule.pattern.indexOf('*')
      const prefix = rule.pattern.slice(0, starIndex)
      const suffix = rule.pattern.slice(starIndex + 1)
      if (
        spec.startsWith(prefix) &&
        spec.endsWith(suffix) &&
        spec.length >= prefix.length + suffix.length
      ) {
        matched = true
        wildcardValue = spec.slice(prefix.length, spec.length - suffix.length)
      }
    } else if (spec === rule.pattern) {
      matched = true
    }
    if (!matched) continue
    for (const target of rule.targets) {
      const replaced = target.includes('*') ? target.replace('*', wildcardValue) : target
      const resolved = resolveFileCandidate(replaced)
      if (resolved) return resolved
    }
    return undefined
  }
  return null
}

const files = []
collectSourceFiles(srcRoot, files)
files.sort()
const fileSet = new Set(files)
const adj = new Map(files.map((file) => [file, []]))
const unresolved = []
let aliasEdgeCount = 0

for (const rel of files) {
  const abs = path.join(projectRoot, rel)
  const source = fs.readFileSync(abs, 'utf8')
  const sf = ts.createSourceFile(
    rel,
    source,
    ts.ScriptTarget.Latest,
    true,
    rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )
  for (const stmt of sf.statements) {
    let spec = null
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      if (isTypeOnlyImport(stmt)) continue
      spec = stmt.moduleSpecifier.text
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      if (isTypeOnlyExport(stmt)) continue
      spec = stmt.moduleSpecifier.text
    }
    if (!spec) continue
    const target = resolveImport(rel, spec)
    if (target === undefined && !ASSET_IMPORT_RE.test(spec)) {
      unresolved.push(`${rel} -> ${spec}`)
      continue
    }
    if (target && fileSet.has(target)) {
      const deps = adj.get(rel)
      if (!deps.includes(target)) deps.push(target)
      if (!spec.startsWith('.')) aliasEdgeCount += 1
    }
  }
}

// Tarjan 强连通分量
let nextIndex = 0
const indexes = new Map()
const lows = new Map()
const stack = []
const onStack = new Set()
const cycles = []

/** @param {string} v */
function visit(v) {
  indexes.set(v, nextIndex)
  lows.set(v, nextIndex)
  nextIndex += 1
  stack.push(v)
  onStack.add(v)
  for (const w of adj.get(v) ?? []) {
    if (!indexes.has(w)) {
      visit(w)
      lows.set(v, Math.min(lows.get(v), lows.get(w)))
    } else if (onStack.has(w)) {
      lows.set(v, Math.min(lows.get(v), indexes.get(w)))
    }
  }
  if (lows.get(v) !== indexes.get(v)) return
  const component = []
  while (true) {
    const w = stack.pop()
    onStack.delete(w)
    component.push(w)
    if (w === v) break
  }
  if (component.length > 1) cycles.push(component)
}

for (const file of files) {
  if (!indexes.has(file)) visit(file)
}

/**
 * stores → hooks 分层边界：stores 不应依赖 React hook 模块；共享缓存/请求逻辑
 * 应抽到无 React 依赖的服务模块（如 utils/）。
 * 歌词冻结期间仅允许 libraryStore → useLyricOffset，待歌词收束后移除白名单。
 */
const STORE_HOOKS_ALLOWLIST = new Map([
  ['src/stores/libraryStore.ts', new Set(['src/hooks/useLyricOffset.ts'])],
])
const boundaryViolations = []
const boundaryAllowlistHits = []
for (const [from, deps] of adj) {
  if (!from.startsWith('src/stores/')) continue
  for (const to of deps) {
    if (!to.startsWith('src/hooks/')) continue
    if (STORE_HOOKS_ALLOWLIST.get(from)?.has(to)) {
      boundaryAllowlistHits.push(`${from} -> ${to}`)
    } else {
      boundaryViolations.push(`${from} -> ${to}`)
    }
  }
}

const edgeCount = [...adj.values()].reduce((sum, list) => sum + list.length, 0)
console.log(
  `架构检查：${files.length} 个生产 TS/TSX 文件，${edgeCount} 条静态运行时依赖边` +
    `（其中本地 alias 导入 ${aliasEdgeCount} 条），${cycles.length} 个循环依赖，${unresolved.length} 条未解析相对/别名导入`
)
if (unresolved.length > 0) {
  console.log('未解析相对/别名导入（仅提示）：')
  for (const item of unresolved.slice(0, 20)) console.log(`  - ${item}`)
}

let failed = false
if (cycles.length > 0) {
  failed = true
  console.error('❌ 发现运行时循环依赖：')
  for (const cycle of cycles) {
    console.error(`  - 循环（${cycle.length} 个文件）：${cycle.join(' ↔ ')}`)
    for (const file of cycle) {
      const internal = (adj.get(file) ?? []).filter((dep) => cycle.includes(dep))
      console.error(`      ${file} -> ${internal.join(', ')}`)
    }
  }
} else {
  console.log('✅ 无运行时循环依赖')
}

if (boundaryViolations.length > 0) {
  failed = true
  console.error('❌ 发现 stores → hooks 越界依赖（请抽到无 React 服务模块，hook 保留兼容重导出）：')
  for (const item of boundaryViolations) console.error(`  - ${item}`)
} else {
  console.log('✅ stores → hooks 边界检查通过')
}
if (boundaryAllowlistHits.length > 0) {
  console.log('白名单命中（歌词冻结临时豁免，待歌词收束后移除）：')
  for (const item of boundaryAllowlistHits) console.log(`  - ${item}`)
}

if (failed) process.exit(1)
