#!/usr/bin/env node
/**
 * Rust 侧统一校验：fmt --check + clippy(-D warnings) + test(离线, bin jlocal)。
 * 跨平台 Node 入口，替代原 check-rust.sh 的 bash 依赖；Windows / macOS / CI 共用。
 *
 * 用法：
 *   node scripts/check-rust.mjs                # 标准版（保持原 check:rust 口径）
 *   node scripts/check-rust.mjs --all-editions # 标准 / Pro / Aura 三版 clippy + test
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDir, '..')
const manifestPath = 'src-tauri/Cargo.toml'
const cargo = process.env.CARGO || 'cargo'
const allEditions = process.argv.includes('--all-editions')

const env = { ...process.env }
if (!env.CARGO_NET_OFFLINE) env.CARGO_NET_OFFLINE = 'true'

// tauri::generate_context!() 在编译期校验 frontendDist("../dist") 是否存在。
// CI 会先构建 dist；本地新 worktree 可能尚未生成，缺失时先执行一次前端构建。
if (!fs.existsSync(path.join(projectRoot, 'dist', 'index.html'))) {
  const viteBin = path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js')
  console.log('==> [0] dist/index.html 不存在，先执行前端构建以满足 tauri::generate_context!()')
  const buildResult = spawnSync(process.execPath, [viteBin, 'build'], {
    cwd: projectRoot,
    stdio: 'inherit',
    env,
  })
  if (buildResult.error || buildResult.status !== 0) {
    console.error(`❌ 前端构建失败：${buildResult.error?.message || `exit ${buildResult.status}`}`)
    process.exit(1)
  }
  console.log('✅ 前端构建完成（dist/）')
}

const fmtStep = {
  label: 'cargo fmt --check',
  args: ['fmt', '--check', '--manifest-path', manifestPath],
  ok: 'fmt 通过',
  fail: 'fmt 未通过',
}

const editionConfigs = allEditions
  ? [
      { key: 'standard', label: '标准版', featureArgs: [] },
      { key: 'pro', label: 'Pro 版', featureArgs: ['--features', 'pro-formats'] },
      { key: 'aura', label: 'Aura 版', featureArgs: ['--features', 'aura-beta'] },
    ]
  : [{ key: 'standard', label: '', featureArgs: [] }]

const steps = [fmtStep]
for (const edition of editionConfigs) {
  const prefix = edition.label ? `[${edition.key}] ` : ''
  steps.push({
    label: `${prefix}cargo clippy --all-targets${edition.featureArgs.length ? ` ${edition.featureArgs.join(' ')}` : ''} -- -D warnings (offline=${env.CARGO_NET_OFFLINE})`,
    args: [
      'clippy',
      '--manifest-path',
      manifestPath,
      '--all-targets',
      ...edition.featureArgs,
      '--',
      '-D',
      'warnings',
    ],
    ok: `${prefix}clippy 通过`,
    fail: `${prefix}clippy 未通过`,
  })
  steps.push({
    label: `${prefix}cargo test --bin jlocal${edition.featureArgs.length ? ` ${edition.featureArgs.join(' ')}` : ''} (offline=${env.CARGO_NET_OFFLINE})`,
    args: ['test', '--manifest-path', manifestPath, '--bin', 'jlocal', ...edition.featureArgs],
    ok: `${prefix}Rust 测试通过`,
    fail: `${prefix}Rust 测试未通过`,
  })
}

let failed = 0
steps.forEach((step, index) => {
  console.log(`==> [${index + 1}/${steps.length}] ${step.label}`)
  const result = spawnSync(cargo, step.args, {
    cwd: projectRoot,
    stdio: 'inherit',
    env,
  })
  if (result.error) {
    failed += 1
    console.error(`❌ ${step.fail}: ${result.error.message}`)
    return
  }
  if (result.status !== 0) {
    failed += 1
    console.error(`❌ ${step.fail}`)
    return
  }
  console.log(`✅ ${step.ok}`)
})

if (failed > 0) {
  console.error(`❌ check:rust 存在未通过项（${failed}/${steps.length}）`)
  process.exit(1)
}
console.log(`✅ check:rust 全部通过${allEditions ? '（标准 / Pro / Aura）' : ''}`)
