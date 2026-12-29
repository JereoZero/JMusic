#!/usr/bin/env node
/**
 * Aura Tauri 启动/构建入口：按平台追加 --config。
 *
 * 通用 Aura 配置不能写 app.windows：Tauri CLI 的 --config 会覆盖平台配置。
 * 因此 macOS 追加 tauri.aura.macos.conf.json，Windows 追加 tauri.aura.windows.conf.json：
 * 两端初始窗口都是 240×240 隐藏 Mini、标题 Aura (Beta)，不继承标准版 1200×750 / 900×600 下限；
 * Windows 额外保留 create=false / startup-mini.html / 无边框透明，并开启 maximizable 让歌词态可最大化。
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const action = process.argv[2]
if (action !== 'dev' && action !== 'build') {
  console.error('Usage: node scripts/tauri-aura.mjs <dev|build> [tauri args...]')
  process.exit(2)
}

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tauriCli = path.join(projectDir, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')
const args = [
  action,
  '--config',
  'src-tauri/tauri.aura.conf.json',
  ...(process.platform === 'darwin'
    ? ['--config', 'src-tauri/tauri.aura.macos.conf.json']
    : process.platform === 'win32'
      ? ['--config', 'src-tauri/tauri.aura.windows.conf.json']
      : []),
  '--features',
  'aura-beta',
  ...process.argv.slice(3),
]

if (process.env.JLOCAL_AURA_TAURI_PRINT_COMMAND === '1') {
  console.log(JSON.stringify({ command: process.execPath, args: [tauriCli, ...args] }))
  process.exit(0)
}

const child = spawn(process.execPath, [tauriCli, ...args], {
  cwd: projectDir,
  stdio: 'inherit',
})
child.on('error', (err) => {
  console.error(`[aura] 无法启动 Tauri CLI: ${err.message}`)
  process.exit(1)
})
child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
    return
  }
  process.exit(code ?? 1)
})
