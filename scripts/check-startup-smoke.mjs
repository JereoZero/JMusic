#!/usr/bin/env node
/**
 * S9-10 生产包启动冒烟回归（回归门禁，不接入日常 watch）
 *
 * 用真实生产构建 dist/（非 dev server）在无头 Chrome 中加载，检测：
 *   1. 未捕获异常 / 启动期 ReferenceError（如 1.7.9 循环依赖 TDZ 黑屏）
 *   2. #root 为空或没有任何可见文本（空白 / 纯黑页）
 *   3. 关键 UI 节点（默认侧栏 .sidebar-shell 与播放键 .pb-btn-play）缺失或不可见
 *
 * 用法:
 *   node scripts/check-startup-smoke.mjs [--dist dist] [--chrome /path] [--timeout-ms 12000]
 *   node scripts/check-startup-smoke.mjs --self-test
 *   node scripts/check-startup-smoke.mjs --screenshot /tmp/startup.png --json-out /tmp/startup.json
 *
 * 说明:
 *   - 仅提供最小 Tauri 桥接桩（metadata / invoke 默认值 / event 回调），让生产前端能在普通
 *     Chrome 中挂载；不会吞掉页面脚本自身的未捕获异常，TDZ 等启动错误仍会触发失败。
 *   - 不修改业务源码、不读写用户曲库/偏好；每次使用临时 Chrome profile 与本地静态服务器。
 *   - 仅用于收口/构建前检查（npm run check:startup），不接入 npm run check / watch。
 */

import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function parseArgs(argv) {
  const args = {
    dist: path.join(REPO_ROOT, 'dist'),
    chrome: process.env.CHROME_BIN || '',
    timeoutMs: 12000,
    expect: ['.sidebar-shell', '.pb-btn-play'],
    minText: 10,
    selfTest: false,
    screenshot: '',
    jsonOut: '',
    quiet: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dist') args.dist = path.resolve(argv[++i] || '')
    else if (a === '--chrome') args.chrome = argv[++i] || ''
    else if (a === '--timeout-ms') args.timeoutMs = Number(argv[++i]) || args.timeoutMs
    else if (a === '--expect') {
      args.expect = args.expect || []
      args.expect.push(argv[++i] || '')
    } else if (a === '--min-text') args.minText = Number(argv[++i]) || 0
    else if (a === '--self-test') args.selfTest = true
    else if (a === '--screenshot') args.screenshot = path.resolve(argv[++i] || '')
    else if (a === '--json-out') args.jsonOut = path.resolve(argv[++i] || '')
    else if (a === '--quiet') args.quiet = true
    else if (a === '--help' || a === '-h') {
      console.log(
        'usage: node scripts/check-startup-smoke.mjs [--dist <dir>] [--chrome <path>] [--timeout-ms <ms>] [--expect <selector>]... [--min-text <n>] [--self-test] [--screenshot <png>] [--json-out <json>]'
      )
      process.exit(0)
    } else {
      console.error(`未知参数: ${a}`)
      process.exit(2)
    }
  }
  return args
}

export function findChrome(explicit) {
  const candidates = [
    explicit,
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe')
      : '',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean)
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return ''
}

/**
 * 在页面脚本执行前注入的最小 Tauri 桥接桩。
 * 只实现启动必需接口，业务 API 按命令名返回空数据结构；不吞页面脚本异常。
 */
const TAURI_STUB_SOURCE = `(() => {
  if (window.__TAURI_INTERNALS__) return;
  let nextCallbackId = 1;
  const callbacks = new Map();
  const emptyArrayCmds = new Set([
    'get_songs', 'get_liked_paths', 'get_hidden_paths', 'get_playlists',
    'get_playlists_for_song', 'get_playlist_songs', 'get_playlist_song_paths',
    'get_liked_songs', 'get_play_history', 'get_missing_songs', 'list_output_devices',
    'get_secondary_folders', 'take_pending_open_files', 'get_logs', 'get_songs_by_paths'
  ]);
  const emptyObjectCmds = new Set(['get_play_counts', 'get_artist_covers']);
  const nullCmds = new Set([
    'get_last_played_song', 'get_lyrics', 'get_song_cover', 'get_song_cover_rail',
    'get_song_cover_large', 'get_song_cover_xlarge', 'get_song_cover_at_size',
    'get_artist_avatar', 'select_folder', 'pick_relocation_folder', 'export_library_backup',
    'export_diagnostics', 'open_data_backup_folder', 'get_log_file_path', 'get_logs_as_text'
  ]);
  const defaultData = (cmd) => {
    if (emptyArrayCmds.has(cmd)) return [];
    if (emptyObjectCmds.has(cmd)) return {};
    if (nullCmds.has(cmd)) return null;
    if (cmd === 'get_playback_settings') return { gapless: false, replay_gain_mode: 'off', output_device: null };
    if (cmd === 'get_system_settings') return { close_to_tray: false, autostart: false };
    if (cmd === 'get_primary_music_folder') return '';
    if (cmd === 'get_folder_watch_enabled') return false;
    if (cmd === 'get_cover_cache_stats') return { fileCount: 0, totalBytes: 0 };
    if (cmd === 'get_data_protection_status') return { backup_dir: '', auto_backup_enabled: false, keep_count: 0, backups: [], last_run_app_version: null, current_app_version: 'smoke' };
    if (cmd === 'get_agent_cli_info' || cmd === 'get_agent_control_status') return { enabled: false };
    if (cmd === 'get_song_file_info') return { path: '', exists: false, size: 0 };
    if (cmd === 'get_answer' || cmd === 'get_slow' || cmd === 'get_x') return 0;
    return null;
  };
  const windowBooleanCmds = new Set([
    'plugin:window|is_maximized', 'plugin:window|is_fullscreen', 'plugin:window|is_focused',
    'plugin:window|is_decorated', 'plugin:window|is_resizable', 'plugin:window|is_maximizable',
    'plugin:window|is_minimizable', 'plugin:window|is_closable', 'plugin:window|is_visible',
    'plugin:window|is_always_on_top', 'plugin:window|is_enabled'
  ]);
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener() {},
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback(callback, once) {
      const id = nextCallbackId++;
      callbacks.set(id, { callback, once });
      return id;
    },
    unregisterCallback(id) { callbacks.delete(id); },
    convertFileSrc(filePath) { return filePath; },
    async invoke(cmd, cmdArgs) {
      if (cmd === 'plugin:event|listen') return 1;
      if (cmd === 'plugin:event|unlisten') return null;
      if (cmd === 'plugin:event|emit') return null;
      if (cmd === 'plugin:window|scale_factor') return 1;
      if (cmd === 'plugin:window|inner_size' || cmd === 'plugin:window|outer_size') return { width: 1280, height: 800 };
      if (cmd === 'plugin:window|theme') return 'dark';
      if (cmd === 'plugin:window|title') return 'JlocalMusic';
      if (windowBooleanCmds.has(cmd)) return false;
      if (cmd.startsWith('plugin:')) return null;
      const data = defaultData(cmd);
      if (data === null && !nullCmds.has(cmd)) return { success: true, data: null };
      return { success: true, data };
    },
  };
})();`

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  return (
    {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
      '.woff': 'font/woff',
      '.wasm': 'application/wasm',
    }[ext] || 'application/octet-stream'
  )
}

export function startStaticServer(distDir) {
  const server = createServer((req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      let rel = decodeURIComponent(url.pathname)
      if (rel === '/') rel = '/index.html'
      const filePath = path.resolve(distDir, `.${rel}`)
      if (!filePath.startsWith(path.resolve(distDir) + path.sep) && filePath !== path.resolve(distDir)) {
        res.writeHead(403)
        res.end('forbidden')
        return
      }
      if (!existsSync(filePath)) {
        // SPA fallback: only for non-asset routes
        if (path.extname(rel) && rel !== '/index.html') {
          res.writeHead(404)
          res.end('not found')
          return
        }
        const index = path.join(distDir, 'index.html')
        if (!existsSync(index)) {
          res.writeHead(404)
          res.end('index.html not found')
          return
        }
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        res.end(readFileSync(index))
        return
      }
      res.writeHead(200, { 'content-type': mimeFor(filePath) })
      res.end(readFileSync(filePath))
    } catch (error) {
      res.writeHead(500)
      res.end(String(error))
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

export class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl)
    this.nextId = 1
    this.pending = new Map()
    this.events = []
    this.eventWaiters = []
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve())
      this.ws.addEventListener('error', (e) => reject(new Error(`CDP WebSocket error: ${e.message || e}`)))
    })
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data))
      if (msg.id) {
        const p = this.pending.get(msg.id)
        if (!p) return
        this.pending.delete(msg.id)
        if (msg.error) p.reject(new Error(`${msg.error.message || 'CDP error'}`))
        else p.resolve(msg.result)
        return
      }
      this.events.push(msg)
      for (const waiter of this.eventWaiters) waiter(msg)
    })
  }
  async send(method, params = {}, sessionId) {
    await this.opened
    const id = this.nextId++
    const payload = { id, method, params }
    if (sessionId) payload.sessionId = sessionId
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify(payload))
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id)
          reject(new Error(`CDP timeout: ${method}`))
        }
      }, 10000)
    })
  }
  waitForEvent(method, sessionId, timeoutMs) {
    const exists = this.events.find((e) => e.method === method && (!sessionId || e.sessionId === sessionId))
    if (exists) return Promise.resolve(exists)
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), timeoutMs)
      const waiter = (msg) => {
        if (msg.method === method && (!sessionId || msg.sessionId === sessionId)) {
          clearTimeout(timer)
          const i = this.eventWaiters.indexOf(waiter)
          if (i >= 0) this.eventWaiters.splice(i, 1)
          resolve(msg)
        }
      }
      this.eventWaiters.push(waiter)
    })
  }
  close() {
    try {
      this.ws.close()
    } catch {
      // ignore
    }
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function waitForFile(filePath, timeoutMs) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (existsSync(filePath) && readFileSync(filePath, 'utf8').trim()) return true
    await sleep(50)
  }
  return false
}

export function collectExceptions(cdp, sessionId) {
  const list = []
  for (const msg of cdp.events) {
    if (msg.sessionId !== sessionId) continue
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params?.exceptionDetails
      list.push(
        d?.exception?.description || d?.text || 'unknown page exception'
      )
    }
  }
  return [...new Set(list)]
}

export async function evaluate(cdp, sessionId, expression) {
  const res = await cdp.send(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    sessionId
  )
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.text || 'evaluate failed')
  }
  return res.result?.value
}

async function inspectPage(cdp, sessionId, expectSelectors) {
  const selectors = JSON.stringify(expectSelectors)
  return evaluate(
    cdp,
    sessionId,
    `(() => {
      const root = document.getElementById('root');
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
      };
      const expected = ${selectors}.map((sel) => {
        const el = document.querySelector(sel);
        const r = el ? el.getBoundingClientRect() : null;
        return { selector: sel, found: !!el, visible: visible(el), width: r ? Math.round(r.width) : 0, height: r ? Math.round(r.height) : 0 };
      });
      const text = ((document.body && document.body.innerText) || '').replace(/\\s+/g, ' ').trim();
      const rootText = root ? (root.innerText || '').replace(/\\s+/g, ' ').trim() : '';
      const rootRect = root ? root.getBoundingClientRect() : null;
      return {
        title: document.title,
        readyState: document.readyState,
        rootExists: !!root,
        rootChildren: root ? root.childElementCount : 0,
        rootRect: rootRect ? { width: Math.round(rootRect.width), height: Math.round(rootRect.height) } : null,
        textLength: text.length,
        rootTextLength: rootText.length,
        textSample: text.slice(0, 120),
        expected,
        bodyBg: document.body ? getComputedStyle(document.body).backgroundColor : '',
        htmlClass: document.documentElement.className,
        hasErrorBoundary: !!document.querySelector('#root pre'),
        elementCount: document.querySelectorAll('*').length,
      };
    })()`
  )
}

async function probePage({ distDir, chromePath, timeoutMs, expectSelectors, minText, screenshot, htmlOverride }) {
  const tmpRoot = mkdtempSync(path.join(tmpdir(), 'jlocal-startup-smoke-'))
  const profileDir = path.join(tmpRoot, 'chrome-profile')
  mkdirSync(profileDir, { recursive: true })
  let server
  let chrome
  let cdp
  try {
    let serveDir = distDir
    if (htmlOverride) {
      serveDir = path.join(tmpRoot, 'fixture')
      mkdirSync(serveDir, { recursive: true })
      writeFileSync(path.join(serveDir, 'index.html'), htmlOverride, 'utf8')
    }
    server = await startStaticServer(serveDir)
    const port = server.address().port
    const url = `http://127.0.0.1:${port}/`
    chrome = spawn(
      chromePath,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-sync',
        '--disable-extensions',
        '--mute-audio',
        '--hide-scrollbars',
        '--window-size=1280,800',
        '--remote-debugging-port=0',
        `--user-data-dir=${profileDir}`,
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    )
    let chromeStderr = ''
    chrome.stderr.on('data', (chunk) => {
      chromeStderr += String(chunk)
    })
    const activePortFile = path.join(profileDir, 'DevToolsActivePort')
    if (!(await waitForFile(activePortFile, Math.max(timeoutMs, 15000)))) {
      throw new Error(`Chrome 未启动（DevToolsActivePort 未生成）\n${chromeStderr.slice(-1200)}`)
    }
    const [devtoolsPort, devtoolsPath] = readFileSync(activePortFile, 'utf8').trim().split('\n')
    cdp = new CdpClient(`ws://127.0.0.1:${devtoolsPort}${devtoolsPath}`)
    await cdp.opened
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
    await cdp.send('Runtime.enable', {}, sessionId)
    await cdp.send('Page.enable', {}, sessionId)
    await cdp.send('Log.enable', {}, sessionId)
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: TAURI_STUB_SOURCE }, sessionId)
    const loadWaiter = cdp.waitForEvent('Page.loadEventFired', sessionId, timeoutMs)
    await cdp.send('Page.navigate', { url }, sessionId)
    await loadWaiter

    const deadline = Date.now() + timeoutMs
    let snapshot = null
    while (Date.now() < deadline) {
      snapshot = await inspectPage(cdp, sessionId, expectSelectors)
      const allExpectedVisible = snapshot.expected.every((e) => e.found && e.visible)
      if (snapshot.rootChildren > 0 && allExpectedVisible && snapshot.textLength >= minText) break
      await sleep(200)
    }
    // settle a moment to catch async startup / unhandled rejections
    await sleep(700)
    snapshot = await inspectPage(cdp, sessionId, expectSelectors)
    const exceptions = collectExceptions(cdp, sessionId)

    if (screenshot) {
      try {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId)
        mkdirSync(path.dirname(screenshot), { recursive: true })
        writeFileSync(screenshot, Buffer.from(shot.data, 'base64'))
      } catch {
        // screenshot is diagnostic only
      }
    }

    const failures = []
    if (exceptions.length) failures.push(`未捕获异常: ${exceptions.slice(0, 3).join(' | ')}`)
    if (!snapshot.rootExists) failures.push('缺少 #root 根节点')
    else if (snapshot.rootChildren <= 0) failures.push('#root 为空（空白/纯黑页）')
    if (snapshot.textLength < minText) failures.push(`可见文本过少（${snapshot.textLength} < ${minText}）`)
    if (snapshot.hasErrorBoundary) failures.push('页面落入 ErrorBoundary 错误页')
    for (const item of snapshot.expected) {
      if (!item.found) failures.push(`缺少关键 UI 节点: ${item.selector}`)
      else if (!item.visible) failures.push(`关键 UI 节点不可见: ${item.selector} (${item.width}x${item.height})`)
    }
    return {
      ok: failures.length === 0,
      failures,
      snapshot,
      exceptions,
      url,
    }
  } finally {
    try {
      cdp?.close()
    } catch {
      // ignore
    }
    try {
      chrome?.kill('SIGTERM')
    } catch {
      // ignore
    }
    await new Promise((resolve) => server?.close(resolve))
    try {
      rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
}

async function runSelfTest(chromePath) {
  const cases = [
    {
      name: '正常启动夹具',
      html: '<!doctype html><div id="root"><div class="sidebar-shell">侧栏导航</div><button class="pb-btn-play">播放</button><p>startup smoke fixture ok</p></div>',
      expect: ['.sidebar-shell', '.pb-btn-play'],
      shouldPass: true,
    },
    {
      name: 'TDZ 启动异常夹具',
      html: '<!doctype html><div id="root"></div><script>const hit = laterValue; let laterValue = 1;</script>',
      expect: ['.sidebar-shell', '.pb-btn-play'],
      shouldPass: false,
    },
    {
      name: '空白根节点夹具',
      html: '<!doctype html><div id="root"></div><script>document.title = "blank"</script>',
      expect: ['.sidebar-shell', '.pb-btn-play'],
      shouldPass: false,
    },
    {
      name: '纯黑无关键 UI 夹具',
      html: '<!doctype html><style>html,body{margin:0;background:#000;color:#000}</style><div id="root"><div style="width:100vw;height:100vh;background:#000"></div></div>',
      expect: ['.sidebar-shell', '.pb-btn-play'],
      shouldPass: false,
    },
  ]
  const results = []
  for (const c of cases) {
    const res = await probePage({
      distDir: '',
      chromePath,
      timeoutMs: 1800,
      expectSelectors: c.expect,
      minText: 5,
      htmlOverride: c.html,
    })
    const pass = res.ok === c.shouldPass
    results.push({ name: c.name, expectedPass: c.shouldPass, actualPass: res.ok, failures: res.failures, pass })
    console.log(`${pass ? '✅' : '❌'} 自测：${c.name}（预期${c.shouldPass ? '通过' : '失败'}，实际${res.ok ? '通过' : '失败'}）${res.failures.length ? ` — ${res.failures[0]}` : ''}`)
  }
  const allOk = results.every((r) => r.pass)
  console.log(allOk ? '✅ S9-10 启动冒烟自测通过（TDZ/空白/纯黑均可被检出）' : '❌ S9-10 启动冒烟自测失败')
  return { ok: allOk, results }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const chromePath = findChrome(args.chrome)
  if (!chromePath) {
    console.error('❌ 未找到 Chrome/Chromium/Edge 可执行文件；可用 --chrome <path> 或 CHROME_BIN 指定')
    process.exit(2)
  }
  if (args.selfTest) {
    const res = await runSelfTest(chromePath)
    process.exit(res.ok ? 0 : 1)
  }
  const indexPath = path.join(args.dist, 'index.html')
  if (!existsSync(indexPath)) {
    console.error(`❌ 未找到生产构建 ${indexPath}；请先执行 npm run build`)
    process.exit(2)
  }
  const indexHtml = readFileSync(indexPath, 'utf8')
  if (indexHtml.includes('placeholder')) {
    console.error('❌ dist/index.html 仍是占位文件；请先执行 npm run build')
    process.exit(2)
  }
  const startedAt = new Date().toISOString()
  const res = await probePage({
    distDir: args.dist,
    chromePath,
    timeoutMs: args.timeoutMs,
    expectSelectors: args.expect,
    minText: args.minText,
    screenshot: args.screenshot,
  })
  const report = {
    task: 'S9-10',
    startedAt,
    finishedAt: new Date().toISOString(),
    dist: args.dist,
    chrome: chromePath,
    ...res,
  }
  if (args.jsonOut) {
    mkdirSync(path.dirname(args.jsonOut), { recursive: true })
    writeFileSync(args.jsonOut, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  }
  if (!args.quiet) {
    console.log(`启动冒烟：dist=${args.dist}`)
    console.log(`  页面: #root children=${res.snapshot.rootChildren}，文本 ${res.snapshot.textLength} 字符，关键节点 ${res.snapshot.expected.map((e) => `${e.selector}=${e.visible ? 'visible' : 'missing'}`).join(' ')}`)
    if (res.exceptions.length) console.log(`  未捕获异常: ${res.exceptions.length}`)
    if (args.screenshot) console.log(`  截图: ${args.screenshot}`)
    if (args.jsonOut) console.log(`  报告: ${args.jsonOut}`)
  }
  if (res.ok) {
    console.log('✅ S9-10 生产包启动冒烟通过（无未捕获异常、根节点非空、关键 UI 可见）')
    process.exit(0)
  } else {
    console.error(`❌ S9-10 生产包启动冒烟失败：${res.failures.join('；')}`)
    process.exit(1)
  }
}

const isDirectRun =
  !!process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url

if (isDirectRun) {
  main().catch((error) => {
    console.error(`❌ 启动冒烟脚本异常：${error?.stack || error}`)
    process.exit(2)
  })
}