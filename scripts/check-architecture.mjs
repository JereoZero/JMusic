#!/usr/bin/env node
/**
 * 前端生产代码架构守卫：检查静态运行时依赖环。
 *
 * 只统计 TypeScript/TSX 生产代码中的值导入与值重导出，忽略 `import type` / 纯类型具名导入；
 * 解析相对路径（含目录 index / .ts / .tsx / .js→.ts 映射），不解析 Vite 路径别名。
 *
 * 用法：node scripts/check-architecture.mjs
 * 退出码：存在运行时循环依赖时返回 1。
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

/** @param {string} fromRel @param {string} spec */
function resolveRelativeImport(fromRel, spec) {
  if (!spec.startsWith('.')) return null
  const fromAbs = path.join(projectRoot, fromRel)
  const base = path.resolve(path.dirname(fromAbs), spec)
  const candidates = [base, `${base}.ts`, `${base}.tsx`]
  if (base.endsWith('.js')) candidates.push(base.slice(0, -3) + '.ts', base.slice(0, -3) + '.tsx')
  candidates.push(path.join(base, 'index.ts'), path.join(base, 'index.tsx'))
  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      const rel = path.relative(projectRoot, cand).replace(/\\/g, '/')
      if (/\.(ts|tsx)$/.test(rel)) return rel
      return null
    }
  }
  return undefined
}

const files = []
collectSourceFiles(srcRoot, files)
files.sort()
const fileSet = new Set(files)
const adj = new Map(files.map((file) => [file, []]))
const unresolved = []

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
    const target = resolveRelativeImport(rel, spec)
    if (target === undefined && !/\.(css|json|svg|png|webp|html|wasm|md)(\?|$)/.test(spec)) {
      unresolved.push(`${rel} -> ${spec}`)
      continue
    }
    if (target && fileSet.has(target)) adj.get(rel).push(target)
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

const edgeCount = [...adj.values()].reduce((sum, list) => sum + list.length, 0)
console.log(
  `架构检查：${files.length} 个生产 TS/TSX 文件，${edgeCount} 条静态运行时相对依赖边，` +
    `${cycles.length} 个循环依赖，${unresolved.length} 条未解析相对导入`
)
if (unresolved.length > 0) {
  console.log('未解析相对导入（仅提示）：')
  for (const item of unresolved.slice(0, 20)) console.log(`  - ${item}`)
}
if (cycles.length > 0) {
  console.error('❌ 发现运行时循环依赖：')
  for (const cycle of cycles) {
    console.error(`  - 循环（${cycle.length} 个文件）：${cycle.join(' ↔ ')}`)
    for (const file of cycle) {
      const internal = (adj.get(file) ?? []).filter((dep) => cycle.includes(dep))
      console.error(`      ${file} -> ${internal.join(', ')}`)
    }
  }
  process.exit(1)
}
console.log('✅ 无运行时循环依赖')
