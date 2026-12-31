#!/usr/bin/env node
/**
 * Windows Mini 布局探针（测试治理第二阶段）
 *
 * 用无头 Chrome/Edge + 生产 dist + 最小 Tauri 桩打开内置样例歌，
 * 从主界面进入 Windows Mini（[data-mini-player-root]），检查：
 * - 最小尺寸 240×240 主界面：关键控件 / 标题 / 进度 / 返回热区不越界、不溢出、不裁切
 * - 常规尺寸（默认 320×320，可用 --viewport 调整）主界面对照
 * - 最小尺寸 / 常规尺寸打开「正在播放」列表面板后的窗口与面板布局
 * - Windows 右键常驻弹窗：主右键菜单与「加入歌单…」二级面板（独立 ?miniPopup=1 页面）
 *
 * 约束：
 * - 不连接真实曲库、不播放/解码音频（浏览器带 --mute-audio，且探针不触发播放）；
 * - 只读 DOM 几何与桩记录，不改生产源码；
 * - 右键弹窗通过真实弹窗页面渲染，主窗口动作事件由探针把弹窗页实际点击后的 payload
 *   通过同一事件名回放到主窗口，等价于真实弹窗 emitTo('main')（无头环境没有第二个真
 *   WebView 窗口进程，桩不创建真实窗口，仅记录 IPC）。
 */
import { spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CdpClient,
  collectExceptions,
  evaluate,
  findChrome,
  sleep,
  startStaticServer,
  waitForFile,
} from './check-startup-smoke.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const MINI_MIN_SIDE = 240
const MINI_QUEUE_EXTENT = 268
const POPUP_EDGE = 8
const POPUP_SHADOW_PAD = 24
const DEFAULT_REGULAR_SIDE = 320
const TOLERANCE = 1
const SUPPORTED_EDITIONS = ['standard', 'pro', 'aura']

const SAMPLE_SONGS = Array.from({ length: 12 }, (_, i) => {
  const n = i + 1
  return {
    id: `probe-song-${n}`,
    title:
      n === 1
        ? 'Probe Song With A Rather Long Title For Mini Layout'
        : `Probe Song ${n}`,
    artist: n === 1 ? 'Probe Artist With A Long Name' : `Probe Artist ${n}`,
    album: n === 1 ? 'Probe Album With A Long Name' : `Probe Album ${n}`,
    duration: 240,
    path: `/probe/probe-song-${n}.mp3`,
    created_at: '2026-01-01T00:00:00Z',
    file_mtime: 1767225600000,
    track_number: n,
  }
})

const SAMPLE_PLAYLISTS = [
  { id: 'probe-pl-1', name: '晨间通勤', song_count: 12, cover_path: null },
  { id: 'probe-pl-2', name: '夜晚书房', song_count: 8, cover_path: null },
  { id: 'probe-pl-3', name: '一个名字稍微长一点的自建歌单', song_count: 21, cover_path: null },
  { id: 'probe-pl-4', name: 'Probe Playlist 4', song_count: 3, cover_path: null },
  { id: 'probe-pl-5', name: 'Probe Playlist 5', song_count: 7, cover_path: null },
  { id: 'probe-pl-6', name: 'Probe Playlist 6', song_count: 9, cover_path: null },
]

const WORK_AREA = {
  name: 'probe-monitor',
  scaleFactor: 1,
  position: { x: 0, y: 0 },
  size: { width: 1280, height: 800 },
  workArea: { position: { x: 0, y: 0 }, size: { width: 1280, height: 800 } },
}

function usage() {
  return (
    'usage: node scripts/check-mini-layout.mjs [--edition standard|pro|aura] [--dist <dir>] [--chrome <path>] ' +
    '[--timeout-ms <ms>] [--viewport <side>x<side>] [--screenshot <png-prefix|dir>] [--json-out <json>] [--quiet]\n' +
    '  --edition 版本选择，默认 standard；须传入该版本实际构建的 dist（脚本会做编译特征校验）\n' +
    '  --viewport 为常规尺寸对照边长（正方形，240-800，默认 320x320）\n' +
    '  --screenshot 传入目录路径时保存为 <dir>/mini-<场景>.png；传入 .png 时保存为 <前缀>-<场景>.png'
  )
}

function parseArgs(argv) {
  const args = {
    edition: 'standard',
    dist: path.join(REPO_ROOT, 'dist'),
    chrome: '',
    timeoutMs: 20000,
    regularSide: DEFAULT_REGULAR_SIDE,
    screenshot: '',
    jsonOut: '',
    quiet: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--edition') {
      const raw = String(argv[++i] || '').trim().toLowerCase()
      if (!SUPPORTED_EDITIONS.includes(raw)) {
        console.error('--edition 只支持 standard|pro|aura')
        process.exit(2)
      }
      args.edition = raw
    } else if (a === '--dist') args.dist = path.resolve(argv[++i] || '')
    else if (a === '--chrome') args.chrome = argv[++i] || ''
    else if (a === '--timeout-ms') args.timeoutMs = Number(argv[++i]) || 0
    else if (a === '--viewport') {
      const raw = String(argv[++i] || '')
      const m = raw.match(/^(\d+)x(\d+)$/i)
      if (!m) {
        console.error('--viewport 格式应为 宽x高（正方形），例如 320x320')
        process.exit(2)
      }
      const width = Number(m[1])
      const height = Number(m[2])
      if (width !== height || width < MINI_MIN_SIDE || width > 800) {
        console.error(`--viewport 需为 ${MINI_MIN_SIDE}–800 的正方形，收到: ${raw}`)
        process.exit(2)
      }
      args.regularSide = width
    } else if (a === '--screenshot') args.screenshot = path.resolve(argv[++i] || '')
    else if (a === '--json-out') args.jsonOut = path.resolve(argv[++i] || '')
    else if (a === '--quiet') args.quiet = true
    else if (a === '--help' || a === '-h') {
      console.log(usage())
      process.exit(0)
    } else {
      console.error(`未知参数: ${a}`)
      process.exit(2)
    }
  }
  if (!Number.isFinite(args.timeoutMs) || args.timeoutMs < 3000) {
    console.error('--timeout-ms 需为不小于 3000 的毫秒数')
    process.exit(2)
  }
  return args
}

/**
 * 校验传入 dist 是否确实是对应版本的构建产物，避免用标准版 dist 冒充 Pro/Aura。
 * Pro 版设置调试页独有 data-pro-format-switches；Aura 版独立入口/弹窗独有
 * data-aura-view 与 AuraMiniPopupView；标准版构建两者都不含。
 */
export function verifyEditionDist(distDir, edition) {
  const assetsDir = path.join(distDir, 'assets')
  if (!existsSync(assetsDir)) {
    return `dist 缺少 assets 目录：${assetsDir}`
  }
  const bundleText = readdirSync(assetsDir)
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(path.join(assetsDir, name), 'utf8'))
    .join('\n')
  const hasProMarker = bundleText.includes('data-pro-format-switches')
  const hasAuraMarker =
    bundleText.includes('data-aura-view') && bundleText.includes('AuraMiniPopupView')
  if (edition === 'pro' && !hasProMarker) {
    return '传入的 dist 缺少 Pro 版编译特征（data-pro-format-switches），不能用标准版/Aura 构建冒充 Pro'
  }
  if (edition === 'aura' && !hasAuraMarker) {
    return '传入的 dist 缺少 Aura 编译特征（data-aura-view / AuraMiniPopupView），不能用标准版/Pro 构建冒充 Aura'
  }
  if (edition === 'standard' && (hasProMarker || hasAuraMarker)) {
    return '传入的 dist 带有 Pro/Aura 编译特征，不是标准版构建；请使用 --edition 指定对应版本或改用标准版 dist'
  }
  return null
}

/**
 * Aura 启动直达 Mini 时不会走主界面的 restoreLastSong 队列兜底；空 profile 下只有
 * 后端 last_played 歌曲被恢复，播放队列为空，列表布局没有数据可测。这里在页面脚本
 * 执行前向 localStorage 写入与真实持久化格式一致的 12 首队列快照（固定 fixture 状态，
 * 不调用应用 store、不修改 DOM、不触发音频解码），让 Aura 覆盖与标准版/Pro 对等的
 * 「已有播放队列」列表布局；空白 profile 的启动行为另由反馈记录。
 */
function buildAuraQueueSeedSource() {
  const session = {
    version: 1,
    currentIndex: 0,
    lastSongPath: SAMPLE_SONGS[0].path,
    queueSource: 'local',
    queueSourceKey: null,
    lastSong: SAMPLE_SONGS[0],
  }
  const queueEntries = SAMPLE_SONGS.map((_, index) => [`probe-queue-${index + 1}`, index])
  const structure = {
    version: 2,
    songs: SAMPLE_SONGS.map((song) => [
      song.path,
      song.id,
      song.title,
      song.artist,
      song.album,
      song.duration,
    ]),
    queue: queueEntries,
    original: queueEntries,
  }
  return `(() => {
    try {
      localStorage.setItem('play-queue-session', ${JSON.stringify(JSON.stringify(session))});
      localStorage.setItem('play-queue-structure', ${JSON.stringify(JSON.stringify(structure))});
    } catch (error) {
      console.error('[probe] Aura 队列 fixture 注入失败', error);
    }
  })();`
}

/**
 * 在现有启动/歌词探针桩的基础上扩展 Windows Mini 需要的命令：
 * - plugin:window|inner_size 返回当前 CDP 视口，set_size/set_position 记录到
 *   __PROBE_WINDOW_CALLS__，探针据此把 CDP 视口同步成窗口真实请求的逻辑尺寸；
 * - plugin:event|listen 保存回调，允许 __PROBE_EMIT__ 回放 mini-popup-ready /
 *   mini-popup-update / mini-popup-action（右键菜单与动作在无头环境可重复）；
 * - plugin:event|emit_to 记录主窗口/弹窗间的真实事件 payload（如右键弹窗更新 payload）；
 * - 不播放、不加载音频；get_songs / get_last_played_song / get_playlists / get_liked_paths
 *   返回固定样例数据。
 */
function buildMiniStubSource() {
  return `(() => {
  if (window.__TAURI_INTERNALS__) return;
  const isPopup = location.search.indexOf('miniPopup=1') !== -1;
  const label = isPopup ? 'mini-popup' : 'main';
  let nextCallbackId = 1;
  const callbacks = new Map();
  let nextEventId = 1;
  const eventListeners = new Map();
  const emitted = [];
  const windowCalls = [];
  const state = {
    isPopup,
    outerPosition: { x: 0, y: 0 },
    monitor: ${JSON.stringify(WORK_AREA)},
  };
  window.__PROBE_STATE__ = state;
  window.__PROBE_EMITTED_EVENTS__ = emitted;
  window.__PROBE_WINDOW_CALLS__ = windowCalls;
  const SAMPLE_SONGS = ${JSON.stringify(SAMPLE_SONGS)};
  const SAMPLE_PLAYLISTS = ${JSON.stringify(SAMPLE_PLAYLISTS)};
  const emptyArrayCmds = new Set([
    'get_liked_songs', 'get_hidden_paths', 'get_playlists_for_song', 'get_playlist_songs',
    'get_playlist_song_paths', 'get_play_history', 'get_missing_songs', 'list_output_devices',
    'get_secondary_folders', 'take_pending_open_files', 'get_logs', 'get_songs_by_paths',
  ]);
  const emptyObjectCmds = new Set(['get_play_counts', 'get_artist_covers']);
  const defaultData = (cmd) => {
    if (cmd === 'get_songs') return SAMPLE_SONGS;
    if (cmd === 'get_last_played_song') return SAMPLE_SONGS[0];
    if (cmd === 'get_playlists') return SAMPLE_PLAYLISTS;
    if (cmd === 'get_liked_paths') return ['/probe/probe-song-1.mp3'];
    if (cmd === 'get_lyrics') return null;
    if (emptyArrayCmds.has(cmd)) return [];
    if (emptyObjectCmds.has(cmd)) return {};
    if (cmd === 'get_playback_settings') return { gapless: false, replay_gain_mode: 'off', output_device: null };
    if (cmd === 'get_system_settings') return { close_to_tray: false, autostart: false };
    if (cmd === 'get_primary_music_folder') return '';
    if (cmd === 'get_folder_watch_enabled') return false;
    if (cmd === 'get_cover_cache_stats') return { fileCount: 0, totalBytes: 0 };
    if (cmd === 'get_data_protection_status') {
      return { backup_dir: '', auto_backup_enabled: false, keep_count: 0, backups: [], last_run_app_version: null, current_app_version: 'probe' };
    }
    if (cmd === 'get_agent_cli_info' || cmd === 'get_agent_control_status') return { enabled: false };
    if (cmd === 'get_song_file_info') return { path: '', exists: false, size: 0 };
    if (cmd === 'get_song_cover' || cmd === 'get_song_cover_rail' || cmd === 'get_song_cover_large' ||
        cmd === 'get_song_cover_xlarge' || cmd === 'get_song_cover_at_size' || cmd === 'get_artist_avatar') return null;
    return null;
  };
  const windowBooleanCmds = new Set([
    'plugin:window|is_maximized', 'plugin:window|is_fullscreen', 'plugin:window|is_focused',
    'plugin:window|is_decorated', 'plugin:window|is_resizable', 'plugin:window|is_maximizable',
    'plugin:window|is_minimizable', 'plugin:window|is_closable', 'plugin:window|is_visible',
    'plugin:window|is_always_on_top', 'plugin:window|is_enabled', 'plugin:window|is_minimized',
    'plugin:window|is_shadowed', 'plugin:window|is_skip_taskbar', 'plugin:window|is_ignoring_cursor_events',
  ]);
  window.__PROBE_EMIT__ = (event, payload) => {
    let count = 0;
    for (const [id, item] of [...eventListeners.entries()]) {
      if (item.event !== event) continue;
      const cb = callbacks.get(item.handlerId);
      if (cb) {
        count += 1;
        cb({ event, id, payload });
      }
    }
    return count;
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener(event, eventId) { eventListeners.delete(eventId); },
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label }, currentWebview: { label } },
    transformCallback(callback, once) {
      const id = nextCallbackId++;
      callbacks.set(id, (arg) => {
        if (once) callbacks.delete(id);
        if (typeof callback === 'function') callback(arg);
      });
      return id;
    },
    unregisterCallback(id) { callbacks.delete(id); },
    convertFileSrc(filePath) { return filePath; },
    async invoke(cmd, cmdArgs) {
      if (cmd === 'plugin:event|listen') {
        const id = nextEventId++;
        eventListeners.set(id, { event: cmdArgs && cmdArgs.event, handlerId: cmdArgs && cmdArgs.handler });
        // 无头环境没有独立 WebView 进程替主窗口发送握手；监听注册后补发 mini-popup-ready，
        // 让常驻右键弹窗 host 进入 popupReady，右键 show() 才能稳定走到 emit mini-popup-update。
        if (!isPopup && cmdArgs && cmdArgs.event === 'mini-popup-ready') {
          setTimeout(() => {
            try { window.__PROBE_EMIT__('mini-popup-ready', null); } catch (err) { /* ignore */ }
          }, 25);
        }
        return id;
      }
      if (cmd === 'plugin:event|unlisten') {
        if (cmdArgs && cmdArgs.eventId !== undefined) eventListeners.delete(cmdArgs.eventId);
        return null;
      }
      if (cmd === 'plugin:event|emit' || cmd === 'plugin:event|emit_to') {
        emitted.push({
          cmd,
          event: cmdArgs && cmdArgs.event,
          payload: cmdArgs && cmdArgs.payload,
          target: cmdArgs && cmdArgs.target,
        });
        return null;
      }
      if (cmd === 'plugin:window|scale_factor') return 1;
      if (cmd === 'plugin:window|inner_size') return { width: window.innerWidth, height: window.innerHeight };
      if (cmd === 'plugin:window|outer_size') return { width: window.innerWidth, height: window.innerHeight };
      if (cmd === 'plugin:window|outer_position') {
        return { x: state.outerPosition.x, y: state.outerPosition.y };
      }
      if (cmd === 'plugin:window|current_monitor') return state.monitor;
      if (cmd === 'plugin:window|available_monitors') return [state.monitor];
      if (cmd === 'plugin:window|get_all_windows') return [];
      if (cmd === 'plugin:window|theme') return 'dark';
      if (cmd === 'plugin:window|title') return 'JlocalMusic';
      if (windowBooleanCmds.has(cmd)) return false;
      if (cmd === 'plugin:window|set_size' || cmd === 'plugin:window|set_position' ||
          cmd === 'plugin:window|set_min_size' || cmd === 'plugin:window|set_max_size' ||
          cmd === 'plugin:window|set_resizable' || cmd === 'plugin:window|set_maximizable' ||
          cmd === 'plugin:window|set_minimizable' || cmd === 'plugin:window|set_closable' ||
          cmd === 'plugin:window|show' || cmd === 'plugin:window|hide' ||
          cmd === 'plugin:window|set_focus' || cmd === 'plugin:window|center' ||
          cmd === 'plugin:window|set_shadow' || cmd === 'plugin:window|set_skip_taskbar' ||
          cmd === 'plugin:window|set_ignore_cursor_events' || cmd === 'plugin:webview|create_webview_window' ||
          cmd === 'plugin:webview|set_webview_size' || cmd === 'plugin:webview|set_webview_position') {
        windowCalls.push({ cmd, args: cmdArgs });
        return null;
      }
      if (cmd.startsWith('plugin:')) return null;
      return { success: true, data: defaultData(cmd) };
    },
  };
})();`
}

function normalizeRect(rect) {
  if (!rect) return null
  return {
    x: Math.round(rect.x * 10) / 10,
    y: Math.round(rect.y * 10) / 10,
    width: Math.round(rect.width * 10) / 10,
    height: Math.round(rect.height * 10) / 10,
    right: Math.round(rect.right * 10) / 10,
    bottom: Math.round(rect.bottom * 10) / 10,
  }
}

function fmtRect(r) {
  return r ? `${r.x},${r.y} ${r.width}x${r.height} (右${r.right}/下${r.bottom})` : '缺失'
}

function isRectInside(inner, outer, tolerance = TOLERANCE) {
  if (!inner || !outer) return false
  return (
    inner.x >= outer.x - tolerance &&
    inner.y >= outer.y - tolerance &&
    inner.right <= outer.right + tolerance &&
    inner.bottom <= outer.bottom + tolerance
  )
}

function rectsOverlap(a, b, tolerance = TOLERANCE) {
  if (!a || !b) return false
  const w = Math.min(a.right, b.right) - Math.max(a.x, b.x)
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y)
  return w > tolerance && h > tolerance
}

function isPositiveRect(rect) {
  return Boolean(rect && rect.width > 0.5 && rect.height > 0.5)
}

function extractLogicalSize(call) {
  if (!call || call.cmd !== 'plugin:window|set_size') return null
  const value = call.args?.value
  const raw = value?.size ?? value ?? call.args?.size ?? null
  if (!raw) return null
  const type = raw.type || value?.type || ''
  if (type && type !== 'Logical') return null
  const width = Number(raw.width)
  const height = Number(raw.height)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  return { width: Math.round(width), height: Math.round(height) }
}

function extractPosition(call) {
  if (!call || call.cmd !== 'plugin:window|set_position') return null
  const value = call.args?.value
  const raw = value?.position ?? value ?? null
  if (!raw) return null
  const type = raw.type || value?.type || ''
  if (type && type !== 'Logical') return null
  const x = Number(raw.x)
  const y = Number(raw.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}

function callLabel(call) {
  return call?.args?.label || ''
}

function latestLogicalSize(windowCalls, label) {
  for (let i = windowCalls.length - 1; i >= 0; i--) {
    const call = windowCalls[i]
    if (callLabel(call) !== label) continue
    const size = extractLogicalSize(call)
    if (size) return { ...size, callIndex: i }
  }
  return null
}

function latestPosition(windowCalls, label) {
  for (let i = windowCalls.length - 1; i >= 0; i--) {
    const call = windowCalls[i]
    if (callLabel(call) !== label) continue
    const pos = extractPosition(call)
    if (pos) return { ...pos, callIndex: i }
  }
  return null
}

function latestMainSizeCallCount(windowCalls, label = 'main') {
  let count = 0
  for (const call of windowCalls) {
    if (callLabel(call) === label && extractLogicalSize(call)) count += 1
  }
  return count
}

function waitForNewLogicalSize(windowCalls, label, afterCount, predicate) {
  let count = 0
  let latest = null
  for (const call of windowCalls) {
    if (callLabel(call) !== label) continue
    const size = extractLogicalSize(call)
    if (!size) continue
    count += 1
    latest = size
    if (count > afterCount && predicate(size)) return { matched: size, latest }
  }
  return { matched: null, latest }
}

async function setViewport(cdp, sessionId, width, height) {
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 1, mobile: false },
    sessionId
  )
}

async function readWindowCalls(cdp, sessionId) {
  const calls = await evaluate(cdp, sessionId, `window.__PROBE_WINDOW_CALLS__ || []`)
  return Array.isArray(calls) ? calls : []
}

async function readEmittedEvents(cdp, sessionId) {
  const events = await evaluate(cdp, sessionId, `window.__PROBE_EMITTED_EVENTS__ || []`)
  return Array.isArray(events) ? events : []
}

async function waitForCondition(cdp, sessionId, expression, timeoutMs, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      if (await evaluate(cdp, sessionId, expression)) return true
    } catch {
      // 页面导航/重载瞬间 evaluate 可能失败，继续等待
    }
    await sleep(intervalMs)
  }
  return false
}

async function waitForRequestedSize(cdp, sessionId, label, predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs
  let latest = null
  while (Date.now() < deadline) {
    const calls = await readWindowCalls(cdp, sessionId)
    const size = latestLogicalSize(calls, label)
    latest = size
    if (size && predicate(size, calls)) return { matched: size, latest }
    await sleep(100)
  }
  return { matched: null, latest }
}

async function syncViewportToSize(cdp, sessionId, width, height, settleMs = 320) {
  await setViewport(cdp, sessionId, width, height)
  await sleep(settleMs)
}

async function syncViewportUntilStable(cdp, sessionId, label, maxLoops = 5) {
  let lastKey = ''
  for (let i = 0; i < maxLoops; i++) {
    const calls = await readWindowCalls(cdp, sessionId)
    const size = latestLogicalSize(calls, label)
    if (!size) {
      await sleep(150)
      continue
    }
    const key = `${size.width}x${size.height}`
    if (key === lastKey) return size
    await setViewport(cdp, sessionId, size.width, size.height)
    lastKey = key
    await sleep(320)
  }
  const calls = await readWindowCalls(cdp, sessionId)
  return latestLogicalSize(calls, label)
}

async function captureScreenshot(cdp, sessionId, filePath) {
  if (!filePath) return null
  try {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId)
    mkdirSync(path.dirname(filePath), { recursive: true })
    writeFileSync(filePath, Buffer.from(shot.data, 'base64'))
    return filePath
  } catch {
    return null
  }
}

function resolveScreenshotTarget(arg, scenarioId) {
  if (!arg) return null
  let directory = ''
  let prefix = ''
  try {
    if (existsSync(arg) && statSync(arg).isDirectory()) directory = arg
  } catch {
    // ignore
  }
  if (!directory && (arg.endsWith('/') || arg.endsWith(path.sep) || path.extname(arg) === '')) {
    directory = arg
  }
  if (directory) return path.join(directory, `mini-${scenarioId}.png`)
  const ext = path.extname(arg) || '.png'
  prefix = arg.slice(0, arg.length - path.extname(arg).length)
  return `${prefix}-${scenarioId}${ext}`
}

async function hoverMini(cdp, sessionId, x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, sessionId)
  await sleep(320)
}

async function rightClick(cdp, sessionId, x, y) {
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mousePressed', x, y, button: 'right', clickCount: 1 },
    sessionId
  )
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mouseReleased', x, y, button: 'right', clickCount: 1 },
    sessionId
  )
}

async function inspectMiniBase(cdp, sessionId) {
  const raw = await evaluate(
    cdp,
    sessionId,
    `(() => {
      const round = (n) => Math.round(n * 10) / 10;
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: round(r.x), y: round(r.y), width: round(r.width), height: round(r.height), right: round(r.right), bottom: round(r.bottom) };
      };
      const overflow = (el) => {
        if (!el) return null;
        return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
      };
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
      };
      const clippedByAncestors = (el, root) => {
        if (!el || !root) return [];
        const hits = [];
        const r = el.getBoundingClientRect();
        let p = el.parentElement;
        while (p && p !== document.documentElement) {
          const cs = getComputedStyle(p);
          const pr = p.getBoundingClientRect();
          const clipsX = ['hidden', 'clip', 'auto', 'scroll'].includes(cs.overflowX);
          const clipsY = ['hidden', 'clip', 'auto', 'scroll'].includes(cs.overflowY);
          if (clipsX && (r.left < pr.left - 1 || r.right > pr.right + 1)) {
            hits.push({ ancestor: p.tagName + (p.getAttribute('data-mini-controls') !== null ? '[data-mini-controls]' : ''), axis: 'x', overflowX: cs.overflowX });
          }
          if (clipsY && (r.top < pr.top - 1 || r.bottom > pr.bottom + 1)) {
            hits.push({ ancestor: p.tagName + (p.getAttribute('data-mini-controls') !== null ? '[data-mini-controls]' : ''), axis: 'y', overflowY: cs.overflowY });
          }
          if (p === root) break;
          p = p.parentElement;
        }
        return hits;
      };
      const root = document.querySelector('[data-mini-player-root]');
      const selectors = {
        albumFrame: '[data-mini-album-frame]',
        controlsRow: '[data-mini-controls]',
        returnButton: '[data-mini-control="return"]',
        mode: '[data-mini-control="mode"]',
        prev: '[data-mini-control="prev"]',
        pause: '[data-mini-control="pause"]',
        next: '[data-mini-control="next"]',
        like: '[data-mini-control="like"]',
        titleArea: '[data-mini-title-area]',
        progress: '[data-mini-progress-readonly]',
      };
      const elements = {};
      for (const [key, sel] of Object.entries(selectors)) {
        const el = document.querySelector(sel);
        elements[key] = el
          ? {
              selector: sel,
              rect: rect(el),
              visible: visible(el),
              overflow: overflow(el),
              clipped: clippedByAncestors(el, root),
              opacity: getComputedStyle(el).opacity,
            }
          : { selector: sel, missing: true };
      }
      const hoverLayer = document.querySelector('[data-mini-hover-layer]');
      return {
        viewport: { width: innerWidth, height: innerHeight },
        miniMode: document.documentElement.classList.contains('mini-mode'),
        root: root
          ? { rect: rect(root), overflow: overflow(root) }
          : null,
        hoverLayerOpacity: hoverLayer ? getComputedStyle(hoverLayer).opacity : null,
        elements,
        controlKinds: [...document.querySelectorAll('[data-mini-control]')].map((e) => e.getAttribute('data-mini-control')),
      };
    })()`
  )
  return raw
}

export function evaluateMiniBase(snapshot, expectedViewport) {
  const failures = []
  if (!snapshot) return { ok: false, failures: ['未取得 Mini 主界面布局快照'] }
  if (!snapshot.miniMode) failures.push('页面未进入 mini-mode（documentElement 缺少 mini-mode 类）')
  if (!snapshot.root) {
    failures.push('缺少 [data-mini-player-root] 根节点')
    return { ok: false, failures }
  }
  const vw = snapshot.viewport.width
  const vh = snapshot.viewport.height
  if (expectedViewport && (vw !== expectedViewport.width || vh !== expectedViewport.height)) {
    failures.push(`视口未同步到预期尺寸：实际 ${vw}x${vh}，预期 ${expectedViewport.width}x${expectedViewport.height}`)
  }
  const viewportRect = { x: 0, y: 0, right: vw, bottom: vh, width: vw, height: vh }
  if (snapshot.root.rect.x < -TOLERANCE || snapshot.root.rect.y < -TOLERANCE ||
      snapshot.root.rect.right > vw + TOLERANCE || snapshot.root.rect.bottom > vh + TOLERANCE) {
    failures.push(`Mini 根节点越出视口：${fmtRect(snapshot.root.rect)}，视口 ${vw}x${vh}`)
  }
  if (Math.abs(snapshot.root.rect.width - vw) > TOLERANCE || Math.abs(snapshot.root.rect.height - vh) > TOLERANCE) {
    failures.push(`Mini 根节点未铺满视口：${fmtRect(snapshot.root.rect)}，视口 ${vw}x${vh}`)
  }
  if (snapshot.root.overflow) {
    const { scrollWidth, clientWidth, scrollHeight, clientHeight } = snapshot.root.overflow
    if (scrollWidth > clientWidth + TOLERANCE) {
      failures.push(`Mini 根节点横向溢出：scrollWidth=${scrollWidth} > clientWidth=${clientWidth}`)
    }
    if (scrollHeight > clientHeight + TOLERANCE) {
      failures.push(`Mini 根节点纵向溢出：scrollHeight=${scrollHeight} > clientHeight=${clientHeight}`)
    }
  }

  const requiredKeys = ['controlsRow', 'returnButton', 'mode', 'prev', 'pause', 'next', 'like', 'titleArea', 'progress']
  const controlRects = {}
  for (const key of requiredKeys) {
    const item = snapshot.elements?.[key]
    if (!item || item.missing) {
      failures.push(`缺少关键节点 ${key}`)
      continue
    }
    const r = item.rect
    if (!isPositiveRect(r)) {
      failures.push(`关键节点无可见尺寸 ${key} (${item.selector}): ${fmtRect(r)}`)
      continue
    }
    if (!isRectInside(r, viewportRect)) {
      failures.push(`关键节点越出视口 ${key} (${item.selector}): ${fmtRect(r)}，视口 ${vw}x${vh}`)
    }
    if (!isRectInside(r, snapshot.root.rect)) {
      failures.push(`关键节点越出 Mini 根节点 ${key} (${item.selector}): ${fmtRect(r)}，根 ${fmtRect(snapshot.root.rect)}`)
    }
    if (item.clipped && item.clipped.length) {
      failures.push(
        `关键节点被祖先 overflow 容器裁切 ${key} (${item.selector}): ` +
          item.clipped.map((c) => `${c.ancestor}(${c.axis})`).join(', ')
      )
    }
    if (['returnButton', 'mode', 'prev', 'pause', 'next', 'like'].includes(key)) controlRects[key] = r
  }

  const controlKeys = Object.keys(controlRects)
  for (let i = 0; i < controlKeys.length; i++) {
    for (let j = i + 1; j < controlKeys.length; j++) {
      const a = controlRects[controlKeys[i]]
      const b = controlRects[controlKeys[j]]
      if (rectsOverlap(a, b)) {
        failures.push(`关键控件重叠：${controlKeys[i]} 与 ${controlKeys[j]}（${fmtRect(a)} / ${fmtRect(b)}）`)
      }
    }
  }
  const title = snapshot.elements?.titleArea?.rect
  const ret = snapshot.elements?.returnButton?.rect
  if (title && ret && rectsOverlap(title, ret)) {
    failures.push(`标题区与返回热区重叠：标题 ${fmtRect(title)}，返回 ${fmtRect(ret)}`)
  }
  const controlsRow = snapshot.elements?.controlsRow?.rect
  if (controlsRow) {
    for (const key of ['mode', 'prev', 'pause', 'next', 'like']) {
      const r = controlRects[key]
      if (r && !isRectInside(r, controlsRow)) {
        failures.push(`控件 ${key} 越出 [data-mini-controls]：${fmtRect(r)}，控制行 ${fmtRect(controlsRow)}`)
      }
    }
  }
  return { ok: failures.length === 0, failures }
}

async function inspectMiniQueue(cdp, sessionId) {
  return evaluate(
    cdp,
    sessionId,
    `(() => {
      const round = (n) => Math.round(n * 10) / 10;
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: round(r.x), y: round(r.y), width: round(r.width), height: round(r.height), right: round(r.right), bottom: round(r.bottom) };
      };
      const overflow = (el) => {
        if (!el) return null;
        return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
      };
      const root = document.querySelector('[data-mini-player-root]');
      const panel = document.querySelector('[data-mini-queue-panel]');
      const list = document.querySelector('[data-mini-queue-list]');
      const closeBtn = document.querySelector('[aria-label="隐藏正在播放列表"]');
      const rowEls = [...document.querySelectorAll('[data-mini-queue-row]')];
      const rows = rowEls.map((el, index) => ({
        index,
        rect: rect(el),
        current: el.getAttribute('data-queue-current') === 'true',
        text: (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
        overflow: overflow(el),
      }));
      const listRect = rect(list);
      const activeRow = rows.find((row) => row.current) || rows[0] || null;
      return {
        viewport: { width: innerWidth, height: innerHeight },
        miniMode: document.documentElement.classList.contains('mini-mode'),
        root: root ? { rect: rect(root), overflow: overflow(root) } : null,
        panel: panel ? { rect: rect(panel), overflow: overflow(panel) } : null,
        list: list ? { rect: listRect, overflow: overflow(list) } : null,
        closeButton: closeBtn ? { rect: rect(closeBtn), aria: closeBtn.getAttribute('aria-label') } : null,
        rowCount: rows.length,
        activeRow,
        rows,
        visibleRowCount: listRect ? rows.filter((row) => {
          if (!row.rect) return false;
          return row.rect.bottom > listRect.y + 1 && row.rect.y < listRect.bottom - 1;
        }).length : 0,
        text: (panel?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 160),
      };
    })()`
  )
}

export function evaluateMiniQueue(snapshot, options) {
  const { side, expectedHeight, requestedSize } = options
  const failures = []
  if (!snapshot) return { ok: false, failures: ['未取得正在播放列表面板布局快照'] }
  if (!snapshot.miniMode) failures.push('打开播放列表后页面不在 mini-mode')
  if (!snapshot.root) {
    failures.push('缺少 [data-mini-player-root] 根节点')
    return { ok: false, failures }
  }
  const vw = snapshot.viewport.width
  const vh = snapshot.viewport.height
  const viewportRect = { x: 0, y: 0, right: vw, bottom: vh, width: vw, height: vh }
  if (requestedSize) {
    if (requestedSize.width !== side || requestedSize.height !== expectedHeight) {
      failures.push(
        `打开播放列表后窗口请求尺寸不符：实际 ${requestedSize.width}x${requestedSize.height}，预期 ${side}x${expectedHeight}`
      )
    }
  } else {
    failures.push('打开播放列表后未记录到 plugin:window|set_size 新请求')
  }
  if (vw !== side || vh !== expectedHeight) {
    failures.push(`列表面板视口未同步到 ${side}x${expectedHeight}：实际 ${vw}x${vh}`)
  }
  if (snapshot.root.rect.x < -TOLERANCE || snapshot.root.rect.y < -TOLERANCE ||
      snapshot.root.rect.right > vw + TOLERANCE || snapshot.root.rect.bottom > vh + TOLERANCE) {
    failures.push(`Mini 根节点越出视口：${fmtRect(snapshot.root.rect)}，视口 ${vw}x${vh}`)
  }
  if (snapshot.root.overflow) {
    const { scrollWidth, clientWidth, scrollHeight, clientHeight } = snapshot.root.overflow
    if (scrollWidth > clientWidth + TOLERANCE) {
      failures.push(`播放列表态 Mini 根节点横向溢出：scrollWidth=${scrollWidth} > clientWidth=${clientWidth}`)
    }
    if (scrollHeight > clientHeight + TOLERANCE) {
      failures.push(`播放列表态 Mini 根节点纵向溢出：scrollHeight=${scrollHeight} > clientHeight=${clientHeight}`)
    }
  }
  if (!snapshot.panel) {
    failures.push('缺少 [data-mini-queue-panel] 正在播放列表面板')
    return { ok: false, failures }
  }
  const panelRect = snapshot.panel.rect
  if (!isPositiveRect(panelRect)) failures.push(`正在播放列表面板无可见尺寸：${fmtRect(panelRect)}`)
  if (!isRectInside(panelRect, viewportRect)) {
    failures.push(`正在播放列表面板越出视口：${fmtRect(panelRect)}，视口 ${vw}x${vh}`)
  }
  if (!isRectInside(panelRect, snapshot.root.rect)) {
    failures.push(`正在播放列表面板越出 Mini 根节点：${fmtRect(panelRect)}，根 ${fmtRect(snapshot.root.rect)}`)
  }
  if (snapshot.panel.overflow) {
    const { scrollWidth, clientWidth, scrollHeight, clientHeight } = snapshot.panel.overflow
    if (scrollWidth > clientWidth + TOLERANCE) {
      failures.push(`正在播放列表面板横向溢出：scrollWidth=${scrollWidth} > clientWidth=${clientWidth}`)
    }
    if (scrollHeight > clientHeight + TOLERANCE) {
      failures.push(`正在播放列表面板纵向溢出：scrollHeight=${scrollHeight} > clientHeight=${clientHeight}`)
    }
  }

  if (!snapshot.list) {
    failures.push('缺少 [data-mini-queue-list] 列表容器')
  } else {
    const listRect = snapshot.list.rect
    if (!isRectInside(listRect, panelRect)) {
      failures.push(`播放列表容器越出面板：${fmtRect(listRect)}，面板 ${fmtRect(panelRect)}`)
    }
    if (snapshot.list.overflow) {
      const { scrollWidth, clientWidth } = snapshot.list.overflow
      if (scrollWidth > clientWidth + TOLERANCE) {
        failures.push(`播放列表容器横向溢出：scrollWidth=${scrollWidth} > clientWidth=${clientWidth}`)
      }
    }
  }

  if (!snapshot.closeButton) {
    failures.push('缺少「隐藏正在播放列表」关闭按钮')
  } else if (!isPositiveRect(snapshot.closeButton.rect) || !isRectInside(snapshot.closeButton.rect, panelRect)) {
    failures.push(`关闭按钮越出/裁切于面板：${fmtRect(snapshot.closeButton.rect)}，面板 ${fmtRect(panelRect)}`)
  }

  if (!snapshot.rowCount) {
    failures.push('播放列表为空，未渲染 [data-mini-queue-row] 行')
  } else {
    if (!snapshot.activeRow) failures.push('播放列表中未找到当前播放行')
    const listRect = snapshot.list?.rect
    for (const row of snapshot.rows) {
      if (!row.rect) continue
      if (row.rect.x < panelRect.x - TOLERANCE || row.rect.right > panelRect.right + TOLERANCE) {
        failures.push(`第 ${row.index + 1} 行横向越出面板：${fmtRect(row.rect)}，面板 ${fmtRect(panelRect)}`)
      }
      if (listRect && (row.rect.x < listRect.x - TOLERANCE || row.rect.right > listRect.right + TOLERANCE)) {
        failures.push(`第 ${row.index + 1} 行横向越出列表：${fmtRect(row.rect)}，列表 ${fmtRect(listRect)}`)
      }
      if (row.overflow && row.overflow.scrollWidth > row.overflow.clientWidth + TOLERANCE) {
        failures.push(`第 ${row.index + 1} 行内容横向溢出：scrollWidth=${row.overflow.scrollWidth} > clientWidth=${row.overflow.clientWidth}`)
      }
    }
    if (snapshot.activeRow && listRect && !isRectInside(snapshot.activeRow.rect, listRect)) {
      failures.push(`当前播放行未完整显示在列表可视区：${fmtRect(snapshot.activeRow.rect)}，列表 ${fmtRect(listRect)}`)
    }
    if (snapshot.visibleRowCount <= 0) failures.push('播放列表没有可见行')
  }
  return { ok: failures.length === 0, failures }
}

async function inspectPopup(cdp, sessionId) {
  return evaluate(
    cdp,
    sessionId,
    `(() => {
      const round = (n) => Math.round(n * 10) / 10;
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: round(r.x), y: round(r.y), width: round(r.width), height: round(r.height), right: round(r.right), bottom: round(r.bottom) };
      };
      const overflow = (el) => {
        if (!el) return null;
        return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
      };
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
      };
      const frame = document.querySelector('.mini-popup-frame');
      const panel = document.querySelector('.mini-popup-panel');
      const menu = document.querySelector('.mini-popup-panel [role="menu"]');
      const dialog = document.querySelector('.mini-popup-panel [role="dialog"]');
      const items = [...document.querySelectorAll('.mini-popup-panel [role="menuitem"]')].map((el) => ({
        text: (el.innerText || '').replace(/\\s+/g, ' ').trim(),
        rect: rect(el),
        visible: visible(el),
        overflow: overflow(el),
      }));
      const buttons = [...document.querySelectorAll('.mini-popup-panel button')].map((el) => ({
        text: (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 60),
        aria: el.getAttribute('aria-label'),
        disabled: el.disabled,
        rect: rect(el),
        visible: visible(el),
      }));
      return {
        viewport: { width: innerWidth, height: innerHeight },
        frame: rect(frame),
        panel: panel ? { rect: rect(panel), overflow: overflow(panel), aria: panel.getAttribute('aria-label') } : null,
        menu: menu ? { rect: rect(menu), aria: menu.getAttribute('aria-label') } : null,
        dialog: dialog ? { rect: rect(dialog), aria: dialog.getAttribute('aria-label') } : null,
        items,
        buttons,
        text: (panel?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 220),
      };
    })()`
  )
}

function evaluatePopupPlacement(windowCalls, workArea, expectedFrame) {
  const failures = []
  const size = latestLogicalSize(windowCalls, 'mini-popup')
  const pos = latestPosition(windowCalls, 'mini-popup')
  if (!size) failures.push('右键弹窗未记录 plugin:window|set_size（逻辑尺寸）')
  if (!pos) failures.push('右键弹窗未记录 plugin:window|set_position（逻辑坐标）')
  if (size && pos && workArea) {
    const minX = workArea.x + POPUP_EDGE
    const minY = workArea.y + POPUP_EDGE
    const maxRight = workArea.x + workArea.width - POPUP_EDGE
    const maxBottom = workArea.y + workArea.height - POPUP_EDGE
    if (pos.x < minX - TOLERANCE || pos.y < minY - TOLERANCE ||
        pos.x + size.width > maxRight + TOLERANCE || pos.y + size.height > maxBottom + TOLERANCE) {
      failures.push(
        `右键弹窗窗口越出工作区边缘：窗口 ${pos.x},${pos.y} ${size.width}x${size.height}，` +
          `工作区 ${workArea.x},${workArea.y} ${workArea.width}x${workArea.height}，留白 ${POPUP_EDGE}px`
      )
    }
  }
  if (expectedFrame && size) {
    if (Math.abs(expectedFrame.width - size.width) > TOLERANCE || Math.abs(expectedFrame.height - size.height) > TOLERANCE) {
      failures.push(
        `右键弹窗 DOM 尺寸与窗口请求尺寸不一致：DOM ${expectedFrame.width}x${expectedFrame.height}，请求 ${size.width}x${size.height}`
      )
    }
  }
  return { ok: failures.length === 0, failures, size, position: pos }
}

function checkPopupFrameAndPanel(snapshot, label) {
  const failures = []
  if (!snapshot) return { failures: [`未取得${label}布局快照`] }
  const vw = snapshot.viewport.width
  const vh = snapshot.viewport.height
  const viewportRect = { x: 0, y: 0, right: vw, bottom: vh, width: vw, height: vh }
  if (!snapshot.frame) {
    failures.push(`${label}缺少 .mini-popup-frame`)
  } else {
    if (snapshot.frame.x < -TOLERANCE || snapshot.frame.y < -TOLERANCE ||
        snapshot.frame.right > vw + TOLERANCE || snapshot.frame.bottom > vh + TOLERANCE) {
      failures.push(`${label}透明窗口 frame 越出视口：${fmtRect(snapshot.frame)}，视口 ${vw}x${vh}`)
    }
    if (Math.abs(snapshot.frame.width - vw) > TOLERANCE || Math.abs(snapshot.frame.height - vh) > TOLERANCE) {
      failures.push(`${label}frame 未铺满同步后的弹窗视口：${fmtRect(snapshot.frame)}，视口 ${vw}x${vh}`)
    }
  }
  if (!snapshot.panel) {
    failures.push(`${label}缺少 .mini-popup-panel`)
  } else {
    if (!isRectInside(snapshot.panel.rect, viewportRect)) {
      failures.push(`${label}面板越出视口：${fmtRect(snapshot.panel.rect)}，视口 ${vw}x${vh}`)
    }
    if (snapshot.panel.overflow) {
      const { scrollWidth, clientWidth, scrollHeight, clientHeight } = snapshot.panel.overflow
      if (scrollWidth > clientWidth + TOLERANCE) {
        failures.push(`${label}面板横向溢出：scrollWidth=${scrollWidth} > clientWidth=${clientWidth}`)
      }
      if (scrollHeight > clientHeight + TOLERANCE) {
        failures.push(`${label}面板纵向溢出（内容被滚动裁切）：scrollHeight=${scrollHeight} > clientHeight=${clientHeight}`)
      }
    }
  }
  return { failures }
}

function normalizeMenuLabel(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/(?:\.{3}|…)+\s*$/, '')
    .trim()
}

function assertExpectedMenuItems(items, expectedItems, label, failures) {
  if (!expectedItems || expectedItems.length === 0) return
  const names = new Set((items || []).map((item) => normalizeMenuLabel(item.text)))
  for (const expected of expectedItems) {
    const normalized = normalizeMenuLabel(expected)
    if (!names.has(normalized)) {
      failures.push(`${label}缺少预期菜单项：${expected}（实际：${JSON.stringify([...names])}）`)
    }
  }
}

export function evaluatePopupMenu(snapshot, windowCalls, workArea, options = {}) {
  const label = options.label || '右键主菜单'
  const failures = []
  if (!snapshot) return { ok: false, failures: [`未取得${label}布局快照`] }
  failures.push(...checkPopupFrameAndPanel(snapshot, label).failures)
  failures.push(...evaluatePopupPlacement(windowCalls, workArea, snapshot.frame).failures)
  if (!snapshot.menu) failures.push(`缺少${label} [role="menu"]`)
  if (!snapshot.items || snapshot.items.length === 0) {
    failures.push(`${label}没有任何 [role="menuitem"]`)
  } else {
    if (snapshot.items.length < 4) {
      failures.push(`${label}项过少：${snapshot.items.length} 项（至少应有显示歌词/播放列表/加入歌单/返回主界面）`)
    }
    const panelRect = snapshot.panel?.rect
    for (const [index, item] of snapshot.items.entries()) {
      if (!item.visible || !isPositiveRect(item.rect)) {
        failures.push(`${label}第 ${index + 1} 项不可见/无尺寸：${JSON.stringify(item.text)} ${fmtRect(item.rect)}`)
        continue
      }
      if (panelRect && !isRectInside(item.rect, panelRect)) {
        failures.push(`${label}第 ${index + 1} 项越出/裁切于面板：${JSON.stringify(item.text)} ${fmtRect(item.rect)}，面板 ${fmtRect(panelRect)}`)
      }
    }
    assertExpectedMenuItems(snapshot.items, options.expectedItems, label, failures)
  }
  return { ok: failures.length === 0, failures }
}

export function evaluatePopupPlaylist(snapshot, windowCalls, workArea) {
  const failures = []
  if (!snapshot) return { ok: false, failures: ['未取得右键二级歌单面板布局快照'] }
  failures.push(...checkPopupFrameAndPanel(snapshot, '右键二级歌单面板').failures)
  failures.push(...evaluatePopupPlacement(windowCalls, workArea, snapshot.frame).failures)
  if (!snapshot.dialog) {
    failures.push('缺少右键二级歌单面板 [role="dialog"]（添加到歌单）')
  } else {
    const panelRect = snapshot.panel?.rect
    if (panelRect && !isRectInside(snapshot.dialog.rect, panelRect)) {
      failures.push(`二级歌单面板内容越出 .mini-popup-panel：${fmtRect(snapshot.dialog.rect)}，面板 ${fmtRect(panelRect)}`)
    }
  }
  const viewportRect = {
    x: 0,
    y: 0,
    right: snapshot.viewport.width,
    bottom: snapshot.viewport.height,
    width: snapshot.viewport.width,
    height: snapshot.viewport.height,
  }
  const panelRect = snapshot.panel?.rect
  const buttons = (snapshot.buttons || []).filter((b) => b.visible)
  if (buttons.length < 4) {
    failures.push(`二级歌单面板可操作按钮过少：${buttons.length} 个（预期含关闭/我喜欢/歌单/新建歌单/取消）`)
  }
  for (const btn of buttons) {
    if (!isPositiveRect(btn.rect)) continue
    if (panelRect && !isRectInside(btn.rect, panelRect)) {
      failures.push(`二级面板按钮越出/裁切于面板：${JSON.stringify(btn.aria || btn.text)} ${fmtRect(btn.rect)}，面板 ${fmtRect(panelRect)}`)
    }
    if (!isRectInside(btn.rect, viewportRect)) {
      failures.push(`二级面板按钮越出视口：${JSON.stringify(btn.aria || btn.text)} ${fmtRect(btn.rect)}，视口 ${snapshot.viewport.width}x${snapshot.viewport.height}`)
    }
  }
  const closeButton = buttons.find((b) => b.aria === '关闭' || b.aria === 'Close')
  if (!closeButton) failures.push('二级歌单面板缺少可关闭按钮（aria-label=关闭）')
  const footerLabels = ['新建歌单', '取消']
  for (const label of footerLabels) {
    if (!buttons.some((b) => b.text.includes(label))) failures.push(`二级歌单面板缺少底部操作按钮：${label}`)
  }
  return { ok: failures.length === 0, failures }
}

/**
 * Aura 弹窗：主菜单与二级菜单是两个并列的 .mini-popup-panel（标准版 / Pro 是用
 * 一个面板在菜单与歌单 dialog 之间切换）。这里按面板数组检查每块面板的越界、
 * 滚动溢出与行项裁切。
 */
async function inspectAuraPopup(cdp, sessionId) {
  return evaluate(
    cdp,
    sessionId,
    `(() => {
      const round = (n) => Math.round(n * 10) / 10;
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: round(r.x), y: round(r.y), width: round(r.width), height: round(r.height), right: round(r.right), bottom: round(r.bottom) };
      };
      const overflow = (el) => {
        if (!el) return null;
        return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
      };
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
      };
      const frame = document.querySelector('.mini-popup-frame');
      const panels = [...document.querySelectorAll('.mini-popup-panel')].map((panel, index) => {
        const menus = [...panel.querySelectorAll('[role="menu"]')].map((el) => ({
          aria: el.getAttribute('aria-label'),
          rect: rect(el),
        }));
        const items = [...panel.querySelectorAll('[role="menuitem"]')].map((el) => ({
          text: (el.innerText || '').replace(/\\s+/g, ' ').trim(),
          aria: el.getAttribute('aria-label'),
          disabled: el.getAttribute('aria-disabled') === 'true' || el.disabled === true,
          rect: rect(el),
          visible: visible(el),
          overflow: overflow(el),
        }));
        return {
          index,
          rect: rect(panel),
          overflow: overflow(panel),
          menus,
          items,
          text: (panel.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 260),
        };
      });
      return {
        viewport: { width: innerWidth, height: innerHeight },
        frame: rect(frame),
        frameOverflow: overflow(frame),
        panels,
        text: (frame?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 300),
      };
    })()`
  )
}

function checkAuraPopupPanels(snapshot, label) {
  const failures = []
  if (!snapshot) return { failures: [`未取得${label}布局快照`] }
  const vw = snapshot.viewport.width
  const vh = snapshot.viewport.height
  const viewportRect = { x: 0, y: 0, right: vw, bottom: vh, width: vw, height: vh }
  if (!snapshot.frame) {
    failures.push(`${label}缺少 .mini-popup-frame`)
  } else {
    if (snapshot.frame.x < -TOLERANCE || snapshot.frame.y < -TOLERANCE ||
        snapshot.frame.right > vw + TOLERANCE || snapshot.frame.bottom > vh + TOLERANCE) {
      failures.push(`${label}透明窗口 frame 越出视口：${fmtRect(snapshot.frame)}，视口 ${vw}x${vh}`)
    }
    if (Math.abs(snapshot.frame.width - vw) > TOLERANCE || Math.abs(snapshot.frame.height - vh) > TOLERANCE) {
      failures.push(`${label}frame 未铺满同步后的弹窗视口：${fmtRect(snapshot.frame)}，视口 ${vw}x${vh}`)
    }
  }
  const panels = snapshot.panels || []
  if (!panels.length) failures.push(`${label}缺少 .mini-popup-panel`)
  for (const panel of panels) {
    const panelName = `${label}第 ${panel.index + 1} 块面板`
    if (!isPositiveRect(panel.rect)) {
      failures.push(`${panelName}无可见尺寸：${fmtRect(panel.rect)}`)
      continue
    }
    if (!isRectInside(panel.rect, viewportRect)) {
      failures.push(`${panelName}越出视口：${fmtRect(panel.rect)}，视口 ${vw}x${vh}`)
    }
    if (panel.overflow) {
      const { scrollWidth, clientWidth, scrollHeight, clientHeight } = panel.overflow
      if (scrollWidth > clientWidth + TOLERANCE) {
        failures.push(`${panelName}横向溢出：scrollWidth=${scrollWidth} > clientWidth=${clientWidth}`)
      }
      if (scrollHeight > clientHeight + TOLERANCE) {
        failures.push(`${panelName}纵向溢出（内容被滚动裁切）：scrollHeight=${scrollHeight} > clientHeight=${clientHeight}`)
      }
    }
    for (const [index, item] of (panel.items || []).entries()) {
      if (!item.visible || !isPositiveRect(item.rect)) {
        failures.push(`${panelName}第 ${index + 1} 项不可见/无尺寸：${JSON.stringify(item.text)} ${fmtRect(item.rect)}`)
        continue
      }
      if (!isRectInside(item.rect, panel.rect)) {
        failures.push(`${panelName}第 ${index + 1} 项越出/裁切于面板：${JSON.stringify(item.text)} ${fmtRect(item.rect)}，面板 ${fmtRect(panel.rect)}`)
      }
      if (!isRectInside(item.rect, viewportRect)) {
        failures.push(`${panelName}第 ${index + 1} 项越出视口：${JSON.stringify(item.text)} ${fmtRect(item.rect)}，视口 ${vw}x${vh}`)
      }
    }
  }
  return { failures }
}

export function evaluateAuraPopupMenu(snapshot, windowCalls, workArea, options = {}) {
  const label = options.label || 'Aura 右键主菜单'
  const failures = []
  if (!snapshot) return { ok: false, failures: [`未取得${label}布局快照`] }
  const panels = snapshot.panels || []
  if (panels.length !== 1) {
    failures.push(`${label}应只渲染 1 块主面板，实际 ${panels.length} 块`)
  }
  failures.push(...checkAuraPopupPanels(snapshot, label).failures)
  failures.push(...evaluatePopupPlacement(windowCalls, workArea, snapshot.frame).failures)
  const main = panels[0]
  if (main) {
    if (!main.menus?.some((menu) => menu.aria === 'mini 播放器操作')) {
      failures.push(`${label}缺少 aria-label="mini 播放器操作" 的主菜单 [role="menu"]`)
    }
    assertExpectedMenuItems(main.items, options.expectedItems, label, failures)
  }
  return { ok: failures.length === 0, failures }
}

export function evaluateAuraPopupSubmenu(snapshot, windowCalls, workArea, options = {}) {
  const label = options.label || 'Aura 右键二级面板'
  const failures = []
  if (!snapshot) return { ok: false, failures: [`未取得${label}布局快照`] }
  const panels = snapshot.panels || []
  if (panels.length !== 2) {
    failures.push(`${label}应有主面板 + 二级面板共 2 块，实际 ${panels.length} 块`)
  }
  failures.push(...checkAuraPopupPanels(snapshot, label).failures)
  failures.push(...evaluatePopupPlacement(windowCalls, workArea, snapshot.frame).failures)
  const [main, submenu] = panels
  if (main) {
    if (!main.menus?.some((menu) => menu.aria === 'mini 播放器操作')) {
      failures.push(`${label}缺少 aria-label="mini 播放器操作" 的主菜单 [role="menu"]`)
    }
    assertExpectedMenuItems(main.items, options.expectedMainItems, `${label}主菜单`, failures)
  }
  if (submenu) {
    if (!submenu.menus?.some((menu) => menu.aria === options.submenuAria)) {
      failures.push(`${label}缺少 aria-label="${options.submenuAria}" 的二级菜单 [role="menu"]`)
    }
    assertExpectedMenuItems(submenu.items, options.expectedSubmenuItems, `${label}二级菜单`, failures)
  }
  return { ok: failures.length === 0, failures }
}

function describeFailureList(failures) {
  return failures && failures.length ? failures : []
}

async function launchBrowser({ chromePath, profileDir }) {
  const chrome = spawn(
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
      '--window-size=240,240',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  )
  let stderr = ''
  chrome.stderr.on('data', (chunk) => {
    stderr += String(chunk)
  })
  const activePortFile = path.join(profileDir, 'DevToolsActivePort')
  if (!(await waitForFile(activePortFile, 15000))) {
    throw new Error(`Chrome 未启动（DevToolsActivePort 未生成）\n${stderr.slice(-1200)}`)
  }
  const [devtoolsPort, devtoolsPath] = readFileSync(activePortFile, 'utf8').trim().split('\n')
  const cdp = new CdpClient(`ws://127.0.0.1:${devtoolsPort}${devtoolsPath}`)
  await cdp.opened
  return { chrome, cdp }
}

async function attachPage(cdp, stubSource, url, initialViewport, timeoutMs) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  await cdp.send('Runtime.enable', {}, sessionId)
  await cdp.send('Page.enable', {}, sessionId)
  await cdp.send('Log.enable', {}, sessionId)
  await setViewport(cdp, sessionId, initialViewport.width, initialViewport.height)
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: stubSource }, sessionId)
  const loadWaiter = cdp.waitForEvent('Page.loadEventFired', sessionId, timeoutMs)
  await cdp.send('Page.navigate', { url }, sessionId)
  await loadWaiter
  return { targetId, sessionId }
}

async function runProbe({ edition, distDir, chromePath, timeoutMs, regularSide, screenshotArg, log }) {
  const isAura = edition === 'aura'
  const tmpRoot = mkdtempSync(path.join(tmpdir(), 'jlocal-mini-layout-'))
  const profileDir = path.join(tmpRoot, 'chrome-profile')
  mkdirSync(profileDir, { recursive: true })
  let server
  let chrome
  let cdp
  const scenarios = []
  const screenshots = []
  let mainExceptions = []
  let popupExceptions = []
  let popupWorkArea = null
  let payload = null
  let mainSession = null
  let popupTargetId = null

  const addScenario = (id, name, ok, failures, extra = {}) => {
    const item = { id, name, ok, failures: describeFailureList(failures), ...extra }
    scenarios.push(item)
    const icon = ok ? '✅' : '❌'
    log(`${icon} ${name}${!ok && item.failures.length ? `：${item.failures.join('；')}` : ''}`)
    return item
  }
  const screenshotScenario = async (sessionId, id) => {
    const target = resolveScreenshotTarget(screenshotArg, id)
    if (!target) return null
    const saved = await captureScreenshot(cdp, sessionId, target)
    if (saved) screenshots.push(saved)
    return saved
  }

  try {
    server = await startStaticServer(distDir)
    const port = server.address().port
    const baseUrl = `http://127.0.0.1:${port}/`
    const launched = await launchBrowser({ chromePath, profileDir })
    chrome = launched.chrome
    cdp = launched.cdp
    const stubSource = buildMiniStubSource()
    const mainStubSource = isAura ? `${stubSource}\n${buildAuraQueueSeedSource()}` : stubSource
    if (isAura) {
      log('ℹ️ Aura 队列夹具：localStorage 注入 12 首持久化播放队列快照（不调用 store / 不改 DOM / 不触发音频）')
    }

    const main = await attachPage(cdp, mainStubSource, baseUrl, { width: 240, height: 240 }, timeoutMs)
    mainSession = main.sessionId

    if (isAura) {
      // Aura 是纯听歌端：启动后直接是 Mini，不经过主界面侧栏，也没有「进入 mini 模式」按钮
      const auraMiniReady = await waitForCondition(
        cdp,
        mainSession,
        `!!document.querySelector('[data-aura-view="mini"] [data-mini-player-root]') && document.documentElement.classList.contains('mini-mode') && !document.querySelector('.sidebar-shell')`,
        timeoutMs
      )
      if (!auraMiniReady) {
        addScenario('enter-mini', 'Aura 启动直接进入 Windows Mini（240×240）', false, [
          'Aura 启动后未在超时时间内出现 [data-aura-view="mini"] [data-mini-player-root] / html.mini-mode（或错误地出现主界面侧栏）',
        ])
        mainExceptions = collectExceptions(cdp, mainSession)
        return {
          ok: false,
          failures: scenarios.flatMap((s) => s.failures),
          scenarios,
          screenshots,
          exceptions: { main: mainExceptions, popup: popupExceptions },
        }
      }
    } else {
      const shellReady = await waitForCondition(
        cdp,
        mainSession,
        `!!document.querySelector('.sidebar-shell') && !!document.querySelector('button[aria-label="进入 mini 模式"]')`,
        timeoutMs
      )
      if (!shellReady) {
        addScenario('enter-mini', `${edition} 进入 Windows Mini（240×240）`, false, [
          `${edition} 主界面启动后未在超时时间内找到 .sidebar-shell / 进入 mini 模式按钮`,
        ])
        mainExceptions = collectExceptions(cdp, mainSession)
        return {
          ok: false,
          failures: scenarios.flatMap((s) => s.failures),
          scenarios,
          screenshots,
          exceptions: { main: mainExceptions, popup: popupExceptions },
        }
      }

      await evaluate(
        cdp,
        mainSession,
        `(() => { const b = document.querySelector('button[aria-label="进入 mini 模式"]'); if (b) b.click(); return !!b })()`
      )
      const entered = await waitForCondition(
        cdp,
        mainSession,
        `!!document.querySelector('[data-mini-player-root]') && document.documentElement.classList.contains('mini-mode')`,
        timeoutMs
      )
      if (!entered) {
        addScenario('enter-mini', `${edition} 进入 Windows Mini（240×240）`, false, [
          `点击主界面「进入 mini 模式」后超时未出现 [data-mini-player-root] / html.mini-mode`,
        ])
        mainExceptions = collectExceptions(cdp, mainSession)
        return {
          ok: false,
          failures: scenarios.flatMap((s) => s.failures),
          scenarios,
          screenshots,
          exceptions: { main: mainExceptions, popup: popupExceptions },
        }
      }
    }
    await sleep(650)
    const initialSize = await waitForRequestedSize(
      cdp,
      mainSession,
      'main',
      (s) => s.width === MINI_MIN_SIDE && s.height === MINI_MIN_SIDE,
      timeoutMs
    )
    if (initialSize.matched) {
      await syncViewportToSize(cdp, mainSession, initialSize.matched.width, initialSize.matched.height, 260)
    }

    // 1) 最小尺寸 240×240 主界面
    {
      const side = MINI_MIN_SIDE
      await syncViewportToSize(cdp, mainSession, side, side, 300)
      await hoverMini(cdp, mainSession, side / 2, Math.min(side - 40, 150))
      const snapshot = await inspectMiniBase(cdp, mainSession)
      const failures = []
      if (!initialSize.matched) {
        failures.push('进入 Mini 后未记录到 240×240 的 plugin:window|set_size 请求')
      }
      failures.push(...evaluateMiniBase(snapshot, { width: side, height: side }).failures)
      const shot = await screenshotScenario(mainSession, `base-${side}x${side}`)
      addScenario('base-240x240', `主界面最小尺寸 ${side}×${side}`, failures.length === 0, failures, {
        viewport: snapshot?.viewport,
        requestedSize: initialSize.matched || initialSize.latest || null,
        screenshot: shot || null,
        snapshot,
      })
    }

    // 2) 常规尺寸对照（默认 320×320）
    {
      const side = regularSide
      await syncViewportToSize(cdp, mainSession, side, side, 300)
      await hoverMini(cdp, mainSession, side / 2, Math.min(side - 40, side * 0.55))
      const snapshot = await inspectMiniBase(cdp, mainSession)
      const failures = evaluateMiniBase(snapshot, { width: side, height: side }).failures
      const shot = await screenshotScenario(mainSession, `base-${side}x${side}`)
      addScenario(`base-${side}x${side}`, `主界面常规尺寸对照 ${side}×${side}`, failures.length === 0, failures, {
        viewport: snapshot?.viewport,
        requestedSize: { width: side, height: side },
        screenshot: shot || null,
        snapshot,
      })
    }

    // 3) 右键弹窗：回到最小尺寸 240×240，在屏幕右下角附近右键，覆盖主菜单与二级歌单面板
    await syncViewportToSize(cdp, mainSession, MINI_MIN_SIDE, MINI_MIN_SIDE, 260)
    await evaluate(cdp, mainSession, `window.__PROBE_STATE__.outerPosition = { x: 1040, y: 560 }`)
    await hoverMini(cdp, mainSession, 120, 120)
    await sleep(200)
    {
      const editionLabel = edition === 'standard' ? '' : `${edition === 'pro' ? 'Pro' : 'Aura'} `
      const mainMenuTitle = `${editionLabel}右键主菜单（240×240 屏幕右下角）`
      const submenuScenarioId = isAura ? 'popup-add-playlist' : 'popup-playlist-panel'
      const submenuTitle = isAura
        ? 'Aura 右键「加入歌单」二级面板（240×240 屏幕右下角）'
        : `${editionLabel}右键二级歌单面板（240×240 屏幕右下角）`
      const standardMenuItems = ['显示歌词', '显示播放列表', '加入歌单', '最小化', '返回主界面']
      const auraMenuItems = ['显示小窗歌词', '显示播放列表', '切换歌单', '加入歌单', '设置']
      const beforeEvents = await readEmittedEvents(cdp, mainSession)
      const beforeUpdateCount = beforeEvents.filter((e) => e.event === 'mini-popup-update').length
      await rightClick(cdp, mainSession, 232, 232)
      const emitted = await waitForCondition(
        cdp,
        mainSession,
        `((window.__PROBE_EMITTED_EVENTS__ || []).filter((e) => e.event === 'mini-popup-update').length) > ${beforeUpdateCount}`,
        Math.min(timeoutMs, 6000),
        120
      )
      const events = await readEmittedEvents(cdp, mainSession)
      const updates = events.filter((e) => e.event === 'mini-popup-update')
      payload = updates.length ? updates[updates.length - 1].payload : null
      popupWorkArea = payload?.workArea || null
      if (!emitted || !payload) {
        addScenario('popup-main-menu', mainMenuTitle, false, [
          `在 240×240 Mini 上右键后超时未捕获 mini-popup-update 事件（${edition} 右键弹窗未完成 show）`,
        ])
        addScenario(submenuScenarioId, submenuTitle, false, [
          '因右键主菜单未打开，无法继续检查二级面板',
        ])
      } else {
        // 打开真实弹窗页面 ?miniPopup=1，把主窗口发出的真实 payload 交给它渲染
        const popupPage = await attachPage(
          cdp,
          stubSource,
          `${baseUrl}?miniPopup=1`,
          { width: 256, height: 360 },
          timeoutMs
        )
        popupTargetId = popupPage.targetId
        const popupSession = popupPage.sessionId
        await waitForCondition(cdp, popupSession, `!!window.__PROBE_EMIT__`, 3000)
        await sleep(500)
        const handledUpdate = await evaluate(
          cdp,
          popupSession,
          `window.__PROBE_EMIT__('mini-popup-update', ${JSON.stringify(payload)})`
        )
        const menuShown = await waitForCondition(
          cdp,
          popupSession,
          `!!document.querySelector('.mini-popup-panel [role="menu"]')`,
          timeoutMs
        )
        if (!handledUpdate || !menuShown) {
          addScenario('popup-main-menu', mainMenuTitle, false, [
            `弹窗页面未渲染主菜单（mini-popup-update 监听命中数=${handledUpdate}）`,
          ])
          addScenario(submenuScenarioId, submenuTitle, false, [
            '因弹窗主菜单未渲染，无法继续检查二级面板',
          ])
        } else {
          await syncViewportUntilStable(cdp, popupSession, 'mini-popup')
          const menuCalls = await readWindowCalls(cdp, popupSession)
          const menuSnapshot = isAura
            ? await inspectAuraPopup(cdp, popupSession)
            : await inspectPopup(cdp, popupSession)
          const menuFailures = isAura
            ? evaluateAuraPopupMenu(menuSnapshot, menuCalls, popupWorkArea, {
                label: 'Aura 右键主菜单',
                expectedItems: auraMenuItems,
              }).failures
            : evaluatePopupMenu(
                menuSnapshot,
                menuCalls,
                popupWorkArea,
                edition === 'pro'
                  ? { label: 'Pro 右键主菜单', expectedItems: standardMenuItems }
                  : {}
              ).failures
          const menuShot = await screenshotScenario(popupSession, 'popup-main-menu')
          addScenario('popup-main-menu', mainMenuTitle, menuFailures.length === 0, menuFailures, {
            viewport: menuSnapshot?.viewport,
            anchor: { x: payload.anchorX, y: payload.anchorY },
            workArea: popupWorkArea,
            windowCalls: menuCalls,
            screenshot: menuShot || null,
            snapshot: menuSnapshot,
          })

          // 点击「加入歌单」进入二级面板（标准版/Pro 为单面板内 dialog，Aura 为并列的二级面板）
          await evaluate(
            cdp,
            popupSession,
            `(() => {
              const item = [...document.querySelectorAll('.mini-popup-panel [role="menuitem"]')]
                .find((el) => (el.innerText || '').includes('加入歌单'));
              if (item) item.click();
              return !!item;
            })()`
          )
          const dialogShown = await waitForCondition(
            cdp,
            popupSession,
            isAura
              ? `document.querySelectorAll('.mini-popup-panel').length >= 2 && !!document.querySelector('.mini-popup-panel [role="menu"][aria-label="加入歌单"]')`
              : `!!document.querySelector('.mini-popup-panel [role="dialog"]')`,
            timeoutMs
          )
          if (!dialogShown) {
            addScenario(submenuScenarioId, submenuTitle, false, [
              isAura
                ? '点击「加入歌单」后未出现第二块 .mini-popup-panel / aria-label="加入歌单" 的二级菜单'
                : '点击「加入歌单…」后未出现 [role="dialog"] 二级歌单面板',
            ])
          } else {
            await syncViewportUntilStable(cdp, popupSession, 'mini-popup')
            const playlistCalls = await readWindowCalls(cdp, popupSession)
            const playlistSnapshot = isAura
              ? await inspectAuraPopup(cdp, popupSession)
              : await inspectPopup(cdp, popupSession)
            const playlistFailures = isAura
              ? evaluateAuraPopupSubmenu(playlistSnapshot, playlistCalls, popupWorkArea, {
                  label: 'Aura 右键「加入歌单」二级面板',
                  submenuAria: '加入歌单',
                  expectedMainItems: auraMenuItems,
                  expectedSubmenuItems: [
                    '我喜欢',
                    ...SAMPLE_PLAYLISTS.map((playlist) => playlist.name),
                    '新建歌单',
                  ],
                }).failures
              : evaluatePopupPlaylist(playlistSnapshot, playlistCalls, popupWorkArea).failures
            const playlistShot = await screenshotScenario(popupSession, submenuScenarioId)
            addScenario(submenuScenarioId, submenuTitle, playlistFailures.length === 0, playlistFailures, {
              viewport: playlistSnapshot?.viewport,
              anchor: { x: payload.anchorX, y: payload.anchorY },
              workArea: popupWorkArea,
              windowCalls: playlistCalls,
              screenshot: playlistShot || null,
              snapshot: playlistSnapshot,
            })
          }
        }
        popupExceptions = collectExceptions(cdp, popupSession)
      }
      await evaluate(cdp, mainSession, `window.__PROBE_STATE__.outerPosition = { x: 0, y: 0 }`)
      if (popupTargetId) {
        try {
          await cdp.send('Target.closeTarget', { targetId: popupTargetId })
        } catch {
          // ignore
        }
        popupTargetId = null
      }
    }

    // 4) 打开 / 关闭正在播放列表面板：最小尺寸与常规尺寸
    const runQueueScenario = async (side) => {
      await syncViewportToSize(cdp, mainSession, side, side, 260)
      await hoverMini(cdp, mainSession, side / 2, 150)
      const beforeCalls = await readWindowCalls(cdp, mainSession)
      const beforeCount = latestMainSizeCallCount(beforeCalls, 'main')
      await evaluate(cdp, mainSession, `window.__PROBE_EMIT__('mini-popup-action', { type: 'toggle-queue' })`)
      const opened = await waitForCondition(
        cdp,
        mainSession,
        `!!document.querySelector('[data-mini-queue-panel]')`,
        timeoutMs
      )
      const expectedHeight = side + MINI_QUEUE_EXTENT
      const sizeResult = await waitForRequestedSize(
        cdp,
        mainSession,
        'main',
        (s, calls) => {
          const counted = latestMainSizeCallCount(calls, 'main')
          return counted > beforeCount && s.width === side && s.height === expectedHeight
        },
        4500
      )
      if (sizeResult.matched) {
        await syncViewportToSize(cdp, mainSession, sizeResult.matched.width, sizeResult.matched.height, 420)
      } else if (sizeResult.latest) {
        await syncViewportToSize(cdp, mainSession, sizeResult.latest.width, sizeResult.latest.height, 420)
      }
      await hoverMini(cdp, mainSession, side / 2, Math.min(side - 42, 150))
      const snapshot = await inspectMiniQueue(cdp, mainSession)
      const failures = []
      if (!opened) failures.push('发送 toggle-queue 动作后超时未出现 [data-mini-queue-panel]')
      failures.push(
        ...evaluateMiniQueue(snapshot, {
          side,
          expectedHeight,
          requestedSize: sizeResult.matched || sizeResult.latest,
        }).failures
      )
      const shot = await screenshotScenario(mainSession, `queue-${side}x${expectedHeight}`)
      addScenario(
        `queue-${side}x${expectedHeight}`,
        `正在播放列表面板 ${side}×${expectedHeight}`,
        failures.length === 0,
        failures,
        {
          viewport: snapshot?.viewport,
          requestedSize: sizeResult.matched || sizeResult.latest || null,
          screenshot: shot || null,
          snapshot,
        }
      )
      // 关闭列表面板，触发窗口高度回到 side×side，为下一场景复位
      const beforeClose = await readWindowCalls(cdp, mainSession)
      const closeCount = latestMainSizeCallCount(beforeClose, 'main')
      await evaluate(cdp, mainSession, `window.__PROBE_EMIT__('mini-popup-action', { type: 'toggle-queue' })`)
      const closed = await waitForCondition(
        cdp,
        mainSession,
        `!document.querySelector('[data-mini-queue-panel]')`,
        3000
      )
      const closeSize = await waitForRequestedSize(
        cdp,
        mainSession,
        'main',
        (s, calls) => latestMainSizeCallCount(calls, 'main') > closeCount && s.width === side && s.height === side,
        3500
      )
      if (closeSize.matched) {
        await syncViewportToSize(cdp, mainSession, side, side, 300)
      }
      if (!closed) {
        addScenario(`queue-close-${side}`, `关闭正在播放列表面板（${side} 宽）`, false, [
          '再次发送 toggle-queue 后超时未移除 [data-mini-queue-panel]',
        ])
      } else if (!closeSize.matched) {
        addScenario(`queue-close-${side}`, `关闭正在播放列表面板（${side} 宽）`, false, [
          `关闭播放列表后窗口未请求回到 ${side}×${side}（实际最新 ${JSON.stringify(closeSize.latest)}）`,
        ])
      }
    }

    await runQueueScenario(MINI_MIN_SIDE)
    await runQueueScenario(regularSide)

    mainExceptions = collectExceptions(cdp, mainSession)
    if (mainExceptions.length) {
      addScenario('main-exceptions', '主界面运行期无未捕获异常', false, [
        `主界面未捕获异常: ${mainExceptions.slice(0, 3).join(' | ')}`,
      ])
    } else {
      addScenario('main-exceptions', '主界面运行期无未捕获异常', true, [])
    }
    if (popupExceptions.length) {
      addScenario('popup-exceptions', '右键弹窗运行期无未捕获异常', false, [
        `弹窗页未捕获异常: ${popupExceptions.slice(0, 3).join(' | ')}`,
      ])
    } else if (payload) {
      addScenario('popup-exceptions', '右键弹窗运行期无未捕获异常', true, [])
    }

    const failures = scenarios.flatMap((s) => s.failures)
    return {
      ok: failures.length === 0,
      failures,
      scenarios,
      screenshots,
      exceptions: { main: mainExceptions, popup: popupExceptions },
    }
  } finally {
    if (popupTargetId) {
      try {
        await cdp?.send('Target.closeTarget', { targetId: popupTargetId })
      } catch {
        // ignore
      }
    }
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
    await new Promise((resolve) => {
      if (!chrome || chrome.exitCode !== null) return resolve()
      const timer = setTimeout(resolve, 800)
      chrome.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    await new Promise((resolve) => server?.close(resolve))
    // Chrome 退出瞬间 Windows 仍可能占用 Crashpad 文件，清理失败不影响探针结果
    for (let i = 0; i < 3; i++) {
      try {
        rmSync(tmpRoot, { recursive: true, force: true })
        break
      } catch {
        await sleep(150)
      }
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const chromePath = findChrome(args.chrome)
  if (!chromePath) {
    console.error('❌ 未找到 Chrome/Chromium/Edge 可执行文件；可用 --chrome <path> 或 CHROME_BIN 指定')
    process.exit(2)
  }
  const indexPath = path.join(args.dist, 'index.html')
  if (!existsSync(indexPath)) {
    console.error(`❌ 未找到生产构建 ${indexPath}；请先执行 npm run build`)
    process.exit(2)
  }
  const editionError = verifyEditionDist(args.dist, args.edition)
  if (editionError) {
    console.error(`❌ 版本校验失败：${editionError}`)
    process.exit(2)
  }

  const started = Date.now()
  const lines = []
  const log = (line) => {
    lines.push(line)
    if (!args.quiet) console.log(line)
  }
  let result
  try {
    const probe = await runProbe({
      edition: args.edition,
      distDir: args.dist,
      chromePath,
      timeoutMs: args.timeoutMs,
      regularSide: args.regularSide,
      screenshotArg: args.screenshot,
      log,
    })
    result = {
      ...probe,
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      edition: args.edition,
      dist: args.dist,
      chrome: chromePath,
      regularSide: args.regularSide,
      queueFixture: args.edition === 'aura' ? 'localStorage-play-queue-session-structure-12' : 'backend-last-played-12',
      screenshots: probe.screenshots,
    }
  } catch (error) {
    result = {
      ok: false,
      failures: [`探针执行异常: ${error?.message || error}`],
      scenarios: [],
      screenshots: [],
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      edition: args.edition,
      dist: args.dist,
      chrome: chromePath,
      regularSide: args.regularSide,
    }
  }

  if (args.jsonOut) {
    mkdirSync(path.dirname(args.jsonOut), { recursive: true })
    writeFileSync(args.jsonOut, `${JSON.stringify(result, null, 2)}\n`, 'utf8')
  }
  if (args.jsonOut && !args.quiet) {
    console.log(`JSON 结果：${args.jsonOut}`)
  }
  if (args.screenshot && !args.quiet && result.screenshots?.length) {
    console.log(`截图（${result.screenshots.length} 张）：${result.screenshots.join(', ')}`)
  }
  if (!args.quiet) {
    console.log(`耗时：${result.durationMs}ms`)
  }
  if (result.ok) {
    if (!args.quiet) {
      console.log(`✅ ${args.edition} Mini 布局探针通过：${result.scenarios.length} 个检查场景（${result.durationMs}ms）`)
    }
  } else {
    if (!args.quiet) {
      console.error(`❌ ${args.edition} Mini 布局探针失败：${result.failures.length} 项失败（${result.durationMs}ms）`)
      for (const failure of result.failures) console.error(`- ${failure}`)
    }
  }
  process.exit(result.ok ? 0 : result.failures.some((f) => f.startsWith('探针执行异常')) ? 2 : 1)
}

const isDirectRun =
  !!process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectRun) {
  main().catch((error) => {
    console.error(`❌ Mini 布局探针异常：${error?.stack || error}`)
    process.exit(2)
  })
}
