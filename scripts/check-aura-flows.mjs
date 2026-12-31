/**
 * Aura Mini ↔ 歌词核心行为流程浏览器探针（pilot）
 *
 * 目的：
 * - 在无头 Chrome 中加载真实 Aura 前端构建（vite build --mode aura），用最小 Tauri 桩启动，
 *   验证 Aura 启动直达 Mini → 进入歌词 → 返回 Mini 的真实交互与窗口尺寸请求。
 * - 复用共享内核实的事件/窗口 IPC 形状，不调用应用 store 伪造状态，不改生产源码。
 *
 * 覆盖场景（至少）：
 * 1) startup-mini：启动直接进入 Aura Mini（[data-aura-view="mini"] [data-mini-player-root]），
 *    无标准版 .sidebar-shell / 进入 mini 按钮，未捕获异常 0；
 * 2) mini-to-lyrics：真实点击 Mini 展开键 [data-mini-control="return"]，等待过渡完成，
 *    [data-aura-view="lyrics"] 可见，记录 plugin:window|set_size 请求 1200×750；
 * 3) lyrics-to-mini：真实点击歌词退出按钮 .lyrics-immersive-exit，等待过渡完成，
 *    回到可见 Mini，记录 plugin:window|set_size 请求 240×240；
 * 4) roundtrip-esc（额外稳定性）：真实双击封面进入歌词，再按 Esc 返回 Mini，记录两次窗口请求；
 * 5) runtime-health：运行期未捕获异常 0、未触发播放/解码命令、无正在播放的媒体元素。
 *
 * 约束：
 * - 不连接真实曲库、不播放/解码音频（--mute-audio，不触发播放）；
 * - 临时 Chrome profile，本地静态服务器只读加载 dist；
 * - 退出码：0 通过；1 判定失败（含缺 dist）；2 参数/脚本错误。
 */
import { spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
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

const MINI_SIZE = 240
const RESTORE_SIZE = { width: 1200, height: 750 }
const TOLERANCE = 1
const DEFAULT_TIMEOUT_MS = 20000
const MIN_TIMEOUT_MS = 3000
const MAX_TIMEOUT_MS = 120000

const SAMPLE_SONGS = Array.from({ length: 12 }, (_, i) => {
  const n = i + 1
  return {
    id: `probe-song-${n}`,
    title: n === 1 ? 'Probe Song For Aura Flows' : `Probe Song ${n}`,
    artist: n === 1 ? 'Probe Artist' : `Probe Artist ${n}`,
    album: n === 1 ? 'Probe Album' : `Probe Album ${n}`,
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
]

const SAMPLE_LYRICS = {
  type: 'embedded',
  content: [
    '[00:00.00]Probe lyric line one',
    '[00:04.00]Probe lyric line two',
    '[00:08.00]Probe lyric line three',
    '[00:12.00]Probe lyric line four',
  ].join('\n'),
}

const WORK_AREA = {
  name: 'probe-monitor',
  scaleFactor: 1,
  position: { x: 0, y: 0 },
  size: { width: 1280, height: 800 },
  workArea: { position: { x: 0, y: 0 }, size: { width: 1280, height: 800 } },
}

const PLAYBACK_COMMAND_PATTERN =
  /^(play_song|pause_song|resume_song|stop_song|seek_song|prepare_next_song|play_audio|decode_audio|load_audio|set_output_device|toggle_play|pause|resume_playback)/i

function usage() {
  return (
    'usage: node scripts/check-aura-flows.mjs [--dist <dir>] [--chrome <path>] [--timeout-ms <ms>] ' +
    '[--screenshot <dir|png-prefix>] [--json-out <json>] [--quiet] [--self-test]\n' +
    '  验证 Aura 构建：启动直达 Mini → 真实进入歌词 → 返回 Mini（含双击封面 + Esc 往返），' +
    '并校验 plugin:window|set_size 请求、未捕获异常与未触发播放/解码。\n' +
    '  --dist   Aura 版本的 dist 目录（需先 vite build --mode aura）\n' +
    '  --self-test  只运行纯判定函数自测（不启动浏览器，不需要 dist）\n' +
    '  退出码：0 通过；1 判定失败（含缺 dist）；2 参数/脚本错误'
  )
}

function parseArgs(argv) {
  const args = {
    dist: path.join(REPO_ROOT, 'dist'),
    chrome: '',
    timeoutMs: DEFAULT_TIMEOUT_MS,
    screenshot: '',
    jsonOut: '',
    quiet: false,
    selfTest: false,
  }
  const needValue = (flag, i) => {
    const value = argv[i + 1]
    if (value === undefined || value === '' || value.startsWith('--')) {
      console.error(`${flag} 需要一个参数值`)
      process.exit(2)
    }
    return String(value)
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dist') args.dist = path.resolve(needValue('--dist', i++))
    else if (a === '--chrome') args.chrome = needValue('--chrome', i++)
    else if (a === '--timeout-ms') {
      const raw = needValue('--timeout-ms', i++)
      const value = Number(raw)
      if (!Number.isInteger(value) || value < MIN_TIMEOUT_MS || value > MAX_TIMEOUT_MS) {
        console.error(`--timeout-ms 需为 ${MIN_TIMEOUT_MS}–${MAX_TIMEOUT_MS} 的整数毫秒数，收到: ${raw}`)
        process.exit(2)
      }
      args.timeoutMs = value
    } else if (a === '--screenshot') args.screenshot = path.resolve(needValue('--screenshot', i++))
    else if (a === '--json-out') args.jsonOut = path.resolve(needValue('--json-out', i++))
    else if (a === '--quiet') args.quiet = true
    else if (a === '--self-test') args.selfTest = true
    else if (a === '--help' || a === '-h') {
      console.log(usage())
      process.exit(0)
    } else {
      console.error(`未知参数: ${a}\n${usage()}`)
      process.exit(2)
    }
  }
  return args
}

/**
 * 在页面脚本执行前注入与 src/stores/playQueuePersistence.ts 一致的 12 首持久化队列快照。
 * 只写 localStorage 固定 fixture，不调用应用 store、不改 DOM、不触发音频解码。
 */
export function buildAuraQueueSeedSource() {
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
 * 最小 Tauri 桩：只覆盖 Aura 启动 / 窗口尺寸 / 歌词读取所需的 IPC，记录窗口请求与所有命令调用。
 * - plugin:window|set_size 等窗口请求进入 __PROBE_WINDOW_CALLS__，由探针同步 CDP 视口；
 * - 所有命令名追加到 __PROBE_INVOCATIONS__，用于确认未触发播放/解码；
 * - get_lyrics 返回固定 4 行样例歌词，便于验证歌词页真实内容；
 * - 不返回任何真实音频路径内容，不带 --autoplay，不触发媒体加载。
 */
export function buildAuraStubSource() {
  return `(() => {
  if (window.__TAURI_INTERNALS__) return;
  const label = 'main';
  let nextCallbackId = 1;
  const callbacks = new Map();
  let nextEventId = 1;
  const eventListeners = new Map();
  const emitted = [];
  const windowCalls = [];
  const invocations = [];
  const state = {
    invocations,
    windowCalls,
    outerPosition: { x: 0, y: 0 },
    monitor: ${JSON.stringify(WORK_AREA)},
  };
  window.__PROBE_STATE__ = state;
  window.__PROBE_EMITTED_EVENTS__ = emitted;
  window.__PROBE_WINDOW_CALLS__ = windowCalls;
  window.__PROBE_INVOCATIONS__ = invocations;
  const SAMPLE_SONGS = ${JSON.stringify(SAMPLE_SONGS)};
  const SAMPLE_PLAYLISTS = ${JSON.stringify(SAMPLE_PLAYLISTS)};
  const SAMPLE_LYRICS = ${JSON.stringify(SAMPLE_LYRICS)};
  const emptyArrayCmds = new Set([
    'get_liked_songs', 'get_hidden_paths', 'get_playlists_for_song', 'get_playlist_songs',
    'get_playlist_song_paths', 'get_play_history', 'get_missing_songs', 'list_output_devices',
    'get_secondary_folders', 'take_pending_open_files', 'get_logs', 'get_songs_by_paths',
  ]);
  const emptyObjectCmds = new Set(['get_play_counts', 'get_play_last_played', 'get_artist_covers']);
  const defaultData = (cmd) => {
    if (cmd === 'get_songs') return SAMPLE_SONGS;
    if (cmd === 'get_last_played_song') return SAMPLE_SONGS[0];
    if (cmd === 'get_playlists') return SAMPLE_PLAYLISTS;
    if (cmd === 'get_liked_paths') return [SAMPLE_SONGS[0].path];
    if (cmd === 'get_lyrics') return SAMPLE_LYRICS;
    if (emptyArrayCmds.has(cmd)) return [];
    if (emptyObjectCmds.has(cmd)) return {};
    if (cmd === 'get_audio_format_capabilities') return { supported_extensions: ['.mp3', '.flac', '.wav', '.m4a'] };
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
      invocations.push(cmd);
      if (cmd === 'plugin:event|listen') {
        const id = nextEventId++;
        eventListeners.set(id, { event: cmdArgs && cmdArgs.event, handlerId: cmdArgs && cmdArgs.handler });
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

function fmtRect(rect) {
  return rect ? `${rect.x},${rect.y} ${rect.width}x${rect.height}` : '缺失'
}

function isPositiveRect(rect) {
  return Boolean(rect && rect.width > 0.5 && rect.height > 0.5)
}

function rectInsideViewport(rect, width, height, tolerance = TOLERANCE) {
  return (
    isPositiveRect(rect) &&
    rect.x >= -tolerance &&
    rect.y >= -tolerance &&
    rect.right <= width + tolerance &&
    rect.bottom <= height + tolerance
  )
}

function rectFillsViewport(rect, width, height, tolerance = TOLERANCE) {
  return (
    rectInsideViewport(rect, width, height, tolerance) &&
    Math.abs(rect.width - width) <= tolerance &&
    Math.abs(rect.height - height) <= tolerance
  )
}

function viewportFailures(snapshot, expectedViewport) {
  const failures = []
  if (!snapshot || !snapshot.viewport) return ['缺少视口快照']
  const { width, height } = snapshot.viewport
  if (Number(width) !== expectedViewport.width || Number(height) !== expectedViewport.height) {
    failures.push(
      `视口未同步到预期尺寸：实际 ${width}x${height}，预期 ${expectedViewport.width}x${expectedViewport.height}`
    )
  }
  return failures
}

/**
 * 纯判定：Aura 启动直达 Mini 的状态。导出供 --self-test 做负向篡改验证。
 */
export function evaluateStartupState(snapshot, expectedViewport = { width: MINI_SIZE, height: MINI_SIZE }) {
  if (!snapshot) return { ok: false, failures: ['未取得启动视图快照'] }
  const failures = []
  if (snapshot.view !== 'mini' || !snapshot.hasAuraMiniRoot || !snapshot.miniRoot?.visible) {
    failures.push('未出现可见的 [data-aura-view="mini"] [data-mini-player-root]')
  }
  if (snapshot.view === 'lyrics' || snapshot.hasAuraLyricsView) {
    failures.push('Mini 状态下不应出现歌词视图 [data-aura-view="lyrics"]')
  }
  if (!snapshot.miniMode) failures.push('documentElement 缺少 mini-mode 类')
  if (snapshot.sidebarShell) failures.push('出现了标准版主界面侧栏 .sidebar-shell')
  if (snapshot.enterMiniButton) failures.push('出现了标准版“进入 mini 模式”按钮')
  if (snapshot.transitionStage) failures.push(`启动完成时仍有过渡舞台 phase=${snapshot.transitionStage}`)
  if (snapshot.transitionCurtain) failures.push('启动完成时仍挂载兜底幕布 data-aura-transition-curtain')
  if (!(Number(snapshot.docOpacity) >= 0.9)) failures.push(`启动窗口尚未显示完成（html opacity=${snapshot.docOpacity}）`)
  failures.push(...viewportFailures(snapshot, expectedViewport))
  if (snapshot.miniRoot && !rectFillsViewport(snapshot.miniRoot.rect, expectedViewport.width, expectedViewport.height)) {
    failures.push(
      `Mini 根节点未铺满视口：${fmtRect(snapshot.miniRoot.rect)}，视口 ${expectedViewport.width}x${expectedViewport.height}`
    )
  }
  if (!snapshot.fixture?.session || !snapshot.fixture?.structure) {
    failures.push('Aura 队列 fixture 未生效（localStorage 缺少 play-queue-session / play-queue-structure）')
  }
  if (!(String(snapshot.titleText || '').trim().length > 0)) failures.push('Mini 标题区域为空（当前歌曲未恢复）')
  return { ok: failures.length === 0, failures }
}

/**
 * 纯判定：歌词视图状态（[data-aura-view="lyrics"] 可见、退出键可用、过渡舞台已撤除）。
 */
export function evaluateLyricsState(snapshot, expectedViewport = RESTORE_SIZE) {
  if (!snapshot) return { ok: false, failures: ['未取得歌词视图快照'] }
  const failures = []
  if (snapshot.view !== 'lyrics' || !snapshot.hasAuraLyricsView || !snapshot.lyricsRoot?.visible) {
    failures.push('未出现可见的 [data-aura-view="lyrics"] 歌词视图')
  }
  if (snapshot.hasAuraMiniRoot) failures.push('歌词态仍挂载 Mini 根节点，视图未切换')
  if (snapshot.sidebarShell) failures.push('出现了标准版主界面侧栏 .sidebar-shell')
  if (snapshot.transitionStage) failures.push(`过渡完成时仍有过渡舞台 phase=${snapshot.transitionStage}`)
  if (snapshot.transitionCurtain) failures.push('过渡完成时仍挂载兜底幕布 data-aura-transition-curtain')
  failures.push(...viewportFailures(snapshot, expectedViewport))
  if (snapshot.lyricsRoot && !rectFillsViewport(snapshot.lyricsRoot.rect, expectedViewport.width, expectedViewport.height)) {
    failures.push(
      `歌词根节点未铺满视口：${fmtRect(snapshot.lyricsRoot.rect)}，视口 ${expectedViewport.width}x${expectedViewport.height}`
    )
  }
  if (!(Number(snapshot.lyricsTextLength) > 0)) failures.push('歌词视图没有可见文本')
  if (!(Number(snapshot.lyricLineCount) > 0)) failures.push('歌词视图未渲染任何 [data-line-index] 歌词行')
  const exitButton = snapshot.exitButton
  if (!exitButton) failures.push('歌词页缺少退出按钮 .lyrics-immersive-exit')
  else {
    if (!exitButton.visible) failures.push('歌词页退出按钮 .lyrics-immersive-exit 不可见')
    if (exitButton.ariaLabel !== '返回小窗') {
      failures.push(`歌词页退出按钮 aria-label 应为「返回小窗」，实际: ${JSON.stringify(exitButton.ariaLabel)}`)
    }
    if (exitButton.rect && !rectInsideViewport(exitButton.rect, expectedViewport.width, expectedViewport.height)) {
      failures.push(
        `歌词页退出按钮越出视口：${fmtRect(exitButton.rect)}，视口 ${expectedViewport.width}x${expectedViewport.height}`
      )
    }
  }
  return { ok: failures.length === 0, failures }
}

/**
 * 纯判定：从歌词返回后的 Mini 状态（含展开键、封面与 240×240 几何）。
 */
export function evaluateMiniRestoredState(snapshot, expectedViewport = { width: MINI_SIZE, height: MINI_SIZE }) {
  const base = evaluateStartupState(snapshot, expectedViewport)
  const failures = [...base.failures]
  if (!snapshot) return base
  if (snapshot.hasAuraLyricsView) failures.push('返回 Mini 后仍挂载歌词视图 [data-aura-view="lyrics"]')
  const returnButton = snapshot.returnButton
  if (!returnButton) failures.push('Mini 缺少展开键 [data-mini-control="return"]')
  else {
    if (!returnButton.visible) failures.push('Mini 展开键 [data-mini-control="return"] 不可见')
    if (returnButton.ariaLabel !== '进入歌词') {
      failures.push(`Mini 展开键 aria-label 应为「进入歌词」，实际: ${JSON.stringify(returnButton.ariaLabel)}`)
    }
  }
  if (!snapshot.albumFrame || !isPositiveRect(snapshot.albumFrame)) {
    failures.push('Mini 缺少可用的专辑封面区域 [data-mini-album-frame]')
  }
  return { ok: failures.length === 0, failures }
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

function callLabel(call) {
  return call?.args?.label || 'main'
}

function mainLogicalSizes(calls) {
  if (!Array.isArray(calls)) return []
  return calls
    .filter((call) => callLabel(call) === 'main')
    .map(extractLogicalSize)
    .filter(Boolean)
}

/**
 * 纯判定：Mini ↔ 歌词切换的 plugin:window|set_size 请求。
 * - enter-lyrics：从 fromCount 之后新增的 set_size 中必须出现 1200×750 主窗口恢复尺寸；
 * - exit-mini：从 fromCount 之后新增的 set_size 中必须出现 240×240 Mini 尺寸。
 */
export function evaluateWindowTransition(calls, options = {}) {
  const { kind, fromCount = 0, miniSize = MINI_SIZE, restoreSize = RESTORE_SIZE } = options
  if (!Array.isArray(calls)) return { ok: false, failures: ['窗口调用记录不是数组'], added: [], matched: null }
  const failures = []
  const sizes = mainLogicalSizes(calls)
  const added = sizes.slice(Math.max(0, Number(fromCount) || 0))
  let matched = null
  if (kind === 'enter-lyrics') {
    matched =
      [...added].reverse().find((s) => s.width === restoreSize.width && s.height === restoreSize.height) || null
    if (!matched) {
      failures.push(
        `进入歌词后未记录到 ${restoreSize.width}×${restoreSize.height} 的 plugin:window|set_size 请求（新增: ${JSON.stringify(added)}）`
      )
    }
  } else if (kind === 'exit-mini') {
    matched = [...added].reverse().find((s) => s.width === miniSize && s.height === miniSize) || null
    if (!matched) {
      failures.push(
        `退出歌词后未记录到 ${miniSize}×${miniSize} 的 plugin:window|set_size 请求（新增: ${JSON.stringify(added)}）`
      )
    }
  } else {
    failures.push(`未知的窗口过渡类型: ${kind}`)
  }
  return { ok: failures.length === 0, failures, added, matched }
}

/**
 * 纯判定：运行期不变量（异常 0、未触发播放/解码、无正在播放的媒体元素）。
 */
export function evaluateRuntimeHealth(input = {}) {
  const failures = []
  const exceptions = Array.isArray(input.exceptions) ? input.exceptions : []
  if (exceptions.length) {
    failures.push(`运行期未捕获异常 ${exceptions.length} 条: ${exceptions.slice(0, 3).join(' | ')}`)
  }
  const playbackCalls = Array.isArray(input.playbackCalls) ? input.playbackCalls : []
  if (playbackCalls.length) {
    failures.push(`探针期间触发了播放/解码类命令: ${playbackCalls.slice(0, 5).join(', ')}`)
  }
  const playing = Number(input.playingMediaElements || 0)
  if (playing > 0) failures.push(`存在正在播放的媒体元素 ${playing} 个`)
  return { ok: failures.length === 0, failures }
}

function makeSnapshot(overrides = {}) {
  return {
    view: 'mini',
    viewport: { width: MINI_SIZE, height: MINI_SIZE },
    miniMode: true,
    docOpacity: 1,
    hasAuraMiniRoot: true,
    miniRoot: { rect: { x: 0, y: 0, width: 240, height: 240, right: 240, bottom: 240 }, visible: true },
    hasAuraLyricsView: false,
    lyricsRoot: null,
    lyricsTextLength: 0,
    lyricLineCount: 0,
    sidebarShell: false,
    enterMiniButton: false,
    transitionStage: null,
    transitionCurtain: false,
    returnButton: {
      rect: { x: 190, y: 12, width: 36, height: 36, right: 226, bottom: 48 },
      visible: true,
      ariaLabel: '进入歌词',
    },
    exitButton: null,
    albumFrame: { x: 20, y: 20, width: 200, height: 200, right: 220, bottom: 220 },
    titleText: 'Probe Song For Aura Flows',
    fixture: { session: true, structure: true },
    miniControls: ['mode', 'prev', 'pause', 'next', 'like', 'return'],
    ...overrides,
  }
}

function makeLyricsSnapshot(overrides = {}) {
  return {
    ...makeSnapshot(),
    view: 'lyrics',
    viewport: { width: RESTORE_SIZE.width, height: RESTORE_SIZE.height },
    hasAuraMiniRoot: false,
    miniRoot: null,
    hasAuraLyricsView: true,
    lyricsRoot: {
      rect: { x: 0, y: 0, width: 1200, height: 750, right: 1200, bottom: 750 },
      visible: true,
    },
    lyricsTextLength: 120,
    lyricLineCount: 4,
    exitButton: {
      rect: { x: 20, y: 20, width: 36, height: 36, right: 56, bottom: 56 },
      visible: true,
      ariaLabel: '返回小窗',
    },
    titleText: '',
    ...overrides,
  }
}

function makeWindowCall(width, height) {
  return {
    cmd: 'plugin:window|set_size',
    args: { label: 'main', value: { width, height, type: 'Logical' } },
  }
}

function runSelfTest() {
  const results = []
  const check = (name, result, expectedOk) => {
    const pass = result.ok === expectedOk
    results.push({ name, pass, expectedOk, ok: result.ok, failures: result.failures || [] })
    console.log(`${pass ? 'PASS' : 'FAIL'} | ${name} | ok=${result.ok} expect=${expectedOk}${result.failures?.length ? ` | ${result.failures[0]}` : ''}`)
  }

  check('启动直达 Mini 基线快照应通过', evaluateStartupState(makeSnapshot()), true)
  check('启动快照缺少 Mini 根节点应失败', evaluateStartupState(makeSnapshot({ view: 'other', hasAuraMiniRoot: false, miniRoot: null })), false)
  check('启动快照出现标准侧栏应失败', evaluateStartupState(makeSnapshot({ sidebarShell: true })), false)
  check('启动快照仍有过渡舞台应失败', evaluateStartupState(makeSnapshot({ transitionStage: 'expanding' })), false)
  check('启动快照缺少队列 fixture 应失败', evaluateStartupState(makeSnapshot({ fixture: { session: false, structure: false } })), false)
  check('启动快照视口尺寸不符应失败', evaluateStartupState(makeSnapshot({ viewport: { width: 320, height: 320 } })), false)

  check('歌词视图基线快照应通过', evaluateLyricsState(makeLyricsSnapshot()), true)
  check('歌词快照缺少 lyrics 视图应失败', evaluateLyricsState(makeLyricsSnapshot({ view: 'mini', hasAuraLyricsView: false, lyricsRoot: null })), false)
  check('歌词快照退出键 aria 不符应失败', evaluateLyricsState(makeLyricsSnapshot({ exitButton: { visible: true, ariaLabel: '退出全屏歌词' } })), false)
  check('歌词快照仍有过渡舞台应失败', evaluateLyricsState(makeLyricsSnapshot({ transitionStage: 'lyrics-veil' })), false)
  check('歌词快照没有歌词行应失败', evaluateLyricsState(makeLyricsSnapshot({ lyricLineCount: 0 })), false)
  check('歌词快照仍挂载 Mini 应失败', evaluateLyricsState(makeLyricsSnapshot({ hasAuraMiniRoot: true })), false)

  check('返回 Mini 基线快照应通过', evaluateMiniRestoredState(makeSnapshot()), true)
  check('返回 Mini 快照缺少展开键应失败', evaluateMiniRestoredState(makeSnapshot({ returnButton: null })), false)
  check('返回 Mini 快照 aria 不符应失败', evaluateMiniRestoredState(makeSnapshot({ returnButton: { visible: true, ariaLabel: '返回' } })), false)
  check('返回 Mini 快照仍挂载歌词应失败', evaluateMiniRestoredState(makeSnapshot({ hasAuraLyricsView: true })), false)

  const enterCalls = [makeWindowCall(240, 240), makeWindowCall(1200, 750)]
  check(
    '进入歌词窗口请求基线应通过',
    evaluateWindowTransition(enterCalls, { kind: 'enter-lyrics', fromCount: 1 }),
    true
  )
  check(
    '进入歌词无新增 set_size 应失败',
    evaluateWindowTransition([makeWindowCall(240, 240)], { kind: 'enter-lyrics', fromCount: 1 }),
    false
  )
  check(
    '进入歌词仍只有 240×240 应失败',
    evaluateWindowTransition([makeWindowCall(240, 240), makeWindowCall(240, 240)], {
      kind: 'enter-lyrics',
      fromCount: 1,
    }),
    false
  )
  const exitCalls = [makeWindowCall(240, 240), makeWindowCall(1200, 750), makeWindowCall(240, 240)]
  check(
    '退出歌词窗口请求基线应通过',
    evaluateWindowTransition(exitCalls, { kind: 'exit-mini', fromCount: 2 }),
    true
  )
  check(
    '退出歌词请求成 1200×750 应失败',
    evaluateWindowTransition([makeWindowCall(240, 240), makeWindowCall(1200, 750), makeWindowCall(1200, 750)], {
      kind: 'exit-mini',
      fromCount: 2,
    }),
    false
  )
  check(
    '退出歌词无新增 set_size 应失败',
    evaluateWindowTransition([makeWindowCall(240, 240), makeWindowCall(1200, 750)], {
      kind: 'exit-mini',
      fromCount: 2,
    }),
    false
  )

  check('运行期健康基线应通过', evaluateRuntimeHealth({ exceptions: [], playbackCalls: [], playingMediaElements: 0 }), true)
  check('运行期存在未捕获异常应失败', evaluateRuntimeHealth({ exceptions: ['TypeError: boom'], playbackCalls: [], playingMediaElements: 0 }), false)
  check('运行期触发 play_song 应失败', evaluateRuntimeHealth({ exceptions: [], playbackCalls: ['play_song'], playingMediaElements: 0 }), false)
  check('运行期存在播放中的媒体元素应失败', evaluateRuntimeHealth({ exceptions: [], playbackCalls: [], playingMediaElements: 1 }), false)

  const failed = results.filter((r) => !r.pass)
  console.log(`SUMMARY total=${results.length} pass=${results.length - failed.length} fail=${failed.length}`)
  return failed.length ? 1 : 0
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

async function readMainLogicalSizes(cdp, sessionId) {
  return mainLogicalSizes(await readWindowCalls(cdp, sessionId))
}

async function waitForNewLogicalSize(cdp, sessionId, afterCount, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let sizes = []
  while (Date.now() < deadline) {
    try {
      sizes = await readMainLogicalSizes(cdp, sessionId)
      const added = sizes.slice(Math.max(0, afterCount))
      const matched = [...added].reverse().find(predicate) || null
      if (matched) return { matched, sizes, added }
    } catch {
      // 页面切换瞬间 evaluate 可能失败，重试直到超时
    }
    await sleep(80)
  }
  return { matched: null, sizes, added: sizes.slice(Math.max(0, afterCount)) }
}

async function waitForFlowReady(cdp, sessionId, selector, timeoutMs) {
  const expression = `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const docOpacity = Number(getComputedStyle(document.documentElement).opacity);
    return rect.width > 0.5 && rect.height > 0.5 &&
      cs.display !== 'none' && cs.visibility !== 'hidden' && docOpacity > 0.9 &&
      !document.querySelector('[data-aura-transition-stage]') &&
      !document.querySelector('[data-aura-transition-curtain]');
  })()`
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      if (await evaluate(cdp, sessionId, expression)) return true
    } catch {
      // 导航/切换瞬间 evaluate 可能失败
    }
    await sleep(80)
  }
  return false
}

async function inspectView(cdp, sessionId) {
  return await evaluate(
    cdp,
    sessionId,
    `(() => {
      const round = (n) => Math.round(n * 10) / 10;
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const x = round(r.x), y = round(r.y), width = round(r.width), height = round(r.height);
        return { x, y, width, height, right: round(x + width), bottom: round(y + height) };
      };
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0.5 && r.height > 0.5 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
      };
      const overflow = (el) => el ? { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight } : null;
      const miniRoot = document.querySelector('[data-aura-view="mini"] [data-mini-player-root]');
      const lyricsRoot = document.querySelector('[data-aura-view="lyrics"]');
      // Aura 歌词沉浸层通过 createPortal 挂到 document.body（在 [data-aura-view="lyrics"] 之外），
      // 因此退出按钮、歌词行与可见文本必须在全文档范围内查找，不能限定在 lyricsRoot 内。
      const returnButton = document.querySelector('[data-mini-control="return"]');
      const exitButton = document.querySelector('.lyrics-immersive-exit');
      const albumFrame = document.querySelector('[data-mini-album-frame]');
      const titleArea = document.querySelector('[data-mini-title-area]');
      const stage = document.querySelector('[data-aura-transition-stage]');
      let fixtureSession = false, fixtureStructure = false;
      try {
        fixtureSession = !!localStorage.getItem('play-queue-session');
        fixtureStructure = !!localStorage.getItem('play-queue-structure');
      } catch (error) { /* ignore */ }
      return {
        view: lyricsRoot ? 'lyrics' : miniRoot ? 'mini' : 'other',
        viewport: { width: window.innerWidth, height: window.innerHeight },
        href: location.href,
        bodyHtmlLength: document.body ? document.body.innerHTML.length : -1,
        scriptCount: document.scripts.length,
        readyState: document.readyState,
        htmlClass: document.documentElement.className,
        rootHtmlLength: document.getElementById('root') ? document.getElementById('root').innerHTML.length : -1,
        stubPresent: typeof window.__TAURI_INTERNALS__ === 'object' && typeof window.__TAURI_INTERNALS__.invoke === 'function',
        invocationCount: Array.isArray(window.__PROBE_INVOCATIONS__) ? window.__PROBE_INVOCATIONS__.length : -1,
        windowCallCount: Array.isArray(window.__PROBE_WINDOW_CALLS__) ? window.__PROBE_WINDOW_CALLS__.length : -1,
        miniMode: document.documentElement.classList.contains('mini-mode'),
        docOpacity: Number(getComputedStyle(document.documentElement).opacity),
        hasAuraMiniRoot: !!miniRoot,
        miniRoot: miniRoot ? { rect: rect(miniRoot), visible: visible(miniRoot), overflow: overflow(miniRoot) } : null,
        hasAuraLyricsView: !!lyricsRoot,
        lyricsRoot: lyricsRoot ? { rect: rect(lyricsRoot), visible: visible(lyricsRoot), overflow: overflow(lyricsRoot) } : null,
        lyricsTextLength: lyricsRoot ? (document.body.innerText || '').trim().length : 0,
        lyricLineCount: lyricsRoot ? document.querySelectorAll('[data-line-index]').length : 0,
        sidebarShell: !!document.querySelector('.sidebar-shell'),
        enterMiniButton: !!document.querySelector('button[aria-label="进入 mini 模式"]'),
        transitionStage: stage ? (stage.getAttribute('data-aura-stage-phase') || 'unknown') : null,
        transitionCurtain: !!document.querySelector('[data-aura-transition-curtain]'),
        returnButton: returnButton ? { rect: rect(returnButton), visible: visible(returnButton), ariaLabel: returnButton.getAttribute('aria-label') || '' } : null,
        exitButton: exitButton ? { rect: rect(exitButton), visible: visible(exitButton), ariaLabel: exitButton.getAttribute('aria-label') || '' } : null,
        albumFrame: rect(albumFrame),
        titleText: titleArea ? (titleArea.innerText || '').trim() : '',
        fixture: { session: fixtureSession, structure: fixtureStructure },
        miniControls: Array.from(document.querySelectorAll('[data-mini-control]')).map((el) => el.getAttribute('data-mini-control')),
      };
    })()`
  )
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
  if (directory) return path.join(directory, `aura-${scenarioId}.png`)
  const ext = path.extname(arg) || '.png'
  prefix = arg.slice(0, arg.length - ext.length)
  return `${prefix}-${scenarioId}${ext}`
}

async function hoverAt(cdp, sessionId, x, y, settleMs = 280) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, sessionId)
  await sleep(settleMs)
}

async function clickAt(cdp, sessionId, x, y, clickCount = 1) {
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mouseMoved', x, y },
    sessionId
  )
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mousePressed', x, y, button: 'left', clickCount },
    sessionId
  )
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mouseReleased', x, y, button: 'left', clickCount },
    sessionId
  )
}

async function pressEscape(cdp, sessionId) {
  const base = {
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27,
    nativeVirtualKeyCode: 27,
  }
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base }, sessionId)
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, sessionId)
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

async function closeServer(server) {
  if (!server) return
  await new Promise((resolve) => {
    try {
      server.close(() => resolve())
    } catch {
      resolve()
    }
  })
}

function summarizeInvocations(invocations) {
  const summary = {}
  for (const cmd of invocations) summary[cmd] = (summary[cmd] || 0) + 1
  return summary
}

async function runProbe({ distDir, chromePath, timeoutMs, screenshotArg, jsonOut, quiet }) {
  const startedAt = new Date()
  const startedMs = Date.now()
  const tmpRoot = mkdtempSync(path.join(tmpdir(), 'jlocal-aura-flows-'))
  const profileDir = path.join(tmpRoot, 'chrome-profile')
  mkdirSync(profileDir, { recursive: true })
  const scenarios = []
  const screenshots = []
  let server
  let chrome
  let cdp
  let sessionId = null
  const log = (message) => {
    if (!quiet) console.log(message)
  }
  const addScenario = (id, name, ok, failures, extra = {}) => {
    const item = { id, name, ok, failures: [...new Set(failures)], ...extra }
    scenarios.push(item)
    log(`${ok ? '✅' : '❌'} ${name}${!ok && item.failures.length ? `：${item.failures.join('；')}` : ''}`)
    return item
  }
  const saveScreenshot = async (id) => {
    const target = resolveScreenshotTarget(screenshotArg, id)
    if (!target) return null
    const saved = await captureScreenshot(cdp, sessionId, target)
    if (saved) screenshots.push(saved)
    return saved
  }
  const exceptionsNow = () => collectExceptions(cdp, sessionId)
  const exceptionFailures = (exceptions) =>
    exceptions.length ? [`当前状态存在未捕获异常 ${exceptions.length} 条: ${exceptions.slice(0, 3).join(' | ')}`] : []

  let exitCode = 1
  let result = null
  try {
    server = await startStaticServer(distDir)
    const baseUrl = `http://127.0.0.1:${server.address().port}/`
    const launched = await launchBrowser({ chromePath, profileDir })
    chrome = launched.chrome
    cdp = launched.cdp
    const main = await attachPage(
      cdp,
      `${buildAuraStubSource()}\n${buildAuraQueueSeedSource()}`,
      baseUrl,
      { width: MINI_SIZE, height: MINI_SIZE },
      timeoutMs
    )
    sessionId = main.sessionId
    log('ℹ️ Aura 队列 fixture：启动前向 localStorage 注入 12 首持久化队列快照（不调用 store / 不改 DOM / 不触发音频）')

    // 1) 启动直达 Mini
    const startupReady = await waitForFlowReady(
      cdp,
      sessionId,
      '[data-aura-view="mini"] [data-mini-player-root]',
      timeoutMs
    )
    if (!startupReady) {
      const snapshot = await inspectView(cdp, sessionId)
      const failures = [
        `启动后 ${timeoutMs}ms 内未出现可见的 [data-aura-view="mini"] [data-mini-player-root]（过渡已结束）`,
        ...evaluateStartupState(snapshot).failures,
      ]
      const exceptions = exceptionsNow()
      failures.push(...exceptionFailures(exceptions))
      const shot = await saveScreenshot('startup-mini')
      addScenario('startup-mini', 'Aura 启动直达 Mini（240×240，无标准主界面挂载）', false, failures, {
        screenshot: shot,
        exceptions,
        snapshot,
      })
      result = {
        probe: 'aura-flows',
        ok: false,
        distDir,
        startedAt: startedAt.toISOString(),
        durationMs: Date.now() - startedMs,
        failures: scenarios.flatMap((s) => s.failures),
        scenarios,
        screenshots,
        exceptions,
      }
      exitCode = 1
      // 落到统一收尾写 JSON
    } else {
      const startupSize = await waitForNewLogicalSize(
        cdp,
        sessionId,
        0,
        (s) => s.width === MINI_SIZE && s.height === MINI_SIZE,
        Math.min(timeoutMs, 4000)
      )
      await setViewport(cdp, sessionId, MINI_SIZE, MINI_SIZE)
      await hoverAt(cdp, sessionId, MINI_SIZE / 2, MINI_SIZE / 2, 260)
      const startupSnapshot = await inspectView(cdp, sessionId)
      const startupFailures = [...evaluateStartupState(startupSnapshot).failures]
      if (!startupSize.matched) {
        startupFailures.push('启动后未记录到 240×240 的 plugin:window|set_size 请求')
      }
      const startupExceptions = exceptionsNow()
      startupFailures.push(...exceptionFailures(startupExceptions))
      const startupShot = await saveScreenshot('startup-mini')
      addScenario('startup-mini', 'Aura 启动直达 Mini（240×240，无标准主界面挂载）', startupFailures.length === 0, startupFailures, {
        screenshot: startupShot,
        requestedSize: startupSize.matched,
        exceptions: startupExceptions,
        snapshot: startupSnapshot,
      })

      // 2) Mini → 歌词：真实点击展开键
      const clickReturn = await (async () => {
        const rect = await evaluate(
          cdp,
          sessionId,
          `(() => { const b = document.querySelector('[data-mini-control="return"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`
        )
        if (!rect || rect.width < 2 || rect.height < 2) return { clicked: false, reason: '找不到可见的 [data-mini-control="return"] 展开键' }
        const x = rect.x + rect.width / 2
        const y = rect.y + rect.height / 2
        await hoverAt(cdp, sessionId, x, y, 300)
        const beforeCount = (await readMainLogicalSizes(cdp, sessionId)).length
        await clickAt(cdp, sessionId, x, y)
        return { clicked: true, beforeCount, x, y }
      })()
      let entryFailures = []
      let entrySnapshot = null
      let entryWindow = null
      if (!clickReturn.clicked) {
        entryFailures.push(clickReturn.reason)
      } else {
        const enteredSize = await waitForNewLogicalSize(
          cdp,
          sessionId,
          clickReturn.beforeCount,
          (s) => s.width === RESTORE_SIZE.width && s.height === RESTORE_SIZE.height,
          timeoutMs
        )
        if (enteredSize.matched) {
          await setViewport(cdp, sessionId, RESTORE_SIZE.width, RESTORE_SIZE.height)
        }
        const lyricsReady = await waitForFlowReady(cdp, sessionId, '[data-aura-view="lyrics"]', timeoutMs)
        if (!lyricsReady) entryFailures.push(`点击展开键后 ${timeoutMs}ms 内未出现可见的 [data-aura-view="lyrics"]（过渡已结束）`)
        await sleep(320)
        entrySnapshot = await inspectView(cdp, sessionId)
        const callsAfterEnter = await readWindowCalls(cdp, sessionId)
        entryWindow = evaluateWindowTransition(callsAfterEnter, {
          kind: 'enter-lyrics',
          fromCount: clickReturn.beforeCount,
        })
        entryFailures.push(...evaluateLyricsState(entrySnapshot).failures)
        entryFailures.push(...entryWindow.failures)
        const entryExceptions = exceptionsNow()
        entryFailures.push(...exceptionFailures(entryExceptions))
        const entryShot = await saveScreenshot('mini-to-lyrics')
        addScenario(
          'mini-to-lyrics',
          '真实点击展开键：Mini → 歌词（等待过渡完成，记录 1200×750 set_size）',
          entryFailures.length === 0,
          entryFailures,
          {
            screenshot: entryShot,
            interaction: 'click [data-mini-control="return"]',
            click: clickReturn,
            requestedSize: entryWindow.matched,
            addedSizes: entryWindow.added,
            exceptions: entryExceptions,
            snapshot: entrySnapshot,
          }
        )
      }

      // 3) 歌词 → Mini：真实点击歌词退出按钮
      let exitFailures = []
      let exitWindow = null
      let exitSnapshot = null
      let clickExit = null
      if (entryFailures.length > 0 && !entrySnapshot) {
        // 入场失败会导致后续无意义级联失败；保留场景项说明未执行
        addScenario('lyrics-to-mini', '真实点击歌词退出按钮：歌词 → Mini（记录 240×240 set_size）', false, [
          '前置步骤 mini-to-lyrics 未完成，跳过退出步骤',
        ])
      } else {
        clickExit = await (async () => {
          const rect = await evaluate(
            cdp,
            sessionId,
            `(() => { const b = document.querySelector('.lyrics-immersive-exit'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`
          )
          if (!rect || rect.width < 2 || rect.height < 2) {
            return { clicked: false, reason: '找不到可见的歌词退出按钮 .lyrics-immersive-exit' }
          }
          const x = rect.x + rect.width / 2
          const y = rect.y + rect.height / 2
          const beforeCount = (await readMainLogicalSizes(cdp, sessionId)).length
          await clickAt(cdp, sessionId, x, y)
          return { clicked: true, beforeCount, x, y }
        })()
        if (!clickExit.clicked) {
          exitFailures.push(clickExit.reason)
        } else {
          const exitedSize = await waitForNewLogicalSize(
            cdp,
            sessionId,
            clickExit.beforeCount,
            (s) => s.width === MINI_SIZE && s.height === MINI_SIZE,
            timeoutMs
          )
          if (exitedSize.matched) {
            await setViewport(cdp, sessionId, MINI_SIZE, MINI_SIZE)
          }
          const miniReadyAgain = await waitForFlowReady(
            cdp,
            sessionId,
            '[data-aura-view="mini"] [data-mini-player-root]',
            timeoutMs
          )
          if (!miniReadyAgain) {
            exitFailures.push(`点击歌词退出按钮后 ${timeoutMs}ms 内未回到可见的 [data-aura-view="mini"] [data-mini-player-root]（过渡已结束）`)
          }
          // 窗口缩回 240×240 后原鼠标坐标落在窗外；移回小窗中心恢复悬停控件再取样与截图
          await hoverAt(cdp, sessionId, MINI_SIZE / 2, MINI_SIZE / 2, 260)
          await sleep(160)
          exitSnapshot = await inspectView(cdp, sessionId)
          const callsAfterExit = await readWindowCalls(cdp, sessionId)
          exitWindow = evaluateWindowTransition(callsAfterExit, {
            kind: 'exit-mini',
            fromCount: clickExit.beforeCount,
          })
          exitFailures.push(...evaluateMiniRestoredState(exitSnapshot).failures)
          exitFailures.push(...exitWindow.failures)
          const exitExceptions = exceptionsNow()
          exitFailures.push(...exceptionFailures(exitExceptions))
          const exitShot = await saveScreenshot('lyrics-to-mini')
          addScenario('lyrics-to-mini', '真实点击歌词退出按钮：歌词 → Mini（记录 240×240 set_size）', exitFailures.length === 0, exitFailures, {
            screenshot: exitShot,
            interaction: 'click .lyrics-immersive-exit',
            click: clickExit,
            requestedSize: exitWindow.matched,
            addedSizes: exitWindow.added,
            exceptions: exitExceptions,
            snapshot: exitSnapshot,
          })
        }
        if (!clickExit.clicked) {
          addScenario('lyrics-to-mini', '真实点击歌词退出按钮：歌词 → Mini（记录 240×240 set_size）', false, exitFailures, {
            interaction: 'click .lyrics-immersive-exit',
            click: clickExit,
          })
        }
      }

      // 4) 额外往返稳定性：双击封面进入歌词 → Esc 返回 Mini
      {
        const roundtripFailures = []
        const detail = { interactions: ['dblclick [data-mini-album-frame]', 'Escape'] }
        if (exitFailures.length > 0 && !exitSnapshot) {
          roundtripFailures.push('前置步骤 lyrics-to-mini 未完成，跳过往返稳定性检查')
        } else {
          const coverRect = await evaluate(
            cdp,
            sessionId,
            `(() => { const el = document.querySelector('[data-mini-album-frame]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`
          )
          if (!coverRect || coverRect.width < 4 || coverRect.height < 4) {
            roundtripFailures.push('找不到可见的 [data-mini-album-frame] 专辑封面区域，无法双击进入歌词')
            detail.coverRect = coverRect
          } else {
            const cx = coverRect.x + coverRect.width / 2
            const cy = coverRect.y + coverRect.height / 2
            await hoverAt(cdp, sessionId, cx, cy, 300)
            const beforeSecondEnter = (await readMainLogicalSizes(cdp, sessionId)).length
            await clickAt(cdp, sessionId, cx, cy, 1)
            await sleep(90)
            await clickAt(cdp, sessionId, cx, cy, 2)
            detail.coverClick = { x: cx, y: cy, beforeSecondEnter }
            const secondEnterSize = await waitForNewLogicalSize(
              cdp,
              sessionId,
              beforeSecondEnter,
              (s) => s.width === RESTORE_SIZE.width && s.height === RESTORE_SIZE.height,
              timeoutMs
            )
            if (secondEnterSize.matched) {
              await setViewport(cdp, sessionId, RESTORE_SIZE.width, RESTORE_SIZE.height)
            }
            const secondLyricsReady = await waitForFlowReady(cdp, sessionId, '[data-aura-view="lyrics"]', timeoutMs)
            if (!secondLyricsReady) roundtripFailures.push('双击封面后未在超时内进入可见的歌词视图（过渡已结束）')
            await sleep(280)
            const secondLyricsSnapshot = await inspectView(cdp, sessionId)
            const secondWindow = evaluateWindowTransition(await readWindowCalls(cdp, sessionId), {
              kind: 'enter-lyrics',
              fromCount: beforeSecondEnter,
            })
            roundtripFailures.push(...evaluateLyricsState(secondLyricsSnapshot).failures)
            roundtripFailures.push(...secondWindow.failures)
            detail.enter = { requestedSize: secondWindow.matched, addedSizes: secondWindow.added, snapshot: secondLyricsSnapshot }
            if (secondLyricsReady) {
              const secondShot = await saveScreenshot('roundtrip-lyrics')
              detail.enter.screenshot = secondShot
              const beforeEscExit = (await readMainLogicalSizes(cdp, sessionId)).length
              await pressEscape(cdp, sessionId)
              const escExitSize = await waitForNewLogicalSize(
                cdp,
                sessionId,
                beforeEscExit,
                (s) => s.width === MINI_SIZE && s.height === MINI_SIZE,
                timeoutMs
              )
              if (escExitSize.matched) {
                await setViewport(cdp, sessionId, MINI_SIZE, MINI_SIZE)
              }
              const escMiniReady = await waitForFlowReady(
                cdp,
                sessionId,
                '[data-aura-view="mini"] [data-mini-player-root]',
                timeoutMs
              )
              if (!escMiniReady) roundtripFailures.push('按 Esc 后未在超时内回到可见的 Mini（过渡已结束）')
              await hoverAt(cdp, sessionId, MINI_SIZE / 2, MINI_SIZE / 2, 260)
              await sleep(160)
              const escMiniSnapshot = await inspectView(cdp, sessionId)
              const escWindow = evaluateWindowTransition(await readWindowCalls(cdp, sessionId), {
                kind: 'exit-mini',
                fromCount: beforeEscExit,
              })
              roundtripFailures.push(...evaluateMiniRestoredState(escMiniSnapshot).failures)
              roundtripFailures.push(...escWindow.failures)
              detail.exit = { requestedSize: escWindow.matched, addedSizes: escWindow.added, snapshot: escMiniSnapshot }
              detail.exit.screenshot = await saveScreenshot('roundtrip-esc-mini')
            } else {
              roundtripFailures.push('歌词未就绪，未执行 Esc 返回步骤')
            }
          }
        }
        const roundtripExceptions = exceptionsNow()
        roundtripFailures.push(...exceptionFailures(roundtripExceptions))
        addScenario(
          'roundtrip-esc',
          '额外往返稳定性：双击封面进歌词 → Esc 返回 Mini',
          roundtripFailures.length === 0,
          roundtripFailures,
          { details: detail, exceptions: roundtripExceptions }
        )
      }

      // 5) 运行期不变量
      const invocations = await evaluate(cdp, sessionId, `window.__PROBE_INVOCATIONS__ || []`)
      const invocationList = Array.isArray(invocations) ? invocations : []
      const playbackCalls = invocationList.filter((cmd) => PLAYBACK_COMMAND_PATTERN.test(String(cmd)))
      const playingMediaElements = await evaluate(
        cdp,
        sessionId,
        `(() => Array.from(document.querySelectorAll('audio, video')).filter((m) => !m.paused).length)()`
      )
      const allExceptions = exceptionsNow()
      const health = evaluateRuntimeHealth({
        exceptions: allExceptions,
        playbackCalls,
        playingMediaElements: Number(playingMediaElements) || 0,
      })
      addScenario(
        'runtime-health',
        '运行期不变量（异常 0、未触发播放/解码、无正在播放媒体）',
        health.ok,
        health.failures,
        {
          details: {
            exceptionCount: allExceptions.length,
            exceptions: allExceptions,
            commandCount: invocationList.length,
            commandSummary: summarizeInvocations(invocationList),
            playbackCalls,
            playingMediaElements: Number(playingMediaElements) || 0,
            getLyricsCalls: invocationList.filter((cmd) => cmd === 'get_lyrics').length,
          },
        }
      )

      const finalWindowCalls = await readWindowCalls(cdp, sessionId)
      const failures = scenarios.flatMap((s) => s.failures)
      result = {
        probe: 'aura-flows',
        ok: failures.length === 0,
        distDir,
        startedAt: startedAt.toISOString(),
        durationMs: Date.now() - startedMs,
        failures,
        scenarios,
        screenshots,
        exceptions: allExceptions,
        windowCalls: finalWindowCalls,
        mainLogicalSizes: mainLogicalSizes(finalWindowCalls),
        invocations: summarizeInvocations(invocationList),
      }
      exitCode = result.ok ? 0 : 1
    }
  } catch (err) {
    console.error(`探针执行异常: ${err?.stack || err}`)
    result = {
      probe: 'aura-flows',
      ok: false,
      distDir,
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - startedMs,
      failures: [String(err?.message || err)],
      scenarios,
      screenshots,
      exceptions: cdp && sessionId ? collectExceptions(cdp, sessionId) : [],
    }
    exitCode = 2
  } finally {
    if (cdp) {
      try {
        await cdp.close()
      } catch {
        // ignore
      }
    }
    if (chrome) {
      try {
        chrome.kill()
      } catch {
        // ignore
      }
    }
    await closeServer(server)
    try {
      rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      // Windows 上 Chrome 句柄释放可能稍慢，清理失败不影响判定
    }
  }

  if (!result) {
    result = {
      probe: 'aura-flows',
      ok: false,
      distDir,
      durationMs: Date.now() - startedMs,
      failures: ['未生成探针结果'],
      scenarios,
      screenshots,
      exceptions: [],
    }
    exitCode = 2
  }
  if (jsonOut) {
    try {
      mkdirSync(path.dirname(jsonOut), { recursive: true })
      writeFileSync(jsonOut, `${JSON.stringify(result, null, 2)}\n`, 'utf8')
    } catch (err) {
      console.error(`写入 JSON 失败: ${err?.message || err}`)
      exitCode = 2
    }
  }
  const passed = scenarios.filter((s) => s.ok).length
  console.log(
    `${result.ok ? '✅' : '❌'} Aura Mini↔歌词流程探针：${passed}/${scenarios.length} 场景通过，` +
      `耗时 ${Math.round((result.durationMs || 0) / 100) / 10}s，截图 ${screenshots.length} 张，` +
      `未捕获异常 ${result.exceptions?.length || 0} 条`
  )
  if (!result.ok) {
    for (const failure of result.failures || []) console.log(`  - ${failure}`)
  }
  return exitCode
}

function ensureDist(distDir) {
  if (!existsSync(distDir)) {
    console.error(`❌ dist 不存在：${distDir}`)
    return false
  }
  let isDir = false
  try {
    isDir = statSync(distDir).isDirectory()
  } catch {
    isDir = false
  }
  if (!isDir) {
    console.error(`❌ dist 不是目录：${distDir}`)
    return false
  }
  if (!existsSync(path.join(distDir, 'index.html'))) {
    console.error(`❌ dist 缺少 index.html：${distDir}`)
    return false
  }
  return true
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.selfTest) {
    process.exit(runSelfTest())
  }
  if (!ensureDist(args.dist)) {
    process.exit(1)
  }
  let chromePath
  try {
    chromePath = findChrome(args.chrome)
  } catch (err) {
    console.error(`找不到可用的 Chrome/Edge：${err?.message || err}`)
    process.exit(2)
  }
  const code = await runProbe({
    distDir: args.dist,
    chromePath,
    timeoutMs: args.timeoutMs,
    screenshotArg: args.screenshot,
    jsonOut: args.jsonOut,
    quiet: args.quiet,
  })
  process.exit(code)
}

const isMainEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMainEntry) {
  await main()
}
