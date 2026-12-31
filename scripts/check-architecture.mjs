#!/usr/bin/env node
/**
 * 前端生产代码架构守卫：
 * 1. 检查 TypeScript/TSX 生产代码中的静态运行时依赖环（只统计值导入与值重导出，
 *    忽略 `import type` / 纯类型具名导入）。
 * 2. 解析相对路径与 tsconfig.json 中声明的本地路径别名（含 edition alias；
 *    外部 npm 包忽略；别名目标按默认 tsconfig.json 解析）。
 * 3. 检查 stores → hooks 分层边界（歌词冻结白名单除外）。
 * 4. 检查版次边界：共享/标准层不得引入 `editions/pro/**`，非 Aura 层不得引入
 *    `src/aura/**` / `src/editions/aura/**`（只拦新增，已知越界走精确白名单）。
 * 5. 检查核心 store（播放/队列/曲库数据）直接依赖基线：只拦新增的 store 间直接 import，
 *    不追溯要求清偿全部旧账。
 *
 * 用法：node scripts/check-architecture.mjs [--self-test]
 * 退出码：存在循环依赖、分层越界、新增版次越界、新增核心 store 直接依赖时返回 1；
 * 参数错误返回 2。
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

const PRO_EDITION_PREFIX = 'src/editions/pro/'
const AURA_PREFIXES = ['src/aura/', 'src/editions/aura/']

/** 核心 store：播放会话/队列/曲库/歌单及其直接支撑模块。 */
const CORE_STORE_FILES = new Set([
  'src/stores/libraryStore.ts',
  'src/stores/playQueuePersistence.ts',
  'src/stores/playQueueStore.ts',
  'src/stores/playlistStore.ts',
  'src/stores/playerQueueSupport.ts',
  'src/stores/playerSession.ts',
  'src/stores/playerStore.ts',
])

/**
 * 既有核心 store 直接依赖基线（精确到文件对）。
 * 这是“只拦新增”的旧账清单，不是推荐架构；后续拆耦时删除对应条目，不得为新 import 直接加条目。
 */
const CORE_STORE_DIRECT_ALLOWLIST = new Map([
  [
    'src/stores/libraryStore.ts',
    new Set([
      'src/stores/coverStore.ts',
      'src/stores/languageStore.ts',
      'src/stores/operationLogStore.ts',
      'src/stores/playQueueStore.ts',
    ]),
  ],
  [
    'src/stores/playQueueStore.ts',
    new Set(['src/stores/operationLogStore.ts', 'src/stores/playQueuePersistence.ts']),
  ],
  [
    'src/stores/playlistStore.ts',
    new Set(['src/stores/libraryStore.ts', 'src/stores/operationLogStore.ts']),
  ],
  [
    'src/stores/playerQueueSupport.ts',
    new Set([
      'src/stores/libraryStore.ts',
      'src/stores/operationLogStore.ts',
      'src/stores/playQueueStore.ts',
    ]),
  ],
  [
    'src/stores/playerSession.ts',
    new Set([
      'src/stores/libraryStore.ts',
      'src/stores/operationLogStore.ts',
      'src/stores/playQueueStore.ts',
      'src/stores/playerQueueSupport.ts',
      'src/stores/playerSystemMedia.ts',
    ]),
  ],
  [
    'src/stores/playerStore.ts',
    new Set([
      'src/stores/coverPlayerBridge.ts',
      'src/stores/operationLogStore.ts',
      'src/stores/playQueueStore.ts',
      'src/stores/playerQueueSupport.ts',
      'src/stores/playerSession.ts',
      'src/stores/playerSystemMedia.ts',
    ]),
  ],
])

/**
 * stores → hooks 分层边界：stores 不应依赖 React hook 模块；共享缓存/请求逻辑
 * 应抽到无 React 依赖的服务模块（如 utils/）。
 * 歌词冻结期间仅允许 libraryStore → useLyricOffset，待歌词收束后移除白名单。
 */
const STORE_HOOKS_ALLOWLIST = new Map([
  ['src/stores/libraryStore.ts', new Set(['src/hooks/useLyricOffset.ts'])],
])

/**
 * 版次边界已知白名单：标准版稳定样式 6 暂寄 Pro 目录，待 3号排版修复
 * `fix/3-lyrics-en-typography` 合入后再把共享实现归位并删除本条。
 */
const PRO_EDITION_ALLOWLIST = new Map([
  ['src/editions/standard/lyricsApple.tsx', new Set(['src/editions/pro/apple/AppleCssLyrics.tsx'])],
])

/** @param {string} rel */
function isAuraPath(rel) {
  return AURA_PREFIXES.some((prefix) => rel.startsWith(prefix))
}

/**
 * 评估边界规则（纯函数，供主流程与 --self-test 复用）。
 * @param {Array<[string, string]>} edges
 */
function evaluateBoundaryRules(edges) {
  const result = {
    storeHooksViolations: [],
    storeHooksAllowlistHits: [],
    proEditionViolations: [],
    proEditionAllowlistHits: [],
    proEditionAllowlistUnused: [],
    auraEditionViolations: [],
    coreStoreViolations: [],
    coreStoreAllowlistHits: [],
    coreStoreAllowlistUnused: [],
  }
  const usedProAllowlist = new Set()
  const usedCoreAllowlist = new Set()

  for (const [from, to] of edges) {
    if (from.startsWith('src/stores/') && to.startsWith('src/hooks/')) {
      if (STORE_HOOKS_ALLOWLIST.get(from)?.has(to)) {
        result.storeHooksAllowlistHits.push(`${from} -> ${to}`)
      } else {
        result.storeHooksViolations.push(`${from} -> ${to}`)
      }
    }

    if (!from.startsWith(PRO_EDITION_PREFIX) && to.startsWith(PRO_EDITION_PREFIX)) {
      if (PRO_EDITION_ALLOWLIST.get(from)?.has(to)) {
        result.proEditionAllowlistHits.push(`${from} -> ${to}`)
        usedProAllowlist.add(`${from} -> ${to}`)
      } else {
        result.proEditionViolations.push(`${from} -> ${to}`)
      }
    }

    if (!isAuraPath(from) && isAuraPath(to)) {
      result.auraEditionViolations.push(`${from} -> ${to}`)
    }

    const touchesCoreStore = CORE_STORE_FILES.has(from) || CORE_STORE_FILES.has(to)
    if (from.startsWith('src/stores/') && to.startsWith('src/stores/') && touchesCoreStore) {
      if (CORE_STORE_DIRECT_ALLOWLIST.get(from)?.has(to)) {
        result.coreStoreAllowlistHits.push(`${from} -> ${to}`)
        usedCoreAllowlist.add(`${from} -> ${to}`)
      } else {
        result.coreStoreViolations.push(`${from} -> ${to}`)
      }
    }
  }

  for (const [from, targets] of PRO_EDITION_ALLOWLIST) {
    for (const to of targets) {
      const key = `${from} -> ${to}`
      if (!usedProAllowlist.has(key)) result.proEditionAllowlistUnused.push(key)
    }
  }
  for (const [from, targets] of CORE_STORE_DIRECT_ALLOWLIST) {
    for (const to of targets) {
      const key = `${from} -> ${to}`
      if (!usedCoreAllowlist.has(key)) result.coreStoreAllowlistUnused.push(key)
    }
  }

  return result
}

function runSelfTest() {
  const cases = [
    {
      name: '允许的 stores→hooks 白名单',
      edges: [['src/stores/libraryStore.ts', 'src/hooks/useLyricOffset.ts']],
      expect: { storeHooksViolations: 0, storeHooksAllowlistHits: 1 },
    },
    {
      name: '新增 stores→hooks 越界',
      edges: [['src/stores/playerStore.ts', 'src/hooks/useFoo.ts']],
      expect: { storeHooksViolations: 1 },
    },
    {
      name: 'Pro 版次越界',
      edges: [['src/components/settings/Foo.tsx', 'src/editions/pro/agentBridge.ts']],
      expect: { proEditionViolations: 1 },
    },
    {
      name: 'Pro 已知白名单命中',
      edges: [['src/editions/standard/lyricsApple.tsx', 'src/editions/pro/apple/AppleCssLyrics.tsx']],
      expect: { proEditionViolations: 0, proEditionAllowlistHits: 1 },
    },
    {
      name: 'Aura 版次越界（shared→aura）',
      edges: [['src/components/Foo.tsx', 'src/aura/AuraRoot.tsx']],
      expect: { auraEditionViolations: 1 },
    },
    {
      name: 'Aura 版次越界（standard→aura edition）',
      edges: [['src/editions/standard/agentSettings.tsx', 'src/editions/aura/agentSettings.tsx']],
      expect: { auraEditionViolations: 1 },
    },
    {
      name: 'Aura 内部依赖允许',
      edges: [
        ['src/aura/entry.tsx', 'src/aura/AuraRoot.tsx'],
        ['src/editions/aura/miniMenu.ts', 'src/aura/mini/useAuraMiniContextMenu.ts'],
      ],
      expect: { auraEditionViolations: 0 },
    },
    {
      name: '核心 store 新直接依赖拦截（core→store）',
      edges: [['src/stores/playerStore.ts', 'src/stores/coverStore.ts']],
      expect: { coreStoreViolations: 1 },
    },
    {
      name: '核心 store 新直接依赖拦截（store→core）',
      edges: [['src/stores/coverStore.ts', 'src/stores/libraryStore.ts']],
      expect: { coreStoreViolations: 1 },
    },
    {
      name: '核心 store 既有直接依赖基线通过',
      edges: [['src/stores/playerStore.ts', 'src/stores/playerSession.ts']],
      expect: { coreStoreViolations: 0, coreStoreAllowlistHits: 1 },
    },
    {
      name: '非核心 store 间依赖不拦截',
      edges: [['src/stores/themeStore.ts', 'src/stores/operationLogStore.ts']],
      expect: { coreStoreViolations: 0 },
    },
  ]

  let failed = 0
  for (const testCase of cases) {
    const result = evaluateBoundaryRules(testCase.edges)
    const mismatches = []
    for (const [key, expected] of Object.entries(testCase.expect)) {
      const actual = Array.isArray(result[key]) ? result[key].length : result[key]
      if (actual !== expected) mismatches.push(`${key}: 期望 ${expected}，实际 ${actual}`)
    }
    if (mismatches.length > 0) {
      failed += 1
      console.error(`❌ ${testCase.name}：${mismatches.join('；')}`)
    } else {
      console.log(`✅ ${testCase.name}`)
    }
  }
  if (failed > 0) {
    console.error(`架构规则自测失败：${cases.length - failed}/${cases.length} 通过`)
    process.exit(1)
  }
  console.log(`架构规则自测通过：${cases.length}/${cases.length}`)
}

const cliArgs = process.argv.slice(2)
if (cliArgs.includes('--self-test')) {
  runSelfTest()
  process.exit(0)
}
if (cliArgs.length > 0) {
  console.error('用法：node scripts/check-architecture.mjs [--self-test]')
  process.exit(2)
}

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

const runtimeEdges = []
for (const [from, deps] of adj) {
  for (const to of deps) runtimeEdges.push([from, to])
}
const rules = evaluateBoundaryRules(runtimeEdges)

const edgeCount = runtimeEdges.length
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

if (rules.storeHooksViolations.length > 0) {
  failed = true
  console.error('❌ 发现 stores → hooks 越界依赖（请抽到无 React 服务模块，hook 保留兼容重导出）：')
  for (const item of rules.storeHooksViolations) console.error(`  - ${item}`)
} else {
  console.log('✅ stores → hooks 边界检查通过')
}
if (rules.storeHooksAllowlistHits.length > 0) {
  console.log('白名单命中（歌词冻结临时豁免，待歌词收束后移除）：')
  for (const item of rules.storeHooksAllowlistHits) console.log(`  - ${item}`)
}

if (rules.proEditionViolations.length > 0) {
  failed = true
  console.error('❌ 发现版次越界：共享/标准层引入了 Pro 专属模块（src/editions/pro/**）：')
  for (const item of rules.proEditionViolations) console.error(`  - ${item}`)
} else {
  console.log('✅ Pro 版次边界检查通过（共享/标准层未新增 editions/pro 依赖）')
}
if (rules.proEditionAllowlistHits.length > 0) {
  console.log('版次白名单命中（已知待归位，3号歌词排版修复合入后移除）：')
  for (const item of rules.proEditionAllowlistHits) console.log(`  - ${item}`)
}
if (rules.proEditionAllowlistUnused.length > 0) {
  console.log('提示：以下 Pro 版次白名单未命中，可从 scripts/check-architecture.mjs 移除：')
  for (const item of rules.proEditionAllowlistUnused) console.log(`  - ${item}`)
}

if (rules.auraEditionViolations.length > 0) {
  failed = true
  console.error('❌ 发现版次越界：非 Aura 层引入了 Aura 专属模块（src/aura/**、src/editions/aura/**）：')
  for (const item of rules.auraEditionViolations) console.error(`  - ${item}`)
} else {
  console.log('✅ Aura 版次边界检查通过（非 Aura 层未引入 src/aura 或 editions/aura）')
}

if (rules.coreStoreViolations.length > 0) {
  failed = true
  console.error(
    '❌ 发现核心 store 新增直接依赖（请通过显式 bridge/注册器或组合根连接，并更新架构评审；' +
      '不得为新增 import 直接扩大白名单）：'
  )
  for (const item of rules.coreStoreViolations) console.error(`  - ${item}`)
} else {
  console.log(
    `✅ 核心 store 直接依赖基线检查通过（${rules.coreStoreAllowlistHits.length} 条既有边，未新增）`
  )
}
if (rules.coreStoreAllowlistUnused.length > 0) {
  console.log('提示：以下核心 store 直接依赖白名单未命中，可从 scripts/check-architecture.mjs 移除：')
  for (const item of rules.coreStoreAllowlistUnused) console.log(`  - ${item}`)
}

if (failed) process.exit(1)
