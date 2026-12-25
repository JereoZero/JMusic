#!/usr/bin/env node
/**
 * S9-11 性能量化与收口门禁：评估器
 *
 * 输入：
 *   - perf.sh quick 产出的 baseline.json（data.coldStart / data.resources）
 *   - scan-bench.sh quick 产出的 report.json（metrics.coldScan / warmScan / refreshSubset / importFolder）
 * 输出：
 *   - gate-report.md / gate-report.json（逐项 baseline / current / delta / limit / PASS-WARN-FAIL）
 *   - 退出码：0 全部 PASS/WARN；1 存在 FAIL；2 参数/文件错误
 *
 * 只做同类型 quick 对比（快速对快速、完整对完整）；不新增重型基准。
 * 列表/歌词滚动等交互体验不进入自动阈值，由 GATE 文档中的收口前人工检查清单签收。
 *
 * 用法:
 *   node scripts/perf-gate.mjs evaluate --baseline-app <json> --current-app <json> \
 *     --baseline-scan <json> --current-scan <json> [--tag <名>] [--out-dir <dir>] [--note <文本>]
 *   node scripts/perf-gate.mjs self-test [--baseline-app <json>] [--baseline-scan <json>]
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
function resolvePerfDir() {
  if (process.env.JLOCAL_PERF_DIR) return process.env.JLOCAL_PERF_DIR
  for (const cand of [path.resolve(REPO_ROOT, '..', 'perf'), path.resolve(REPO_ROOT, '..', '..', 'perf'), '/Users/jz/J/mus1/Jlocal/perf']) {
    if (existsSync(path.join(cand, 'bin', 'perf.sh'))) return cand
  }
  return path.resolve(REPO_ROOT, '..', 'perf')
}
const DEFAULT_PERF_DIR = resolvePerfDir()

/** 回归阈值：current <= baseline * factor + add 视为通过。quick 噪声大，阈值取宽，只拦截明显回退。 */
export const RULES = {
  app: [
    { key: 'coldStart.medianMs', label: '冷启动中位数', unit: 'ms', factor: 1.6, add: 250 },
    { key: 'coldStart.p95Ms', label: '冷启动 P95', unit: 'ms', factor: 1.5, add: 400 },
    { key: 'resources.rssMb.peak', label: 'RSS 峰值', unit: 'MB', factor: 1.25, add: 30 },
    { key: 'resources.cpuPct.avg', label: 'CPU 中位', unit: '%', factor: 1.6, add: 10 },
  ],
  scan: [
    { key: 'coldScan.ms', label: '冷扫描', unit: 'ms', factor: 1.8, add: 15 },
    { key: 'warmScan.ms', label: '热扫描（增量）', unit: 'ms', factor: 1.8, add: 15 },
    { key: 'refreshSubset.ms', label: '刷新子集', unit: 'ms', factor: 1.8, add: 15 },
    { key: 'importFolder.ms', label: '文件夹导入', unit: 'ms', factor: 1.8, add: 15 },
  ],
}

export const MANUAL_CHECKLIST = [
  '歌曲列表快速滚动 / 拖动播放进度条：无卡顿、无明显掉帧（S1-10）',
  '全屏歌词样式 2 滚动：冷启动首次与预热后均流畅（S3-10）',
  '歌词界面/列表/专辑/歌手页点击「正在播放」或「回到正在播放」：平滑定位、可被手动滚动中断（S1-12、S3-11）',
  '专辑/歌手/歌单 EntityRail 点击选中：有明确动效反馈，不再瞬间跳停（S1-12）',
  '主播放键 /「播放全部」/ 封面播放箭头：悬停与按压反馈一致且幅度足够（S4-10、S4-11）',
  '侧栏收起后悬停「喜欢」「设置」等按钮：Tooltip 稳定出现（S1-11）',
  '启动与切换界面：无明显加载等待/大片空白（S5-14）',
]

function getValue(obj, keyPath) {
  return keyPath.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
}

function unwrapApp(raw) {
  const data = raw?.data ?? raw
  if (!data || typeof data !== 'object') throw new Error('无效的 baseline.json')
  return data
}

function unwrapScan(raw) {
  if (!raw?.metrics || typeof raw.metrics !== 'object') throw new Error('无效的 scan report.json')
  return raw
}

function round(n, unit) {
  if (n == null || Number.isNaN(n)) return 'N/A'
  const digits = unit === '%' ? 1 : unit === 'MB' ? 1 : 1
  return Number(n).toFixed(digits)
}

function compareGroups(baseData, curData, rules, group) {
  const checks = []
  for (const rule of rules) {
    const b = getValue(baseData, rule.key)
    const c = getValue(curData, rule.key)
    const limit = b == null ? null : b * rule.factor + rule.add
    let status = 'PASS'
    let reason = ''
    if (typeof b !== 'number' || typeof c !== 'number') {
      status = 'FAIL'
      reason = '基线或当前缺少该指标'
    } else if (c > limit) {
      status = 'FAIL'
      reason = `超过阈值 ${round(limit, rule.unit)} ${rule.unit}`
    } else if (c > b * 1.25 + rule.add * 0.25) {
      status = 'WARN'
      reason = '接近阈值（仅提示，不判失败）'
    }
    const delta = typeof b === 'number' && typeof c === 'number' ? c - b : null
    checks.push({
      group,
      metric: rule.key,
      label: rule.label,
      unit: rule.unit,
      baseline: b,
      current: c,
      delta,
      limit,
      status,
      reason,
    })
  }
  return checks
}

export function evaluateGate({ baselineApp, currentApp, baselineScan, currentScan }) {
  const bAppRaw = JSON.parse(readFileSync(baselineApp, 'utf8'))
  const cAppRaw = JSON.parse(readFileSync(currentApp, 'utf8'))
  const bScanRaw = JSON.parse(readFileSync(baselineScan, 'utf8'))
  const cScanRaw = JSON.parse(readFileSync(currentScan, 'utf8'))
  const bApp = unwrapApp(bAppRaw)
  const cApp = unwrapApp(cAppRaw)
  const bScan = unwrapScan(bScanRaw)
  const cScan = unwrapScan(cScanRaw)

  const conditions = []
  if (!!bApp.meta?.quick !== !!cApp.meta?.quick) {
    conditions.push('FAIL: 冷启动基线与当前 quick/完整口径不一致')
  } else {
    conditions.push(
      `OK: 冷启动口径一致（${bApp.meta?.quick ? 'quick 快速指标' : '完整基线'}），基线 ${bApp.meta?.version || 'N/A'} → 当前 ${cApp.meta?.version || 'N/A'}`
    )
  }
  if (bScan.meta?.mode !== 'quick' || cScan.meta?.mode !== 'quick') {
    conditions.push(
      `FAIL: 扫描基准须同为 quick（基线=${bScan.meta?.mode || 'N/A'}，当前=${cScan.meta?.mode || 'N/A'}）`
    )
  } else {
    conditions.push(
      `OK: 扫描基准口径一致（quick 快速指标），基线 ${bScan.meta?.tag || bScan.meta?.commit || 'N/A'} → 当前 ${cScan.meta?.tag || cScan.meta?.commit || 'N/A'}`
    )
  }
  const bMachine = `${bApp.meta?.model || ''}/${bApp.meta?.arch || ''}/${bApp.meta?.os || ''}`
  const cMachine = `${cApp.meta?.model || ''}/${cApp.meta?.arch || ''}/${cApp.meta?.os || ''}`
  if (bMachine !== cMachine) conditions.push(`WARN: 机器/系统条件不同（基线 ${bMachine}，当前 ${cMachine}）`)

  const checks = [
    ...compareGroups(bApp, cApp, RULES.app, 'app'),
    ...compareGroups(bScan.metrics, cScan.metrics, RULES.scan, 'scan'),
  ]
  const conditionFail = conditions.some((c) => c.startsWith('FAIL'))
  const failed = checks.filter((c) => c.status === 'FAIL')
  const warned = checks.filter((c) => c.status === 'WARN')

  const report = {
    task: 'S9-11',
    generatedAt: new Date().toISOString(),
    baselineApp,
    currentApp,
    baselineScan,
    currentScan,
    appMeta: { baseline: bApp.meta || {}, current: cApp.meta || {} },
    scanMeta: { baseline: bScan.meta || {}, current: cScan.meta || {} },
    conditions,
    checks,
    checklist: MANUAL_CHECKLIST.map((item) => ({ item, status: '待人工实机验收' })),
    summary: {
      pass: !conditionFail && failed.length === 0,
      passCount: checks.length - failed.length - warned.length,
      warnCount: warned.length,
      failCount: failed.length + (conditionFail ? 1 : 0),
    },
  }
  return report
}

function buildMarkdown(report, note = '') {
  const lines = []
  lines.push(`# JlocalMusic 性能收口门禁报告（S9-11）`)
  lines.push('')
  lines.push(`- 生成时间：${report.generatedAt}`)
  lines.push(`- 结论：**${report.summary.pass ? 'PASS（自动指标通过）' : 'FAIL（存在自动指标回退）'}**`)
  lines.push(`- 统计：PASS ${report.summary.passCount} / WARN ${report.summary.warnCount} / FAIL ${report.summary.failCount}`)
  lines.push(`- 基线冷启动：${report.baselineApp}`)
  lines.push(`- 当前冷启动：${report.currentApp}`)
  lines.push(`- 基线扫描：${report.baselineScan}`)
  lines.push(`- 当前扫描：${report.currentScan}`)
  if (note) lines.push(`- 备注：${note}`)
  lines.push('')
  lines.push('## 口径与条件')
  lines.push('')
  for (const c of report.conditions) lines.push(`- ${c}`)
  lines.push('')
  lines.push('## 自动对比结果')
  lines.push('')
  lines.push('| 组 | 指标 | 基线 | 当前 | 差值 | 阈值上限 | 状态 | 说明 |')
  lines.push('|---|---|---:|---:|---:|---:|---|---|')
  for (const c of report.checks) {
    const delta = c.delta == null ? 'N/A' : `${c.delta >= 0 ? '+' : ''}${round(c.delta, c.unit)} ${c.unit}`
    lines.push(
      `| ${c.group === 'app' ? '冷启动/RSS/CPU' : '扫描/刷新/导入'} | ${c.label} | ${round(c.baseline, c.unit)} ${c.unit} | ${round(c.current, c.unit)} ${c.unit} | ${delta} | ${round(c.limit, c.unit)} ${c.unit} | ${c.status} | ${c.reason || '—'} |`
    )
  }
  lines.push('')
  lines.push('> 阈值公式：`阈值 = 基线 × factor + add`；quick 样本少、噪声大，阈值只用于拦截明显回退；完整 `measure` 仍仅在用户明确要求时运行。')
  lines.push('')
  lines.push('## 收口前关键交互检查清单（人工实机签收，不进入自动阈值）')
  lines.push('')
  for (const item of report.checklist) lines.push(`- [ ] ${item.item}`)
  lines.push('')
  lines.push('> 执行说明：列表/歌词滚动等体验指标按现有口径不纳入自动基线；此清单由验收人实机确认后，在最终汇报里注明通过/未通过。')
  lines.push('')
  return `${lines.join('\n')}\n`
}

function parseArgs(argv) {
  const a = { _: [], opts: {} }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (k.startsWith('--')) {
      const key = k.slice(2)
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) a.opts[key] = true
      else {
        a.opts[key] = next
        i++
      }
    } else a._.push(k)
  }
  return a
}

function defaultPaths() {
  const baseApp = path.join(DEFAULT_PERF_DIR, 'results', '1.7.9-quick', 'baseline.json')
  const baseScan179 = path.join(DEFAULT_PERF_DIR, 'results', '1.7.9-scan-quick', 'report.json')
  const baseScan178 = path.join(DEFAULT_PERF_DIR, 'results', '1.7.8-scan-quick', 'report.json')
  const baseScan = existsSync(baseScan179) ? baseScan179 : baseScan178
  return { baseApp, baseScan }
}

function runSelfTest(opts) {
  const defaults = defaultPaths()
  const baselineApp = path.resolve(opts['baseline-app'] || defaults.baseApp)
  const baselineScan = path.resolve(opts['baseline-scan'] || defaults.baseScan)
  if (!existsSync(baselineApp) || !existsSync(baselineScan)) {
    console.error(`❌ 自测缺少 1.7.9 基线：${baselineApp} / ${baselineScan}`)
    return 2
  }
  const appRaw = JSON.parse(readFileSync(baselineApp, 'utf8'))
  const scanRaw = JSON.parse(readFileSync(baselineScan, 'utf8'))
  const appData = unwrapApp(appRaw)
  const scanData = unwrapScan(scanRaw)

  // 1) 基线 vs 自身：应全部 PASS
  const same = evaluateGate({
    baselineApp,
    currentApp: baselineApp,
    baselineScan,
    currentScan: baselineScan,
  })
  const sameOk = same.summary.pass && same.summary.failCount === 0
  console.log(`✅ 1.7.9 基线校准（基线 vs 自身）：PASS=${sameOk}（${same.summary.passCount} 项通过）`)
  if (!sameOk) {
    for (const c of same.checks.filter((x) => x.status === 'FAIL')) console.log(`   FAIL ${c.metric}: ${c.reason}`)
  }

  // 2) 模拟回退：明显抬高指标 → 应全部 FAIL 且被报出
  const regressedApp = structuredClone(appRaw)
  const rApp = unwrapApp(regressedApp)
  rApp.meta = { ...(rApp.meta || {}), tag: 'simulated-regression-app' }
  rApp.coldStart.medianMs *= 3
  rApp.coldStart.p95Ms *= 2.5
  rApp.resources.rssMb.peak *= 2
  rApp.resources.cpuPct.avg *= 2.5
  const regressedScan = structuredClone(scanRaw)
  regressedScan.meta = { ...(regressedScan.meta || {}), tag: 'simulated-regression-scan' }
  const rm = regressedScan.metrics
  rm.coldScan.ms *= 4
  rm.warmScan.ms *= 3
  rm.refreshSubset.ms *= 3
  rm.importFolder.ms *= 3

  const tmpDir = path.join(DEFAULT_PERF_DIR, 'state', `_gate-selftest-${process.pid}`)
  mkdirSync(tmpDir, { recursive: true })
  const curAppFile = path.join(tmpDir, 'current-app.json')
  const curScanFile = path.join(tmpDir, 'current-scan.json')
  writeFileSync(curAppFile, JSON.stringify(regressedApp), 'utf8')
  writeFileSync(curScanFile, JSON.stringify(regressedScan), 'utf8')
  let regressed
  try {
    regressed = evaluateGate({
      baselineApp,
      currentApp: curAppFile,
      baselineScan,
      currentScan: curScanFile,
    })
  } finally {
    try {
      rmSync(tmpDir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
  const expectedFails = RULES.app.length + RULES.scan.length
  const actualFails = regressed.checks.filter((c) => c.status === 'FAIL').length
  const regressionReported = !regressed.summary.pass && actualFails === expectedFails
  console.log(`✅ 模拟回退检测：预期 ${expectedFails} 项 FAIL，实际报出 ${actualFails} 项（${regressionReported ? '成功报出' : '未完整报出'}）`)
  for (const c of regressed.checks.filter((x) => x.status === 'FAIL')) {
    console.log(`   - FAIL ${c.group}/${c.metric}: ${round(c.current, c.unit)} ${c.unit} > 阈值 ${round(c.limit, c.unit)} ${c.unit}`)
  }

  const ok = sameOk && regressionReported
  console.log(ok ? '✅ S9-11 门禁自测通过（1.7.9 基线校准 + 模拟回退可报出）' : '❌ S9-11 门禁自测失败')
  return ok ? 0 : 1
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const cmd = args._[0]
  if (cmd === 'self-test') {
    process.exit(runSelfTest(args.opts))
  }
  if (cmd !== 'evaluate') {
    console.error('usage: node scripts/perf-gate.mjs evaluate --baseline-app <json> --current-app <json> --baseline-scan <json> --current-scan <json> [--tag <名>] [--out-dir <dir>] [--note <text>]')
    console.error('       node scripts/perf-gate.mjs self-test [--baseline-app <json>] [--baseline-scan <json>]')
    process.exit(2)
  }
  const defaults = defaultPaths()
  const opts = args.opts
  const baselineApp = path.resolve(opts['baseline-app'] || defaults.baseApp)
  const currentApp = opts['current-app'] ? path.resolve(opts['current-app']) : ''
  const baselineScan = path.resolve(opts['baseline-scan'] || defaults.baseScan)
  const currentScan = opts['current-scan'] ? path.resolve(opts['current-scan']) : ''
  if (!currentApp || !currentScan) {
    console.error('❌ evaluate 需要 --current-app 与 --current-scan')
    process.exit(2)
  }
  for (const f of [baselineApp, currentApp, baselineScan, currentScan]) {
    if (!existsSync(f)) {
      console.error(`❌ 文件不存在: ${f}`)
      process.exit(2)
    }
  }
  const report = evaluateGate({ baselineApp, currentApp, baselineScan, currentScan })
  const tag = typeof opts.tag === 'string' ? opts.tag : 'gate-latest'
  const outDir = path.resolve(opts['out-dir'] || path.join(DEFAULT_PERF_DIR, 'results', tag))
  mkdirSync(outDir, { recursive: true })
  const note = typeof opts.note === 'string' ? opts.note : ''
  writeFileSync(path.join(outDir, 'gate-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  writeFileSync(path.join(outDir, 'gate-report.md'), buildMarkdown(report, note), 'utf8')
  console.log(`门禁结论：${report.summary.pass ? 'PASS' : 'FAIL'}（PASS ${report.summary.passCount} / WARN ${report.summary.warnCount} / FAIL ${report.summary.failCount}）`)
  for (const c of report.checks) {
    console.log(
      `  [${c.status}] ${c.group}/${c.label}: ${round(c.baseline, c.unit)} → ${round(c.current, c.unit)} ${c.unit}（阈值 ${round(c.limit, c.unit)}${c.reason ? `，${c.reason}` : ''}）`
    )
  }
  for (const cond of report.conditions) console.log(`  ${cond}`)
  console.log(`报告：${outDir}/gate-report.md`)
  console.log('提醒：自动指标不覆盖列表/歌词滚动体验，请按 gate-report.md 末尾的人工检查清单实机签收。')
  process.exit(report.summary.pass ? 0 : 1)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}