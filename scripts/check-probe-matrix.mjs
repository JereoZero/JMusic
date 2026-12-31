#!/usr/bin/env node
/**
 * 统一浏览器探针矩阵（标准 / Pro / Aura）
 *
 * 从当前仓库前端源码构建三个版次的临时 dist（不覆盖仓库 dist/），依次执行：
 *   - 启动冒烟自测 + 标准版启动冒烟
 *   - 主界面核心流程（标准版）
 *   - 小窗布局探针（标准 / Pro / Aura）
 *   - Aura Mini↔歌词流程探针
 *
 * 用法:
 *   node scripts/check-probe-matrix.mjs [--edition all|standard|pro|aura]
 *     [--chrome <path>] [--timeout-ms <ms>] [--dist-root <dir>] [--json-out <json>]
 *
 * 说明:
 *   - 默认每次使用系统临时目录构建并在成功后清理；传 --dist-root 可保留构建产物。
 *   - 失败时保留本次临时构建目录并在末尾打印路径，便于排查。
 *   - 退出码：0 全部通过；1 构建或探针失败；2 参数/脚本异常。
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const VITE_BIN = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
const EDITIONS = ['standard', 'pro', 'aura']

function usage() {
  return [
    'usage: node scripts/check-probe-matrix.mjs [--edition all|standard|pro|aura]',
    '       [--chrome <path>] [--timeout-ms <ms>] [--dist-root <dir>] [--json-out <json>]',
    '',
    '  --edition    运行范围，默认 all（standard + pro + aura）',
    '  --chrome     Chrome/Chromium/Edge 可执行文件（默认 CHROME_BIN 或各探针自动查找）',
    '  --timeout-ms 透传给浏览器探针的单步等待超时（默认由各探针决定）',
    '  --dist-root  指定构建输出根目录并保留；默认系统临时目录（成功后清理）',
    '  --json-out   可选，写入本次运行摘要 JSON',
    '  --help       查看说明',
  ].join('\n')
}

function parseArgs(argv) {
  const args = {
    edition: 'all',
    chrome: '',
    timeoutMs: 0,
    distRoot: '',
    jsonOut: '',
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--edition') {
      const value = argv[++i]
      if (value === 'all' || EDITIONS.includes(value)) args.edition = value
      else throw new UsageError(`--edition 仅支持 all|standard|pro|aura，收到: ${value ?? '(空)'}`)
    } else if (a === '--chrome') {
      args.chrome = argv[++i] || ''
      if (!args.chrome) throw new UsageError('--chrome 缺少路径')
    } else if (a === '--timeout-ms') {
      const value = Number(argv[++i])
      if (!Number.isFinite(value) || value <= 0) throw new UsageError('--timeout-ms 必须是正数')
      args.timeoutMs = value
    } else if (a === '--dist-root') {
      const value = argv[++i] || ''
      if (!value) throw new UsageError('--dist-root 缺少目录')
      args.distRoot = path.resolve(value)
    } else if (a === '--json-out') {
      const value = argv[++i] || ''
      if (!value) throw new UsageError('--json-out 缺少路径')
      args.jsonOut = path.resolve(value)
    } else if (a === '--help' || a === '-h') {
      console.log(usage())
      process.exit(0)
    } else {
      throw new UsageError(`未知参数: ${a}`)
    }
  }
  return args
}

class UsageError extends Error {}

function selectedEditions(value) {
  return value === 'all' ? [...EDITIONS] : [value]
}

function buildMode(edition) {
  return edition === 'standard' ? '' : edition
}

function runStep(step, runState) {
  console.log(`\n▶ ${step.name}`)
  const startedAt = Date.now()
  const res = spawnSync(step.command, step.args, {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    windowsHide: true,
    env: process.env,
  })
  const durationMs = Date.now() - startedAt
  const status = res.error ? 1 : (res.status ?? 1)
  runState.steps.push({
    name: step.name,
    command: [step.command, ...step.args].join(' '),
    status: status === 0 ? 'passed' : 'failed',
    exitCode: status,
    durationMs,
  })
  if (res.error) {
    console.error(`✗ ${step.name}: ${res.error.message}`)
  }
  if (status !== 0) {
    console.error(`✗ ${step.name} 失败（exit ${status}，${(durationMs / 1000).toFixed(2)}s）`)
    return false
  }
  console.log(`✓ ${step.name}（${(durationMs / 1000).toFixed(2)}s）`)
  return true
}

function makeBuildStep(edition, outDir) {
  const args = [VITE_BIN, 'build', '--outDir', outDir, '--emptyOutDir']
  const mode = buildMode(edition)
  if (mode) args.push('--mode', mode)
  return {
    name: `构建 ${edition} 前端 dist`,
    command: process.execPath,
    args,
  }
}

function makeProbeStep(name, script, baseArgs, args) {
  const argv = [path.join(REPO_ROOT, 'scripts', script), ...baseArgs]
  if (args.chrome) argv.push('--chrome', args.chrome)
  if (args.timeoutMs) argv.push('--timeout-ms', String(args.timeoutMs))
  return { name, command: process.execPath, args: argv }
}

function buildSteps(editions, args, distDirs) {
  const builds = []
  const probes = []
  for (const edition of editions) {
    builds.push(makeBuildStep(edition, distDirs[edition]))
  }
  if (editions.includes('standard')) {
    const dist = distDirs.standard
    probes.push(makeProbeStep('启动冒烟自检', 'check-startup-smoke.mjs', ['--self-test'], args))
    probes.push(makeProbeStep('标准版启动冒烟', 'check-startup-smoke.mjs', ['--dist', dist], args))
    probes.push(makeProbeStep('标准版主界面核心流程', 'check-core-flows.mjs', ['--dist', dist], args))
    probes.push(
      makeProbeStep('标准版小窗布局', 'check-mini-layout.mjs', ['--edition', 'standard', '--dist', dist], args)
    )
  }
  if (editions.includes('pro')) {
    probes.push(
      makeProbeStep('Pro 小窗布局', 'check-mini-layout.mjs', ['--edition', 'pro', '--dist', distDirs.pro], args)
    )
  }
  if (editions.includes('aura')) {
    probes.push(
      makeProbeStep('Aura 小窗布局', 'check-mini-layout.mjs', ['--edition', 'aura', '--dist', distDirs.aura], args)
    )
    probes.push(makeProbeStep('Aura Mini↔歌词流程', 'check-aura-flows.mjs', ['--dist', distDirs.aura], args))
  }
  return { builds, probes }
}

function writeSummary(jsonOut, runState) {
  if (!jsonOut) return
  try {
    mkdirSync(path.dirname(jsonOut), { recursive: true })
    writeFileSync(jsonOut, `${JSON.stringify(runState, null, 2)}\n`, 'utf8')
  } catch (err) {
    console.error(`写 JSON 摘要失败（不影响退出码）: ${err.message}`)
  }
}

function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (err) {
    console.error(err.message)
    console.error(usage())
    process.exit(2)
  }
  if (!existsSync(VITE_BIN)) {
    console.error(`未找到 Vite CLI: ${VITE_BIN}（请先安装依赖）`)
    process.exit(2)
  }

  const editions = selectedEditions(args.edition)
  const root = args.distRoot || mkdtempSync(path.join(tmpdir(), 'jlocal-probe-matrix-'))
  const distDirs = Object.fromEntries(editions.map((edition) => [edition, path.join(root, edition)]))
  const persistentRoot = Boolean(args.distRoot)
  if (persistentRoot) mkdirSync(root, { recursive: true })

  const startedAt = Date.now()
  const runState = {
    ok: false,
    edition: args.edition,
    editions,
    distRoot: root,
    retainedBuilds: persistentRoot,
    startedAt: new Date(startedAt).toISOString(),
    totalMs: 0,
    steps: [],
  }
  const { builds, probes } = buildSteps(editions, args, distDirs)
  let ok = true

  console.log(`统一浏览器探针矩阵：${editions.join(' / ')}；构建目录 ${root}`)
  for (const step of builds) {
    if (!runStep(step, runState)) {
      ok = false
      break
    }
  }
  if (ok) {
    for (const step of probes) {
      if (!runStep(step, runState)) {
        ok = false
        break
      }
    }
  }

  runState.ok = ok
  runState.totalMs = Date.now() - startedAt
  runState.retainedBuilds = persistentRoot || !ok
  writeSummary(args.jsonOut, runState)

  if (ok) {
    if (!persistentRoot) rmSync(root, { recursive: true, force: true })
    console.log(`\n✅ 探针矩阵通过（${editions.join(' / ')}，${(runState.totalMs / 1000).toFixed(2)}s）`)
    process.exit(0)
  }
  console.error(`\n❌ 探针矩阵失败（${(runState.totalMs / 1000).toFixed(2)}s）；构建产物保留在 ${root}`)
  process.exit(1)
}

main()
