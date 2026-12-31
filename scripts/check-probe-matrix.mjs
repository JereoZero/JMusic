#!/usr/bin/env node
/**
 * 统一浏览器探针矩阵（标准 / Pro / Aura）
 *
 * 从当前仓库前端源码构建三个版次的临时 dist（不覆盖仓库 dist/），依次执行：
 *   - 启动冒烟自测 + 标准版启动冒烟
 *   - 主界面核心流程（标准版）
 *   - 歌词布局探针（标准版 classic 歌词1 + style 6 歌词6）
 *   - 小窗布局探针（标准 / Pro / Aura）
 *   - Aura Mini↔歌词流程探针
 *
 * 用法:
 *   node scripts/check-probe-matrix.mjs [--edition all|standard|pro|aura]
 *     [--chrome <path>] [--timeout-ms <ms>] [--dist-root <dir>] [--json-out <json>]
 *   node scripts/check-probe-matrix.mjs --self-test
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
const LAYOUT_PROBE_DEFAULT_TIMEOUT_MS = 30000

function usage() {
  return [
    'usage: node scripts/check-probe-matrix.mjs [--edition all|standard|pro|aura]',
    '       [--chrome <path>] [--timeout-ms <ms>] [--dist-root <dir>] [--json-out <json>]',
    '       [--self-test]',
    '',
    '  --edition    运行范围，默认 all（standard + pro + aura）',
    '  --chrome     Chrome/Chromium/Edge 可执行文件（默认 CHROME_BIN 或各探针自动查找）',
    '  --timeout-ms 透传给浏览器探针的单步等待超时（默认由各探针决定；标准版歌词布局探针默认 30000ms）',
    '  --dist-root  指定构建输出根目录并保留；默认系统临时目录（成功后清理）',
    '  --json-out   可选，写入本次运行摘要 JSON',
    '  --self-test  仅校验步骤计划与失败传播，不启动浏览器',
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
    selfTest: false,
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
    } else if (a === '--self-test') {
      args.selfTest = true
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

function runStepPlan(steps, runState, runner = runStep) {
  for (const step of steps) {
    if (!runner(step, runState)) return false
  }
  return true
}

function matrixExitCode(ok) {
  return ok ? 0 : 1
}

function findLayoutSteps(steps) {
  return steps.filter((step) => path.basename(step.args[0]) === 'check-lyrics-layout.mjs')
}

function getArgValue(args, flag) {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}

function runSelfTest() {
  const failures = []
  let total = 0
  const check = (label, condition, detail = '') => {
    total += 1
    const ok = Boolean(condition)
    console.log(`${ok ? '✅' : '❌'} 自测：${label}${detail ? ` — ${detail}` : ''}`)
    if (!ok) failures.push(`${label}${detail ? `（${detail}）` : ''}`)
  }

  const fakeRoot = path.join(tmpdir(), 'jlocal-probe-matrix-selftest')
  const fakeDist = {
    standard: path.join(fakeRoot, 'standard'),
    pro: path.join(fakeRoot, 'pro'),
    aura: path.join(fakeRoot, 'aura'),
  }
  const planArgs = { chrome: '', timeoutMs: 0 }
  const standardPlan = buildSteps(['standard'], planArgs, fakeDist)
  const standardLayout = findLayoutSteps(standardPlan.probes)
  const classicStep = standardLayout.find((step) => getArgValue(step.args, '--style') === 'classic')
  const style6Step = standardLayout.find((step) => getArgValue(step.args, '--style') === '6')

  check(
    'standard 步骤计划包含按顺序执行的两条歌词布局步骤',
    standardLayout.length === 2 &&
      classicStep &&
      style6Step &&
      standardPlan.probes.indexOf(classicStep) < standardPlan.probes.indexOf(style6Step) &&
      classicStep.name.includes('歌词1') &&
      style6Step.name.includes('歌词6'),
    `步骤=${standardLayout.map((step) => step.name).join(' → ') || '无'}`
  )
  check(
    '两条布局步骤使用矩阵临时标准 dist（非仓库 dist/）',
    Boolean(
      classicStep &&
      style6Step &&
      getArgValue(classicStep.args, '--dist') === fakeDist.standard &&
      getArgValue(style6Step.args, '--dist') === fakeDist.standard
    ),
    classicStep && style6Step ? `--dist ${getArgValue(classicStep.args, '--dist')}` : '缺少布局步骤'
  )
  check(
    '两条布局步骤默认启动等待 30000ms',
    Boolean(
      classicStep &&
      style6Step &&
      getArgValue(classicStep.args, '--timeout-ms') === String(LAYOUT_PROBE_DEFAULT_TIMEOUT_MS) &&
      getArgValue(style6Step.args, '--timeout-ms') === String(LAYOUT_PROBE_DEFAULT_TIMEOUT_MS)
    ),
    `classic=${classicStep ? getArgValue(classicStep.args, '--timeout-ms') : '缺失'} style6=${style6Step ? getArgValue(style6Step.args, '--timeout-ms') : '缺失'}`
  )

  const allPlan = buildSteps(['standard', 'pro', 'aura'], planArgs, fakeDist)
  const allLayout = findLayoutSteps(allPlan.probes)
  check(
    'all 步骤计划同样包含 classic 与 style 6 两条布局步骤',
    allLayout.length === 2 &&
      allLayout.some(
        (step) =>
          getArgValue(step.args, '--style') === 'classic' &&
          getArgValue(step.args, '--dist') === fakeDist.standard
      ) &&
      allLayout.some(
        (step) =>
          getArgValue(step.args, '--style') === '6' &&
          getArgValue(step.args, '--dist') === fakeDist.standard
      ),
    `步骤数=${allLayout.length}`
  )

  const proPlan = buildSteps(['pro'], planArgs, fakeDist)
  const auraPlan = buildSteps(['aura'], planArgs, fakeDist)
  check(
    '仅 pro / aura 不包含标准版歌词布局步骤',
    findLayoutSteps(proPlan.probes).length === 0 &&
      findLayoutSteps(auraPlan.probes).length === 0 &&
      !proPlan.probes.some((step) => step.args.includes(fakeDist.standard)) &&
      !auraPlan.probes.some((step) => step.args.includes(fakeDist.standard)),
    `pro=${findLayoutSteps(proPlan.probes).length} aura=${findLayoutSteps(auraPlan.probes).length}`
  )

  const overridePlan = buildSteps(['standard'], { chrome: '', timeoutMs: 45000 }, fakeDist)
  const overrideLayout = findLayoutSteps(overridePlan.probes)
  check(
    '矩阵命令行 --timeout-ms 可覆盖布局探针默认等待',
    overrideLayout.length === 2 &&
      overrideLayout.every((step) => getArgValue(step.args, '--timeout-ms') === '45000'),
    `timeout=${overrideLayout.map((step) => getArgValue(step.args, '--timeout-ms')).join('/')}`
  )

  const realFailState = { steps: [] }
  const realFailOk = runStep(
    { name: '自测：模拟失败子步骤', command: process.execPath, args: ['-e', 'process.exit(7)'] },
    realFailState
  )
  check(
    '子步骤非零退出被判定为失败',
    realFailOk === false &&
      realFailState.steps.length === 1 &&
      realFailState.steps[0].status === 'failed' &&
      realFailState.steps[0].exitCode === 7,
    `ok=${realFailOk} exit=${realFailState.steps[0]?.exitCode}`
  )

  const mockState = { steps: [] }
  const seen = []
  const mockOk = runStepPlan(
    [{ name: '步骤1' }, { name: '步骤2（模拟失败）' }, { name: '步骤3' }],
    mockState,
    (step, state) => {
      seen.push(step.name)
      const failed = step.name.includes('模拟失败')
      state.steps.push({
        name: step.name,
        status: failed ? 'failed' : 'passed',
        exitCode: failed ? 1 : 0,
        durationMs: 1,
        command: 'mock',
      })
      return !failed
    }
  )
  check(
    '任一步骤失败时短路并令矩阵整体失败',
    mockOk === false &&
      seen.length === 2 &&
      mockState.steps.length === 2 &&
      matrixExitCode(mockOk) === 1 &&
      matrixExitCode(true) === 0,
    `seen=${seen.join(' → ')} exitCode=${matrixExitCode(mockOk)}`
  )

  if (failures.length === 0) {
    console.log(`✅ 探针矩阵自测通过（${total}/${total}）`)
    return true
  }
  console.error(`❌ 探针矩阵自测失败（${failures.length}/${total}）：`)
  for (const failure of failures) console.error(`   - ${failure}`)
  return false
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

function makeProbeStep(name, script, baseArgs, args, defaultTimeoutMs = 0) {
  const argv = [path.join(REPO_ROOT, 'scripts', script), ...baseArgs]
  if (args.chrome) argv.push('--chrome', args.chrome)
  const timeoutMs = args.timeoutMs || defaultTimeoutMs
  if (timeoutMs) argv.push('--timeout-ms', String(timeoutMs))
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
    probes.push(
      makeProbeStep('标准版主界面核心流程', 'check-core-flows.mjs', ['--dist', dist], args)
    )
    probes.push(
      makeProbeStep(
        '标准版小窗布局',
        'check-mini-layout.mjs',
        ['--edition', 'standard', '--dist', dist],
        args
      )
    )
    probes.push(
      makeProbeStep(
        '标准版歌词1布局（classic）',
        'check-lyrics-layout.mjs',
        ['--style', 'classic', '--dist', dist],
        args,
        LAYOUT_PROBE_DEFAULT_TIMEOUT_MS
      )
    )
    probes.push(
      makeProbeStep(
        '标准版歌词6布局（style 6）',
        'check-lyrics-layout.mjs',
        ['--style', '6', '--dist', dist],
        args,
        LAYOUT_PROBE_DEFAULT_TIMEOUT_MS
      )
    )
  }
  if (editions.includes('pro')) {
    probes.push(
      makeProbeStep(
        'Pro 小窗布局',
        'check-mini-layout.mjs',
        ['--edition', 'pro', '--dist', distDirs.pro],
        args
      )
    )
  }
  if (editions.includes('aura')) {
    probes.push(
      makeProbeStep(
        'Aura 小窗布局',
        'check-mini-layout.mjs',
        ['--edition', 'aura', '--dist', distDirs.aura],
        args
      )
    )
    probes.push(
      makeProbeStep('Aura Mini↔歌词流程', 'check-aura-flows.mjs', ['--dist', distDirs.aura], args)
    )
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
  if (args.selfTest) {
    process.exit(matrixExitCode(runSelfTest()))
  }
  if (!existsSync(VITE_BIN)) {
    console.error(`未找到 Vite CLI: ${VITE_BIN}（请先安装依赖）`)
    process.exit(2)
  }

  const editions = selectedEditions(args.edition)
  const root = args.distRoot || mkdtempSync(path.join(tmpdir(), 'jlocal-probe-matrix-'))
  const distDirs = Object.fromEntries(
    editions.map((edition) => [edition, path.join(root, edition)])
  )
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

  console.log(`统一浏览器探针矩阵：${editions.join(' / ')}；构建目录 ${root}`)
  let ok = runStepPlan(builds, runState)
  if (ok) ok = runStepPlan(probes, runState)

  runState.ok = ok
  runState.totalMs = Date.now() - startedAt
  runState.retainedBuilds = persistentRoot || !ok
  writeSummary(args.jsonOut, runState)

  if (ok) {
    if (!persistentRoot) rmSync(root, { recursive: true, force: true })
    console.log(
      `\n✅ 探针矩阵通过（${editions.join(' / ')}，${(runState.totalMs / 1000).toFixed(2)}s）`
    )
    process.exit(matrixExitCode(true))
  }
  console.error(
    `\n❌ 探针矩阵失败（${(runState.totalMs / 1000).toFixed(2)}s）；构建产物保留在 ${root}`
  )
  process.exit(matrixExitCode(false))
}

main()
