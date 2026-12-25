#!/usr/bin/env node
/**
 * 跨平台生成 TypeScript 类型文件（Windows / macOS / Linux 通用，不依赖 bash）。
 *
 * 通过 `cargo test export_bindings` 触发 ts-rs 的 #[ts(export)] 自动导出到
 * src-tauri/bindings/，再复制到前端 src/types/generated/ 目录供 import 引用。
 *
 * 缓存/跳过策略：
 *   - 对 src-tauri/src/**\/*.rs、Cargo.toml、Cargo.lock、本脚本内容计算 sha256，
 *     并把生成文件清单与内容 hash 写入 src-tauri/target/.ts-rs-types-cache.json。
 *   - 当输入未变化且所有生成文件仍与缓存一致时跳过 cargo test 导出。
 *   - 需要强制重新导出：`node scripts/generate-types.mjs --force`
 *     或设置环境变量 `JLOCAL_FORCE_GEN_TYPES=1`。
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.resolve(scriptDir, '..')
const srcTauriDir = path.join(projectDir, 'src-tauri')
const generatedDir = path.join(projectDir, 'src', 'types', 'generated')
const distDir = path.join(projectDir, 'dist')
const bindingsDir = path.join(srcTauriDir, 'bindings')
const cacheFile = path.join(srcTauriDir, 'target', '.ts-rs-types-cache.json')
const force = process.argv.includes('--force') || process.env.JLOCAL_FORCE_GEN_TYPES === '1'

console.log('Generating TypeScript types from Rust...')

// 1. 保证 dist/ 存在：tauri::generate_context!() 在编译期校验
//    tauri.conf.json 的 frontendDist("../dist")，缺失会导致 cargo test 编译失败。
//    真实构建时 vite 会覆盖该目录，占位内容不影响产物。
if (!existsSync(distDir)) {
  mkdirSync(distDir, { recursive: true })
  writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><title>placeholder</title>\n', 'utf8')
  console.log('Created placeholder dist/ (required by tauri::generate_context!)')
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

function collectRustSources(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      collectRustSources(fullPath, out)
    } else if (entry.isFile() && entry.name.endsWith('.rs')) {
      out.push(fullPath)
    }
  }
  return out
}

function computeInputHash() {
  const inputs = [
    path.join(scriptDir, 'generate-types.mjs'),
    path.join(srcTauriDir, 'Cargo.toml'),
    path.join(srcTauriDir, 'Cargo.lock'),
    ...collectRustSources(path.join(srcTauriDir, 'src')),
  ]
    .filter((filePath) => existsSync(filePath))
    .sort((a, b) => a.localeCompare(b))

  const hash = createHash('sha256')
  for (const filePath of inputs) {
    const relativePath = path.relative(projectDir, filePath).split(path.sep).join('/')
    hash.update(relativePath)
    hash.update('\0')
    hash.update(readFileSync(filePath))
    hash.update('\0')
  }
  return hash.digest('hex')
}

function readCache() {
  try {
    const parsed = JSON.parse(readFileSync(cacheFile, 'utf8'))
    if (typeof parsed?.inputHash !== 'string' || !Array.isArray(parsed.files)) return null
    return parsed
  } catch {
    return null
  }
}

function isCacheValid(inputHash, cache) {
  if (!cache || cache.inputHash !== inputHash || cache.files.length === 0) return false
  return cache.files.every((entry) => {
    if (typeof entry?.name !== 'string' || typeof entry?.sha256 !== 'string') return false
    const filePath = path.join(generatedDir, entry.name)
    return existsSync(filePath) && sha256File(filePath) === entry.sha256
  })
}

function writeCache(inputHash, fileNames) {
  const files = fileNames.map((name) => ({
    name,
    sha256: sha256File(path.join(generatedDir, name)),
  }))
  const payload = { version: 1, inputHash, files }
  mkdirSync(path.dirname(cacheFile), { recursive: true })
  writeFileSync(cacheFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

const inputHash = computeInputHash()
if (!force && isCacheValid(inputHash, readCache())) {
  console.log(`Types are up to date (input ${inputHash.slice(0, 12)}); skipping cargo test export_bindings.`)
  console.log('Run `node scripts/generate-types.mjs --force` or set JLOCAL_FORCE_GEN_TYPES=1 to force regeneration.')
  process.exit(0)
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

// 4. 仅在成功复制后写入缓存标记；失败时旧标记保留，下次会因输入 hash 不匹配而重试
writeCache(inputHash, generatedFiles)

console.log('Done! Types copied to src/types/generated/:')
for (const name of generatedFiles.sort()) console.log(name)