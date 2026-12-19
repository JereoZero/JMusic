#!/usr/bin/env node
/**
 * 跨平台生成 TypeScript 类型文件（Windows / macOS / Linux 通用，不依赖 bash）。
 *
 * 通过 `cargo test export_bindings` 触发 ts-rs 的 #[ts(export)] 自动导出到
 * src-tauri/bindings/，再复制到前端 src/types/generated/ 目录供 import 引用。
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.resolve(scriptDir, '..')
const srcTauriDir = path.join(projectDir, 'src-tauri')
const generatedDir = path.join(projectDir, 'src', 'types', 'generated')
const distDir = path.join(projectDir, 'dist')
const bindingsDir = path.join(srcTauriDir, 'bindings')

console.log('Generating TypeScript types from Rust...')

// 1. 保证 dist/ 存在：tauri::generate_context!() 在编译期校验
//    tauri.conf.json 的 frontendDist("../dist")，缺失会导致 cargo test 编译失败。
//    真实构建时 vite 会覆盖该目录，占位内容不影响产物。
if (!existsSync(distDir)) {
  mkdirSync(distDir, { recursive: true })
  writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><title>placeholder</title>\n', 'utf8')
  console.log('Created placeholder dist/ (required by tauri::generate_context!)')
}

// 2. cargo test 触发 ts-rs 导出；先清空 bindings/ 避免残留
rmSync(bindingsDir, { recursive: true, force: true })
const result = spawnSync('cargo', ['test', 'export_bindings', '--', '--nocapture'], {
  cwd: srcTauriDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
})
if (result.error) {
  console.error(`ERROR: 无法运行 cargo: ${result.error.message}`)
  process.exit(1)
}
if (result.status !== 0) {
  console.error(`ERROR: cargo test export_bindings 失败（退出码 ${result.status ?? 'unknown'}）`)
  process.exit(result.status ?? 1)
}

// 3. 校验并复制到前端
if (!existsSync(bindingsDir)) {
  console.error('ERROR: bindings/ 目录未生成，请检查 ts-rs 的 #[ts(export)] 注解')
  process.exit(1)
}
const generatedFiles = readdirSync(bindingsDir).filter((name) => name.endsWith('.ts'))
if (generatedFiles.length === 0) {
  console.error('ERROR: bindings/ 目录为空，请检查 ts-rs 的 #[ts(export)] 注解')
  process.exit(1)
}

mkdirSync(generatedDir, { recursive: true })
for (const name of readdirSync(generatedDir)) {
  if (name.endsWith('.ts')) rmSync(path.join(generatedDir, name), { force: true })
}
for (const name of generatedFiles) {
  copyFileSync(path.join(bindingsDir, name), path.join(generatedDir, name))
}

console.log('Done! Types copied to src/types/generated/:')
for (const name of generatedFiles.sort()) console.log(name)
