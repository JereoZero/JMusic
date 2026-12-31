#!/usr/bin/env node
/**
 * 第六批任务1：主界面核心流程真实浏览器行为回归探针 pilot
 *
 * 在真实生产构建 dist/ + 无头 Chrome 中，用真实鼠标点击/文本输入/导航遍历
 * 非播放核心流程：启动与首屏、侧栏全部视图切换、专辑/歌手/歌单网格→详情→返回、
 * 歌单与专辑搜索/防抖/无结果/清空恢复、设置打开→标签切换→关闭返回、运行期无异常与无横向溢出。
 *
 * 用法:
 *   node scripts/check-core-flows.mjs [--dist dist] [--chrome /path] [--timeout-ms 12000]
 *     [--json-out <json>] [--screenshot <dir|png-prefix>] [--quiet]
 *   node scripts/check-core-flows.mjs --self-test
 *
 * 退出码: 0 全部通过；1 场景/断言/构建检查失败（含缺 dist、空页面）；2 参数或脚本执行异常。
 * 不触发任何播放/解码，不修改生产源码，不读写真实用户曲库；使用临时 Chrome profile 与本地静态服务器。
 */

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
const VIEWPORT = { width: 1280, height: 800 }
const COVER_BLUE =
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAgACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDwKiiiv1g/KgooooAKKKKACiiigD//2Q=='
const COVER_ROSE =
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAgACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDw+iiig/aAooooAKKKKACiiigD/9k='
const COVER_GREEN =
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAgACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDyyiiiuc/LAooooAKKKKACiiigD//Z'

const SAMPLE_SONGS = [
  {
    id: 'song-1',
    title: 'Morning Light',
    artist: 'Lin Yue',
    album: 'Aurora Sessions',
    album_artist: 'Lin Yue',
    duration: 182,
    path: '/probe/music/aurora/01-morning-light.mp3',
    created_at: '2026-01-01T00:00:00Z',
    file_mtime: 1767225600000,
    track_number: 1,
  },
  {
    id: 'song-2',
    title: 'Paper Planes',
    artist: 'Lin Yue',
    album: 'Aurora Sessions',
    album_artist: 'Lin Yue',
    duration: 214,
    path: '/probe/music/aurora/02-paper-planes.mp3',
    created_at: '2026-01-01T00:00:00Z',
    file_mtime: 1767225600000,
    track_number: 2,
  },
  {
    id: 'song-3',
    title: 'Night Drive',
    artist: 'Lin Yue',
    album: 'Aurora Sessions',
    album_artist: 'Lin Yue',
    duration: 198,
    path: '/probe/music/aurora/03-night-drive.mp3',
    created_at: '2026-01-01T00:00:00Z',
    file_mtime: 1767225600000,
    track_number: 3,
  },
  {
    id: 'song-4',
    title: 'Soft Return',
    artist: 'Lin Yue',
    album: 'Aurora Sessions',
    album_artist: 'Lin Yue',
    duration: 176,
    path: '/probe/music/aurora/04-soft-return.mp3',
    created_at: '2026-01-01T00:00:00Z',
    file_mtime: 1767225600000,
    track_number: 4,
  },
  {
    id: 'song-5',
    title: 'Harbor Wind',
    artist: 'Mira Chen',
    album: 'Harbor Lights',
    album_artist: 'Mira Chen',
    duration: 203,
    path: '/probe/music/harbor/01-harbor-wind.mp3',
    created_at: '2026-01-02T00:00:00Z',
    file_mtime: 1767312000000,
    track_number: 1,
  },
  {
    id: 'song-6',
    title: 'Blue Tide',
    artist: 'Mira Chen',
    album: 'Harbor Lights',
    album_artist: 'Mira Chen',
    duration: 226,
    path: '/probe/music/harbor/02-blue-tide.mp3',
    created_at: '2026-01-02T00:00:00Z',
    file_mtime: 1767312000000,
    track_number: 2,
  },
  {
    id: 'song-7',
    title: 'Homeward',
    artist: 'Mira Chen',
    album: 'Harbor Lights',
    album_artist: 'Mira Chen',
    duration: 190,
    path: '/probe/music/harbor/03-homeward.mp3',
    created_at: '2026-01-02T00:00:00Z',
    file_mtime: 1767312000000,
    track_number: 3,
  },
  {
    id: 'song-8',
    title: 'Quiet Pier',
    artist: 'Mira Chen',
    album: 'Harbor Lights',
    album_artist: 'Mira Chen',
    duration: 168,
    path: '/probe/music/harbor/04-quiet-pier.mp3',
    created_at: '2026-01-02T00:00:00Z',
    file_mtime: 1767312000000,
    track_number: 4,
  },
]

const SAMPLE_PLAYLISTS = [
  {
    id: 'pl-1',
    name: '晨间通勤',
    song_count: 3,
    cover_path: '/probe/music/aurora/01-morning-light.mp3',
  },
  {
    id: 'pl-2',
    name: '夜晚书房',
    song_count: 2,
    cover_path: '/probe/music/harbor/01-harbor-wind.mp3',
  },
  { id: 'pl-3', name: 'Weekend Drive', song_count: 0, cover_path: null },
]

const PLAYLIST_SONG_PATHS = {
  'pl-1': [
    '/probe/music/aurora/01-morning-light.mp3',
    '/probe/music/aurora/02-paper-planes.mp3',
    '/probe/music/aurora/03-night-drive.mp3',
  ],
  'pl-2': ['/probe/music/harbor/01-harbor-wind.mp3', '/probe/music/harbor/02-blue-tide.mp3'],
  'pl-3': [],
}

const LIKED_PATHS = [
  '/probe/music/aurora/01-morning-light.mp3',
  '/probe/music/harbor/01-harbor-wind.mp3',
]
const HIDDEN_PATHS = ['/probe/music/harbor/04-quiet-pier.mp3']

const SAMPLE_HISTORY = [
  {
    id: 1,
    path: '/probe/music/aurora/02-paper-planes.mp3',
    played_at: '2026-12-30T20:15:00Z',
    duration: 214,
    completed: 1,
    title: 'Paper Planes',
    artist: 'Lin Yue',
    album: 'Aurora Sessions',
  },
  {
    id: 2,
    path: '/probe/music/harbor/02-blue-tide.mp3',
    played_at: '2026-12-30T19:40:00Z',
    duration: 226,
    completed: 0,
    title: 'Blue Tide',
    artist: 'Mira Chen',
    album: 'Harbor Lights',
  },
  {
    id: 3,
    path: '/probe/music/aurora/01-morning-light.mp3',
    played_at: '2026-12-29T08:10:00Z',
    duration: 182,
    completed: 1,
    title: 'Morning Light',
    artist: 'Lin Yue',
    album: 'Aurora Sessions',
  },
]

const PLAY_LAST_PLAYED = Object.fromEntries(
  SAMPLE_HISTORY.map((item, index) => [item.path, Date.parse(item.played_at) + index])
)
const PLAY_COUNTS = {
  '/probe/music/aurora/01-morning-light.mp3': 5,
  '/probe/music/aurora/02-paper-planes.mp3': 3,
  '/probe/music/aurora/03-night-drive.mp3': 2,
  '/probe/music/aurora/04-soft-return.mp3': 1,
  '/probe/music/harbor/01-harbor-wind.mp3': 4,
  '/probe/music/harbor/02-blue-tide.mp3': 3,
  '/probe/music/harbor/03-homeward.mp3': 1,
  '/probe/music/harbor/04-quiet-pier.mp3': 1,
}

function usage() {
  return [
    'usage: node scripts/check-core-flows.mjs [--dist <dir>] [--chrome <path>] [--timeout-ms <ms>]',
    '       [--json-out <json>] [--screenshot <dir|png-prefix>] [--quiet] [--self-test]',
    '',
    '  --dist <dir>              生产构建目录（默认 ./dist）',
    '  --chrome <path>           Chrome/Chromium/Edge 可执行文件（默认 CHROME_BIN 或自动查找）',
    '  --timeout-ms <ms>         单步等待超时（默认 12000）',
    '  --json-out <json>         输出 JSON 报告',
    '  --screenshot <dir|*.png>  每个场景截图：目录按 <dir>/<id>.png，png 前缀按 <prefix>-<id>.png',
    '  --quiet                   减少日志输出',
    '  --self-test               运行纯快照判定与篡改自测（不启动浏览器）',
  ].join('\n')
}

function paramError(message) {
  console.error(`参数错误: ${message}`)
  process.exit(2)
}

function nextArgValue(argv, index, flag) {
  const value = argv[index + 1]
  if (value === undefined || value.startsWith('--')) paramError(`${flag} 缺少参数值`)
  return value
}

function parseArgs(argv) {
  const args = {
    dist: path.join(REPO_ROOT, 'dist'),
    chrome: process.env.CHROME_BIN || '',
    timeoutMs: 12000,
    jsonOut: '',
    screenshot: '',
    quiet: false,
    selfTest: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dist') args.dist = path.resolve(nextArgValue(argv, i++, a))
    else if (a === '--chrome') args.chrome = nextArgValue(argv, i++, a)
    else if (a === '--timeout-ms') {
      const raw = nextArgValue(argv, i++, a)
      const n = Number(raw)
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1000 || n > 120000) {
        paramError(`--timeout-ms 需为 1000–120000 的整数，收到 ${raw}`)
      }
      args.timeoutMs = n
    } else if (a === '--json-out') args.jsonOut = path.resolve(nextArgValue(argv, i++, a))
    else if (a === '--screenshot') args.screenshot = path.resolve(nextArgValue(argv, i++, a))
    else if (a === '--quiet') args.quiet = true
    else if (a === '--self-test') args.selfTest = true
    else if (a === '--help' || a === '-h') {
      console.log(usage())
      process.exit(0)
    } else {
      paramError(`未知参数 ${a}`)
    }
  }
  return args
}

function buildStubSource() {
  const dataJson = JSON.stringify({
    songs: SAMPLE_SONGS,
    playlists: SAMPLE_PLAYLISTS,
    playlistSongPaths: PLAYLIST_SONG_PATHS,
    likedPaths: LIKED_PATHS,
    hiddenPaths: HIDDEN_PATHS,
    history: SAMPLE_HISTORY,
    playLastPlayed: PLAY_LAST_PLAYED,
    playCounts: PLAY_COUNTS,
    covers: [COVER_BLUE, COVER_ROSE, COVER_GREEN],
  })
  return `(() => {
  if (window.__TAURI_INTERNALS__) return;
  const DATA = ${dataJson};
  const state = { invocations: [], emitted: [], windowCalls: [], outerPosition: { x: 0, y: 0 } };
  window.__PROBE_STATE__ = state;
  const callbackMap = new Map();
  const eventListeners = new Map();
  let nextCallbackId = 1;
  let nextEventId = 1;
  const windowBooleanCmds = new Set([
    'plugin:window|is_maximized', 'plugin:window|is_fullscreen', 'plugin:window|is_focused',
    'plugin:window|is_decorated', 'plugin:window|is_resizable', 'plugin:window|is_maximizable',
    'plugin:window|is_minimizable', 'plugin:window|is_closable', 'plugin:window|is_visible',
    'plugin:window|is_always_on_top', 'plugin:window|is_enabled'
  ]);
  const coverFor = (p) => {
    const s = String(p || '');
    if (s.includes('/aurora/')) return DATA.covers[0];
    if (s.includes('/harbor/')) return DATA.covers[1];
    if (s.includes('playlist-cover-')) return DATA.covers[2];
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return DATA.covers[h % DATA.covers.length];
  };
  const songsByPath = new Map(DATA.songs.map((s) => [s.path, s]));
  const playlistSongs = (id) => (DATA.playlistSongPaths[id] || []).map((p) => songsByPath.get(p)).filter(Boolean);
  const defaultData = (cmd, args) => {
    switch (cmd) {
      case 'get_songs': return DATA.songs;
      case 'get_last_played_song': return null;
      case 'get_liked_paths': return DATA.likedPaths;
      case 'get_liked_songs': return DATA.songs.filter((s) => DATA.likedPaths.includes(s.path));
      case 'get_hidden_paths': return DATA.hiddenPaths;
      case 'get_playlists': return DATA.playlists;
      case 'get_playlist_songs': return playlistSongs(args && args.playlistId);
      case 'get_playlist_song_paths': return args && args.playlistId ? (DATA.playlistSongPaths[args.playlistId] || []) : Array.from(new Set(Object.values(DATA.playlistSongPaths).flat()));
      case 'get_playlists_for_song': return [];
      case 'get_play_history': return DATA.history;
      case 'get_play_last_played': return DATA.playLastPlayed;
      case 'get_play_counts': return DATA.playCounts;
      case 'get_song_cover_at_size':
      case 'get_song_cover':
      case 'get_song_cover_rail':
      case 'get_song_cover_large':
      case 'get_song_cover_xlarge': return coverFor(args && args.path);
      case 'get_song_covers_batch_at_size':
      case 'get_song_covers_batch': {
        const out = {};
        for (const p of ((args && args.paths) || [])) out[p] = coverFor(p);
        return out;
      }
      case 'get_artist_avatar': return null;
      case 'get_artist_covers': return {};
      case 'get_audio_format_capabilities': return { supported_extensions: ['.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg'] };
      case 'get_playback_settings': return { gapless: false, replay_gain_mode: 'off', output_device: null };
      case 'get_system_settings': return { close_to_tray: false, autostart: false };
      case 'get_primary_music_folder': return '/probe/music';
      case 'get_secondary_folders': return [];
      case 'get_folder_watch_enabled': return false;
      case 'get_cover_cache_stats': return { fileCount: 0, totalBytes: 0 };
      case 'get_data_protection_status': return { backup_dir: '/probe/backups', auto_backup_enabled: true, keep_count: 5, backups: [], last_run_app_version: null, current_app_version: 'probe' };
      case 'get_agent_cli_info':
      case 'get_agent_control_status': return { enabled: false };
      case 'get_song_file_info': return { path: '', exists: false, size: 0 };
      case 'get_missing_songs': return [];
      case 'list_output_devices': return [];
      case 'take_pending_open_files': return [];
      case 'get_logs': return [];
      case 'get_songs_by_paths': return [];
      case 'get_lyrics': return null;
      default: return null;
    }
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__PROBE_EMIT__ = (event, payload) => {
    for (const item of eventListeners.values()) {
      if (item.event !== event) continue;
      const cb = callbackMap.get(item.handlerId) || callbackMap.get(item.handlerId && item.handlerId.handler);
      if (cb && typeof cb.callback === 'function') {
        try { cb.callback({ event, id: item.id, payload }); } catch (err) { /* ignore */ }
      }
    }
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback(callback, once) {
      const id = nextCallbackId++;
      callbackMap.set(id, { callback, once });
      return id;
    },
    unregisterCallback(id) { callbackMap.delete(id); },
    convertFileSrc(filePath) { return filePath; },
    async invoke(cmd, cmdArgs) {
      state.invocations.push(cmd);
      if (cmd === 'plugin:event|listen') {
        const id = nextEventId++;
        eventListeners.set(id, { id, event: cmdArgs && cmdArgs.event, handlerId: cmdArgs && cmdArgs.handler });
        return id;
      }
      if (cmd === 'plugin:event|unlisten') {
        if (cmdArgs && cmdArgs.eventId !== undefined) eventListeners.delete(cmdArgs.eventId);
        return null;
      }
      if (cmd === 'plugin:event|emit' || cmd === 'plugin:event|emit_to') {
        state.emitted.push({ cmd, event: cmdArgs && cmdArgs.event, payload: cmdArgs && cmdArgs.payload, target: cmdArgs && cmdArgs.target });
        return null;
      }
      if (cmd === 'plugin:window|scale_factor') return 1;
      if (cmd === 'plugin:window|inner_size' || cmd === 'plugin:window|outer_size') return { width: window.innerWidth, height: window.innerHeight };
      if (cmd === 'plugin:window|outer_position') return state.outerPosition;
      if (cmd === 'plugin:window|theme') return 'dark';
      if (cmd === 'plugin:window|title') return 'JlocalMusic';
      if (windowBooleanCmds.has(cmd)) return false;
      if (cmd === 'plugin:window|set_size' || cmd === 'plugin:window|set_position' || cmd === 'plugin:window|set_focus' || cmd === 'plugin:window|hide' || cmd === 'plugin:window|show') {
        state.windowCalls.push({ cmd, args: cmdArgs });
        return null;
      }
      if (cmd.startsWith('plugin:')) return null;
      return { success: true, data: defaultData(cmd, cmdArgs) };
    },
  };
})();`
}

/**
 * 纯快照判定（导出供 --self-test 验证非恒真：篡改标题/溢出/异常/空页面/错误预期均须产生失败）。
 */
export function evaluateRuntimeSnapshot(snapshot, expected = {}) {
  const failures = []
  if (!snapshot) return { ok: false, failures: ['快照为空'] }
  if (!snapshot.rootExists) failures.push('缺少 #root 根节点')
  else if (!snapshot.rootChildren) failures.push('#root 为空（空白页）')
  if ((snapshot.textLength ?? 0) < (expected.minText ?? 10)) {
    failures.push(`可见文本过少（${snapshot.textLength ?? 0} < ${expected.minText ?? 10}）`)
  }
  if (snapshot.hasErrorBoundary) failures.push('页面落入 ErrorBoundary 错误页')
  if (expected.title && !(snapshot.headings || []).includes(expected.title)) {
    failures.push(
      `期望可见标题「${expected.title}」未出现（实际标题: ${JSON.stringify(snapshot.headings || [])}）`
    )
  }
  if (expected.activeNav && !(snapshot.activeNav || []).includes(expected.activeNav)) {
    failures.push(
      `期望侧栏当前项「${expected.activeNav}」未激活（实际: ${JSON.stringify(snapshot.activeNav || [])}）`
    )
  }
  for (const text of expected.requiredTexts || []) {
    if (!(snapshot.bodyText || '').includes(text)) failures.push(`期望可见文本缺失: 「${text}」`)
  }
  for (const text of expected.forbiddenTexts || []) {
    if ((snapshot.bodyText || '').includes(text)) failures.push(`不应出现的文本存在: 「${text}」`)
  }
  for (const title of expected.requiredSongTitles || []) {
    if (!(snapshot.songRows || []).some((row) => row.includes(title))) {
      failures.push(`期望歌曲行缺失: 「${title}」`)
    }
  }
  const maxOverflow = expected.maxOverflowPx ?? 1
  if (typeof snapshot.overflow === 'number' && snapshot.overflow > maxOverflow) {
    const detail = (snapshot.overflowCandidates || [])
      .filter((item) => item.diff > maxOverflow)
      .map((item) => `${item.label}:${item.diff}px`)
      .slice(0, 3)
      .join(', ')
    failures.push(`关键视图容器横向溢出 ${snapshot.overflow}px${detail ? `（${detail}）` : ''}`)
  }
  if ((expected.exceptions || []).length > 0) {
    failures.push(`场景期间出现未捕获异常: ${expected.exceptions.slice(0, 3).join(' | ')}`)
  }
  return { ok: failures.length === 0, failures }
}

function runSelfTest() {
  const valid = {
    rootExists: true,
    rootChildren: 6,
    textLength: 120,
    headings: ['我喜欢'],
    activeNav: ['喜欢'],
    bodyText: '我喜欢 2 首 Morning Light Harbor Wind',
    songRows: ['Morning Light Lin Yue', 'Harbor Wind Mira Chen'],
    overflow: 0,
    overflowCandidates: [],
    hasErrorBoundary: false,
  }
  const cases = [
    {
      name: '有效快照应通过',
      snap: valid,
      expected: {
        title: '我喜欢',
        activeNav: '喜欢',
        requiredTexts: ['Morning Light'],
        requiredSongTitles: ['Harbor Wind'],
      },
      shouldPass: true,
    },
    {
      name: '篡改标题应失败',
      snap: { ...valid, headings: ['本地'] },
      expected: { title: '我喜欢' },
      shouldPass: false,
    },
    {
      name: '篡改侧栏当前项应失败',
      snap: { ...valid, activeNav: ['本地'] },
      expected: { title: '我喜欢', activeNav: '喜欢' },
      shouldPass: false,
    },
    {
      name: '制造横向溢出应失败',
      snap: { ...valid, overflow: 24, overflowCandidates: [{ label: 'main', diff: 24 }] },
      expected: { title: '我喜欢' },
      shouldPass: false,
    },
    {
      name: '注入未捕获异常应失败',
      snap: valid,
      expected: { title: '我喜欢', exceptions: ['TypeError: boom'] },
      shouldPass: false,
    },
    {
      name: '空页面快照应失败',
      snap: {
        rootExists: false,
        rootChildren: 0,
        textLength: 0,
        headings: [],
        activeNav: [],
        bodyText: '',
        songRows: [],
        overflow: 0,
        hasErrorBoundary: false,
      },
      expected: { title: '我喜欢' },
      shouldPass: false,
    },
    {
      name: '错误预期歌曲应失败',
      snap: valid,
      expected: { requiredSongTitles: ['Missing Song'] },
      shouldPass: false,
    },
    {
      name: 'ErrorBoundary 应失败',
      snap: { ...valid, hasErrorBoundary: true },
      expected: { title: '我喜欢' },
      shouldPass: false,
    },
  ]
  const results = []
  for (const item of cases) {
    const res = evaluateRuntimeSnapshot(item.snap, item.expected)
    const pass = res.ok === item.shouldPass
    results.push({
      name: item.name,
      expectedPass: item.shouldPass,
      actualPass: res.ok,
      failures: res.failures,
      pass,
    })
    console.log(
      `${pass ? '✅' : '❌'} 自测：${item.name}（预期${item.shouldPass ? '通过' : '失败'}，实际${res.ok ? '通过' : '失败'}）${
        res.failures.length ? ` — ${res.failures[0]}` : ''
      }`
    )
  }
  const ok = results.every((item) => item.pass)
  console.log(ok ? '✅ 快照判定篡改自测通过' : '❌ 快照判定篡改自测失败')
  return { ok, results }
}

async function attachPage(cdp, stubSource, url, viewport, timeoutMs) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  await cdp.send('Runtime.enable', {}, sessionId)
  await cdp.send('Page.enable', {}, sessionId)
  await cdp.send('Log.enable', {}, sessionId)
  await cdp.send(
    'Emulation.setDeviceMetricsOverride',
    {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: false,
    },
    sessionId
  )
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: stubSource }, sessionId)
  const loadWaiter = cdp.waitForEvent('Page.loadEventFired', sessionId, timeoutMs)
  await cdp.send('Page.navigate', { url }, sessionId)
  await loadWaiter
  return { targetId, sessionId }
}

async function waitForCondition(cdp, sessionId, expression, timeoutMs = 5000, interval = 100) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      if (await evaluate(cdp, sessionId, expression)) return true
    } catch {
      // page may be temporarily navigating / evaluating during boot
    }
    await sleep(interval)
  }
  return false
}

async function installPageHelpers(cdp, sessionId) {
  await evaluate(
    cdp,
    sessionId,
    `(() => {
      window.__probeVisible = (el) => {
        if (!el || !el.isConnected) return false;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        if (Number(cs.opacity) <= 0.05) return false;
        let p = el.parentElement;
        while (p && p !== document.documentElement) {
          const pcs = getComputedStyle(p);
          if (pcs.display === 'none' || pcs.visibility === 'hidden') return false;
          p = p.parentElement;
        }
        return true;
      };
      window.__probeFind = (sel) => {
        try { return Array.from(document.querySelectorAll(sel)).find(window.__probeVisible) || null; } catch { return null; }
      };
      window.__probeFindByText = (sel, text) => {
        try {
          return Array.from(document.querySelectorAll(sel)).find((el) => {
            if (!window.__probeVisible(el)) return false;
            const value = (el.innerText || '').replace(/\\s+/g, ' ').trim();
            const aria = (el.getAttribute('aria-label') || '').trim();
            return value === text || aria === text;
          }) || null;
        } catch { return null; }
      };
      window.__probeKeyCount = (key) => {
        if (key === 'like' || key === 'liked') return Array.from(document.querySelectorAll('[data-song-row-key]')).filter(window.__probeVisible).length;
        return 0;
      };
      return true;
    })()`
  )
}

async function snapshotPage(cdp, sessionId) {
  return evaluate(
    cdp,
    sessionId,
    `(() => {
      const visible = window.__probeVisible || ((el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
      });
      const normalize = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
      const root = document.querySelector('#root');
      const main = document.querySelector('main') || document.body;
      const bodyText = normalize(main ? main.innerText : '');
      const headings = Array.from(document.querySelectorAll('h2, [role="heading"]'))
        .filter(visible)
        .map((el) => normalize(el.innerText))
        .filter(Boolean);
      const title = headings[0] || '';
      const activeNav = Array.from(document.querySelectorAll('button[aria-current="page"]'))
        .filter(visible)
        .map((el) => normalize(el.getAttribute('aria-label') || el.innerText))
        .filter(Boolean);
      const songRows = Array.from(document.querySelectorAll('[data-song-row-key]'))
        .filter(visible)
        .map((el) => normalize(el.innerText));
      const detail = Array.from(document.querySelectorAll('[data-detail-content]')).find(visible) || null;
      const detailTitle = detail ? normalize((detail.querySelector('h2') || {}).innerText || '') : '';
      const albums = Array.from(document.querySelectorAll('button[aria-label^="查看专辑 "]'))
        .filter(visible)
        .map((el) => el.getAttribute('aria-label'));
      const artists = Array.from(document.querySelectorAll('button[aria-label^="查看歌手 "]'))
        .filter(visible)
        .map((el) => el.getAttribute('aria-label'));
      const playlists = Array.from(document.querySelectorAll('[data-playlist-id]'))
        .filter(visible)
        .map((el) => normalize(el.innerText));
      const settingsTabActive = (Array.from(document.querySelectorAll('nav[aria-label="设置导航"] button[aria-current="page"]'))
        .filter(visible)
        .map((el) => normalize(el.innerText))[0] || '');
      const overflowCandidates = [];
      const addOverflow = (label, el) => {
        if (!el || !visible(el)) return;
        const scrollWidth = el.scrollWidth || 0;
        const clientWidth = el.clientWidth || 0;
        const diff = Math.max(0, scrollWidth - clientWidth);
        overflowCandidates.push({ label, scrollWidth, clientWidth, diff });
      };
      addOverflow('html', document.documentElement);
      addOverflow('main', main);
      const viewCandidates = Array.from(document.querySelectorAll('main .view-enter, main [data-detail-content], main .view-header, main .view-settings-header')).filter(visible).slice(0, 12);
      viewCandidates.forEach((el, idx) => {
        const cls = String(el.className || '').split(/\\s+/).slice(0, 2).join('.') || el.tagName.toLowerCase();
        addOverflow(cls + '#' + idx, el);
      });
      const overflow = overflowCandidates.reduce((max, item) => Math.max(max, item.diff), 0);
      return {
        url: location.href,
        rootExists: !!root,
        rootChildren: root ? root.childElementCount : 0,
        textLength: normalize(document.body ? document.body.innerText : '').length,
        bodyText: bodyText.slice(0, 5000),
        headings,
        title,
        activeNav,
        songRows,
        detailOpen: !!detail,
        detailTitle,
        albums,
        artists,
        playlists,
        settingsTabActive,
        overflow,
        overflowCandidates: overflowCandidates.filter((item) => item.diff > 1),
        hasErrorBoundary: !!document.querySelector('#root pre') || normalize(document.body ? document.body.innerText : '').includes('页面加载出错'),
      };
    })()`
  )
}

async function clickExpression(cdp, sessionId, locatorExpression, label) {
  const locator = await evaluate(
    cdp,
    sessionId,
    `(() => {
      const el = ${locatorExpression};
      if (!el) return null;
      try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch {}
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, tag: el.tagName, text: (el.getAttribute('aria-label') || el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 80) };
    })()`
  )
  if (!locator) throw new Error(`未找到可点击元素: ${label}`)
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mouseMoved', x: locator.x, y: locator.y },
    sessionId
  )
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mousePressed', x: locator.x, y: locator.y, button: 'left', clickCount: 1 },
    sessionId
  )
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mouseReleased', x: locator.x, y: locator.y, button: 'left', clickCount: 1 },
    sessionId
  )
  await sleep(90)
  return locator
}

function clickSelector(cdp, sessionId, selector, label = selector) {
  return clickExpression(cdp, sessionId, `window.__probeFind(${JSON.stringify(selector)})`, label)
}

async function rightClickSelector(cdp, sessionId, selector, label = selector) {
  const locator = await evaluate(
    cdp,
    sessionId,
    `(() => {
      const el = window.__probeFind(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`
  )
  if (!locator) throw new Error(`未找到可右键元素: ${label}`)
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mouseMoved', x: locator.x, y: locator.y },
    sessionId
  )
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mousePressed', x: locator.x, y: locator.y, button: 'right', clickCount: 1 },
    sessionId
  )
  await cdp.send(
    'Input.dispatchMouseEvent',
    { type: 'mouseReleased', x: locator.x, y: locator.y, button: 'right', clickCount: 1 },
    sessionId
  )
  await sleep(120)
  return locator
}

function clickText(cdp, sessionId, selector, text, label = `${selector} 「${text}」`) {
  return clickExpression(
    cdp,
    sessionId,
    `window.__probeFindByText(${JSON.stringify(selector)}, ${JSON.stringify(text)})`,
    label
  )
}

async function typeIntoVisibleInput(cdp, sessionId, selector, text) {
  await clickSelector(cdp, sessionId, selector, `输入框 ${selector}`)
  await cdp.send('Input.insertText', { text }, sessionId)
  await sleep(120)
}

function resolveScreenshotTarget(screenshotArg, scenarioId) {
  if (!screenshotArg) return ''
  if (screenshotArg.toLowerCase().endsWith('.png')) {
    return `${screenshotArg.slice(0, -4)}-${scenarioId}.png`
  }
  return path.join(screenshotArg, `${scenarioId}.png`)
}

async function runProbe({ distDir, chromePath, timeoutMs, screenshotArg, log }) {
  const tmpRoot = mkdtempSync(path.join(tmpdir(), 'jlocal-core-flows-'))
  const profileDir = path.join(tmpRoot, 'chrome-profile')
  mkdirSync(profileDir, { recursive: true })
  let server
  let chrome
  let cdp
  let targetId = ''
  try {
    server = await startStaticServer(distDir)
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
        `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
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
    if (!(await waitForFile(activePortFile, Math.max(timeoutMs, 15000)))) {
      throw new Error(`Chrome 未启动（DevToolsActivePort 未生成）\n${stderr.slice(-1200)}`)
    }
    const [devtoolsPort, devtoolsPath] = readFileSync(activePortFile, 'utf8').trim().split('\n')
    cdp = new CdpClient(`ws://127.0.0.1:${devtoolsPort}${devtoolsPath}`)
    await cdp.opened
    const page = await attachPage(cdp, buildStubSource(), url, VIEWPORT, timeoutMs)
    targetId = page.targetId
    const sessionId = page.sessionId
    // 等待生产应用挂载并完成首屏数据加载
    await waitForCondition(
      cdp,
      sessionId,
      `(() => {
        const root = document.querySelector('#root');
        if (!root || root.childElementCount === 0) return false;
        const title = Array.from(document.querySelectorAll('h2.view-header-title')).some((el) => (el.innerText || '').trim().length > 0 && el.getBoundingClientRect().width > 0);
        return title;
      })()`,
      Math.min(timeoutMs, 8000),
      100
    )
    await installPageHelpers(cdp, sessionId)
    await waitForCondition(
      cdp,
      sessionId,
      `window.__probeFind && !!window.__probeFind('button[aria-label="喜欢"]') && document.querySelectorAll('[data-song-row-key]').length >= 1`,
      Math.min(timeoutMs, 5000),
      100
    )
    await sleep(250)
    log(`页面已加载: ${url}`)

    const scenarios = []
    const screenshots = []
    let lastSnapshot = null

    const addScenario = (id, name, ok, failures, details = {}) => {
      scenarios.push({ id, name, ok, failures, ...details })
      if (!ok) log(`❌ ${id} · ${name} — ${failures.join('；')}`)
      else log(`✅ ${id} · ${name}`)
    }

    const assertCurrent = async (failures, expected, label) => {
      const snapshot = await snapshotPage(cdp, sessionId)
      lastSnapshot = snapshot
      const res = evaluateRuntimeSnapshot(snapshot, expected)
      for (const failure of res.failures) failures.push(`${label ? label + ': ' : ''}${failure}`)
      return snapshot
    }

    const runScenario = async (id, name, fn) => {
      const started = Date.now()
      const beforeExceptions = collectExceptions(cdp, sessionId).length
      const failures = []
      const details = {}
      let screenshot = ''
      try {
        await fn(failures, details)
      } catch (error) {
        failures.push(`执行异常: ${error?.message || error}`)
      }
      const allExceptions = collectExceptions(cdp, sessionId)
      const newExceptions = allExceptions.slice(beforeExceptions)
      if (newExceptions.length)
        failures.push(`场景期间未捕获异常: ${newExceptions.slice(0, 3).join(' | ')}`)
      if (
        !failures.some(
          (f) => f.includes('横向溢出') || f.includes('ErrorBoundary') || f.includes('#root')
        )
      ) {
        const snapshot = await snapshotPage(cdp, sessionId)
        lastSnapshot = snapshot
        const res = evaluateRuntimeSnapshot(snapshot, { exceptions: newExceptions })
        for (const failure of res.failures) {
          if (!failures.includes(failure)) failures.push(failure)
        }
        details.finalSnapshot = {
          headings: snapshot.headings.slice(0, 4),
          activeNav: snapshot.activeNav,
          detailOpen: snapshot.detailOpen,
          songRowCount: snapshot.songRows.length,
          playlistCount: snapshot.playlists.length,
          albumCount: snapshot.albums.length,
          artistCount: snapshot.artists.length,
          overflow: snapshot.overflow,
          settingsTabActive: snapshot.settingsTabActive,
        }
      }
      if (screenshotArg) {
        try {
          const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId)
          screenshot = resolveScreenshotTarget(screenshotArg, id)
          mkdirSync(path.dirname(screenshot), { recursive: true })
          writeFileSync(screenshot, Buffer.from(shot.data, 'base64'))
          screenshots.push(screenshot)
        } catch (error) {
          failures.push(`截图失败: ${error?.message || error}`)
        }
      }
      addScenario(id, name, failures.length === 0, failures, {
        durationMs: Date.now() - started,
        exceptions: newExceptions,
        screenshot: screenshot || null,
        ...details,
      })
    }

    // 1) 启动与首屏
    await runScenario(
      'startup-liked',
      '启动与首屏（默认「我喜欢」、侧栏/播放栏可见、2 首喜欢歌曲）',
      async (failures, details) => {
        const ready = await waitForCondition(
          cdp,
          sessionId,
          `window.__probeFind('button[aria-label="喜欢"]') && !!window.__probeFind('.sidebar-shell') && !!window.__probeFind('.pb-btn-play')`,
          timeoutMs,
          120
        )
        if (!ready) failures.push('首屏未出现 .sidebar-shell / .pb-btn-play / 侧栏「喜欢」按钮')
        const snap = await assertCurrent(
          failures,
          {
            title: '我喜欢',
            activeNav: '喜欢',
            requiredTexts: ['我喜欢', 'Morning Light', 'Harbor Wind'],
            requiredSongTitles: ['Morning Light', 'Harbor Wind'],
          },
          '首屏'
        )
        details.snapshot = {
          headings: snap.headings.slice(0, 4),
          activeNav: snap.activeNav,
          songRows: snap.songRows,
          overflow: snap.overflow,
        }
        if (snap.songRows.length !== 2)
          failures.push(`首屏喜欢歌曲行数应为 2，实际 ${snap.songRows.length}`)
      }
    )

    // 2) 侧栏全部一级视图切换
    await runScenario(
      'sidebar-views',
      '侧栏全部一级视图切换（右键展开侧栏后遍历 喜欢/歌单/本地/专辑/歌手/历史/隐藏）',
      async (failures, details) => {
        // 默认窗口侧栏为收起态（应用既有默认），先用真实右键展开，才能遍历全部 7 个入口
        const beforeCollapsed = await evaluate(
          cdp,
          sessionId,
          `document.querySelector('[data-sidebar-collapsed]')?.getAttribute('data-sidebar-collapsed')`
        )
        if (beforeCollapsed === 'true') {
          await rightClickSelector(cdp, sessionId, 'button[aria-label="喜欢"]', '侧栏空白/导航区域')
          const expanded = await waitForCondition(
            cdp,
            sessionId,
            `document.querySelector('[data-sidebar-collapsed]')?.getAttribute('data-sidebar-collapsed') === 'false' && !!window.__probeFind('button[aria-label="专辑"]') && !!window.__probeFind('button[aria-label="隐藏"]')`,
            Math.min(timeoutMs, 5000),
            100
          )
          if (!expanded) failures.push('右键侧栏后未从收起态展开，专辑/隐藏入口仍不可见')
        }
        details.sidebarCollapsedBefore = beforeCollapsed
        details.sidebarCollapsedAfterExpand = await evaluate(
          cdp,
          sessionId,
          `document.querySelector('[data-sidebar-collapsed]')?.getAttribute('data-sidebar-collapsed')`
        )
        const expectedViews = [
          {
            label: '歌单',
            title: '歌单',
            unitText: '3 个',
            check: (snap) => snap.playlists.length === 3,
            checkDesc: '歌单卡 3 张',
          },
          {
            label: '本地',
            title: '本地',
            unitText: '7 首',
            check: (snap) => snap.songRows.length === 7,
            checkDesc: '本地歌曲 7 首',
          },
          {
            label: '专辑',
            title: '专辑',
            unitText: '2 张',
            check: (snap) => snap.albums.length === 2,
            checkDesc: '专辑卡 2 张',
          },
          {
            label: '歌手',
            title: '歌手',
            unitText: '2 位',
            check: (snap) => snap.artists.length === 2,
            checkDesc: '歌手卡 2 位',
          },
          {
            label: '历史',
            title: '播放历史',
            unitText: '3 首',
            requiredSongs: ['Paper Planes', 'Blue Tide', 'Morning Light'],
          },
          { label: '隐藏', title: '已隐藏', unitText: '1 首', requiredSongs: ['Quiet Pier'] },
          {
            label: '喜欢',
            title: '我喜欢',
            unitText: '2 首',
            requiredSongs: ['Morning Light', 'Harbor Wind'],
          },
        ]
        const seen = []
        for (const view of expectedViews) {
          await clickSelector(
            cdp,
            sessionId,
            `button[aria-label="${view.label}"]`,
            `侧栏「${view.label}」`
          )
          const visible = await waitForCondition(
            cdp,
            sessionId,
            `(() => {
            const target = Array.from(document.querySelectorAll('h2.view-header-title')).find(window.__probeVisible);
            const active = window.__probeFind('button[aria-current="page"]');
            return !!target && target.innerText.trim() === ${JSON.stringify(view.title)} && !!active && active.getAttribute('aria-label') === ${JSON.stringify(view.label)};
          })()`,
            timeoutMs,
            100
          )
          if (!visible)
            failures.push(
              `点击「${view.label}」后未在超时内显示视图「${view.title}」且侧栏高亮「${view.label}」`
            )
          if (view.label === '历史') {
            await waitForCondition(
              cdp,
              sessionId,
              `document.querySelector('[data-song-row-key]') !== null`,
              Math.min(timeoutMs, 5000),
              100
            )
          }
          const snap = await assertCurrent(
            failures,
            {
              title: view.title,
              activeNav: view.label,
              requiredTexts: [view.unitText],
              requiredSongTitles: view.requiredSongs || [],
            },
            `视图「${view.label}」`
          )
          if (view.check && !view.check(snap))
            failures.push(
              `视图「${view.label}」${view.checkDesc} 不符（实际 songs=${snap.songRows.length}, playlists=${snap.playlists.length}, albums=${snap.albums.length}, artists=${snap.artists.length}）`
            )
          seen.push({
            label: view.label,
            title: snap.headings[0] || '',
            activeNav: snap.activeNav,
            overflow: snap.overflow,
          })
        }
        details.views = seen
      }
    )

    // 3) 专辑网格 -> 详情 -> 返回
    await runScenario(
      'album-detail-back',
      '专辑网格→专辑详情→返回列表（真实点击、返回按钮、无横向溢出）',
      async (failures, details) => {
        await clickSelector(cdp, sessionId, 'button[aria-label="专辑"]', '侧栏「专辑」')
        await waitForCondition(
          cdp,
          sessionId,
          `window.__probeFind('button[aria-label="专辑"]')?.getAttribute('aria-current') === 'page' && window.__probeFind('button[aria-label="查看专辑 Aurora Sessions（Lin Yue）"]') !== null`,
          timeoutMs,
          100
        )
        const gridSnap = await assertCurrent(
          failures,
          { title: '专辑', activeNav: '专辑', requiredTexts: ['2 张'], requiredSongTitles: [] },
          '专辑列表'
        )
        details.gridBefore = { albums: gridSnap.albums, overflow: gridSnap.overflow }
        await clickSelector(
          cdp,
          sessionId,
          'button[aria-label="查看专辑 Aurora Sessions（Lin Yue）"]',
          '专辑卡「Aurora Sessions」'
        )
        const opened = await waitForCondition(
          cdp,
          sessionId,
          `(() => {
          const d = window.__probeFind('[data-detail-content]');
          return !!d && (d.innerText || '').includes('Aurora Sessions') && !!window.__probeFind('button[aria-label="返回专辑列表"]');
        })()`,
          timeoutMs,
          100
        )
        if (!opened)
          failures.push(
            '点击专辑卡后未出现专辑详情（[data-detail-content] 或返回专辑列表按钮缺失）'
          )
        const detailSnap = await assertCurrent(
          failures,
          {
            title: 'Aurora Sessions',
            requiredTexts: [
              'Aurora Sessions',
              'Morning Light',
              'Paper Planes',
              'Night Drive',
              'Soft Return',
            ],
          },
          '专辑详情'
        )
        details.detail = {
          headings: detailSnap.headings.slice(0, 5),
          detailOpen: detailSnap.detailOpen,
          overflow: detailSnap.overflow,
        }
        await clickSelector(cdp, sessionId, 'button[aria-label="返回专辑列表"]', '返回专辑列表')
        const back = await waitForCondition(
          cdp,
          sessionId,
          `!window.__probeFind('[data-detail-content]') && window.__probeFind('button[aria-label="查看专辑 Aurora Sessions（Lin Yue）"]') !== null`,
          timeoutMs,
          100
        )
        if (!back) failures.push('点击返回专辑列表后未回到专辑网格')
        const afterSnap = await assertCurrent(
          failures,
          { title: '专辑', activeNav: '专辑', requiredTexts: ['2 张'] },
          '返回专辑列表'
        )
        details.afterBack = {
          albums: afterSnap.albums.length,
          detailOpen: afterSnap.detailOpen,
          overflow: afterSnap.overflow,
        }
      }
    )

    // 4) 歌手网格 -> 详情 -> 返回
    await runScenario(
      'artist-detail-back',
      '歌手网格→歌手详情→返回列表（真实点击、返回按钮、无隐藏歌曲泄漏）',
      async (failures, details) => {
        await clickSelector(cdp, sessionId, 'button[aria-label="歌手"]', '侧栏「歌手」')
        await waitForCondition(
          cdp,
          sessionId,
          `window.__probeFind('button[aria-label="查看歌手 Mira Chen 的全部歌曲"]') !== null && window.__probeFind('h2.view-header-title')?.innerText.trim() === '歌手'`,
          timeoutMs,
          100
        )
        const gridSnap = await assertCurrent(
          failures,
          { title: '歌手', activeNav: '歌手', requiredTexts: ['2 位'] },
          '歌手列表'
        )
        details.gridBefore = { artists: gridSnap.artists, overflow: gridSnap.overflow }
        await clickSelector(
          cdp,
          sessionId,
          'button[aria-label="查看歌手 Mira Chen 的全部歌曲"]',
          '歌手卡「Mira Chen」'
        )
        const opened = await waitForCondition(
          cdp,
          sessionId,
          `(() => {
          const d = window.__probeFind('[data-detail-content]');
          return !!d && (d.innerText || '').includes('Mira Chen') && !!window.__probeFind('button[aria-label="返回歌手列表"]');
        })()`,
          timeoutMs,
          100
        )
        if (!opened)
          failures.push(
            '点击歌手卡后未出现歌手详情（[data-detail-content] 或返回歌手列表按钮缺失）'
          )
        const detailSnap = await assertCurrent(
          failures,
          {
            title: 'Mira Chen',
            requiredTexts: ['Mira Chen', 'Harbor Wind', 'Blue Tide', 'Homeward'],
            forbiddenTexts: ['Quiet Pier'],
          },
          '歌手详情'
        )
        details.detail = {
          headings: detailSnap.headings.slice(0, 5),
          detailOpen: detailSnap.detailOpen,
          overflow: detailSnap.overflow,
        }
        await clickSelector(cdp, sessionId, 'button[aria-label="返回歌手列表"]', '返回歌手列表')
        const back = await waitForCondition(
          cdp,
          sessionId,
          `!window.__probeFind('[data-detail-content]') && window.__probeFind('button[aria-label="查看歌手 Mira Chen 的全部歌曲"]') !== null`,
          timeoutMs,
          100
        )
        if (!back) failures.push('点击返回歌手列表后未回到歌手网格')
        const afterSnap = await assertCurrent(
          failures,
          { title: '歌手', activeNav: '歌手', requiredTexts: ['2 位'] },
          '返回歌手列表'
        )
        details.afterBack = {
          artists: afterSnap.artists.length,
          detailOpen: afterSnap.detailOpen,
          overflow: afterSnap.overflow,
        }
      }
    )

    // 5) 歌单网格 -> 详情 -> 返回
    await runScenario(
      'playlist-detail-back',
      '歌单网格→歌单详情→返回列表（真实点击、曲目加载、返回按钮）',
      async (failures, details) => {
        await clickSelector(cdp, sessionId, 'button[aria-label="歌单"]', '侧栏「歌单」')
        await waitForCondition(
          cdp,
          sessionId,
          `window.__probeFind('button[aria-label="查看歌单 晨间通勤"]') !== null && window.__probeFind('h2.view-header-title')?.innerText.trim() === '歌单'`,
          timeoutMs,
          100
        )
        const gridSnap = await assertCurrent(
          failures,
          { title: '歌单', activeNav: '歌单', requiredTexts: ['3 个'] },
          '歌单列表'
        )
        details.gridBefore = { playlists: gridSnap.playlists, overflow: gridSnap.overflow }
        await clickSelector(
          cdp,
          sessionId,
          'button[aria-label="查看歌单 晨间通勤"]',
          '歌单卡「晨间通勤」'
        )
        const opened = await waitForCondition(
          cdp,
          sessionId,
          `(() => {
          const d = window.__probeFind('[data-detail-content]');
          return !!d && (d.innerText || '').includes('晨间通勤') && (d.innerText || '').includes('Morning Light') && !!window.__probeFind('button[aria-label="返回歌单列表"]');
        })()`,
          timeoutMs,
          100
        )
        if (!opened) failures.push('点击歌单卡后未出现歌单详情/曲目或返回歌单列表按钮缺失')
        const detailSnap = await assertCurrent(
          failures,
          {
            title: '晨间通勤',
            requiredTexts: ['晨间通勤', 'Morning Light', 'Paper Planes', 'Night Drive'],
          },
          '歌单详情'
        )
        details.detail = {
          headings: detailSnap.headings.slice(0, 5),
          detailOpen: detailSnap.detailOpen,
          overflow: detailSnap.overflow,
        }
        await clickSelector(cdp, sessionId, 'button[aria-label="返回歌单列表"]', '返回歌单列表')
        const back = await waitForCondition(
          cdp,
          sessionId,
          `!window.__probeFind('[data-detail-content]') && window.__probeFind('button[aria-label="查看歌单 晨间通勤"]') !== null`,
          timeoutMs,
          100
        )
        if (!back) failures.push('点击返回歌单列表后未回到歌单网格')
        const afterSnap = await assertCurrent(
          failures,
          { title: '歌单', activeNav: '歌单', requiredTexts: ['3 个'] },
          '返回歌单列表'
        )
        details.afterBack = {
          playlists: afterSnap.playlists.length,
          detailOpen: afterSnap.detailOpen,
          overflow: afterSnap.overflow,
        }
      }
    )

    // 6) 歌单搜索：过滤 -> 无结果 -> 清空恢复（含防抖等待）；专辑搜索：过滤 -> 清空恢复
    await runScenario(
      'search-filter-debounce',
      '歌单搜索（防抖过滤→无结果→清空恢复）与专辑搜索过滤',
      async (failures, details) => {
        const searchDetails = {}
        await clickSelector(cdp, sessionId, 'button[aria-label="歌单"]', '侧栏「歌单」')
        await waitForCondition(
          cdp,
          sessionId,
          `window.__probeFind('input[aria-label="搜索歌单"]') !== null && document.querySelectorAll('[data-playlist-id]').length >= 3`,
          timeoutMs,
          100
        )
        const searchInput = 'input[aria-label="搜索歌单"]'
        await typeIntoVisibleInput(cdp, sessionId, searchInput, '夜晚')
        // 防抖 300ms：至少等待 450ms 再轮询结果
        await sleep(450)
        const filtered = await waitForCondition(
          cdp,
          sessionId,
          `(() => {
          const cards = Array.from(document.querySelectorAll('[data-playlist-id]')).filter(window.__probeVisible);
          const countEl = Array.from(document.querySelectorAll('[data-testid="view-header-count"]')).find(window.__probeVisible);
          const countText = (countEl?.innerText || '').trim();
          return cards.length === 1 && cards[0].innerText.includes('夜晚书房') && countText === '1 个';
        })()`,
          timeoutMs,
          100
        )
        if (!filtered) {
          const snap = await snapshotPage(cdp, sessionId)
          failures.push(
            `歌单搜索「夜晚」防抖后未过滤为 1 张「夜晚书房」（实际卡片: ${JSON.stringify(snap.playlists)}，count=${snap.bodyText.match(/匹配[^，。]*/)?.[0] || 'n/a'}）`
          )
        }
        searchDetails.filtered = await snapshotPage(cdp, sessionId).then((s) => ({
          playlists: s.playlists,
          overflow: s.overflow,
        }))

        // 无结果
        await clickSelector(cdp, sessionId, 'button[aria-label="清空搜索"]', '清空歌单搜索')
        await waitForCondition(
          cdp,
          sessionId,
          `document.querySelectorAll('[data-playlist-id]').length >= 3 && window.__probeFind('input[aria-label="搜索歌单"]')?.value === ''`,
          3000,
          100
        )
        await typeIntoVisibleInput(cdp, sessionId, searchInput, 'zzzz-no-match')
        await sleep(450)
        const noResult = await waitForCondition(
          cdp,
          sessionId,
          `(() => {
          const visibleCards = Array.from(document.querySelectorAll('[data-playlist-id]')).filter(window.__probeVisible).length;
          const body = (document.querySelector('main')?.innerText || '');
          return visibleCards === 0 && body.includes('没有找到匹配的歌单');
        })()`,
          timeoutMs,
          100
        )
        if (!noResult) failures.push('歌单搜索无结果时未显示「没有找到匹配的歌单」或卡片未清空')
        const noResultSnap = await assertCurrent(
          failures,
          { title: '歌单', activeNav: '歌单', requiredTexts: ['没有找到匹配的歌单'] },
          '歌单无结果'
        )
        searchDetails.noResult = {
          playlists: noResultSnap.playlists,
          overflow: noResultSnap.overflow,
        }

        // 清空恢复
        await clickSelector(
          cdp,
          sessionId,
          'button[aria-label="清空搜索"]',
          '清空歌单搜索（无结果后）'
        )
        const restored = await waitForCondition(
          cdp,
          sessionId,
          `(() => {
          const visibleCards = Array.from(document.querySelectorAll('[data-playlist-id]')).filter(window.__probeVisible).length;
          const input = window.__probeFind('input[aria-label="搜索歌单"]');
          return visibleCards === 3 && !!input && input.value === '' && !((document.querySelector('main')?.innerText || '').includes('没有找到匹配的歌单'));
        })()`,
          timeoutMs,
          100
        )
        if (!restored) failures.push('清空歌单搜索后未恢复 3 张歌单卡片或无结果文案未移除')
        searchDetails.restored = await snapshotPage(cdp, sessionId).then((s) => ({
          playlists: s.playlists,
          overflow: s.overflow,
        }))

        // 专辑搜索：过滤 -> 清空恢复
        await clickSelector(cdp, sessionId, 'button[aria-label="专辑"]', '侧栏「专辑」')
        await waitForCondition(
          cdp,
          sessionId,
          `window.__probeFind('input[aria-label="搜索专辑或歌手"]') !== null && document.querySelectorAll('button[aria-label^="查看专辑 "]').length >= 2`,
          timeoutMs,
          100
        )
        await typeIntoVisibleInput(cdp, sessionId, 'input[aria-label="搜索专辑或歌手"]', 'Mira')
        await sleep(450)
        const albumFiltered = await waitForCondition(
          cdp,
          sessionId,
          `(() => {
          const visibleAlbums = Array.from(document.querySelectorAll('button[aria-label^="查看专辑 "]')).filter(window.__probeVisible);
          return visibleAlbums.length === 1 && visibleAlbums[0].getAttribute('aria-label').includes('Harbor Lights');
        })()`,
          timeoutMs,
          100
        )
        if (!albumFiltered) {
          const snap = await snapshotPage(cdp, sessionId)
          failures.push(
            `专辑搜索「Mira」防抖后未过滤为 1 张「Harbor Lights」（实际: ${JSON.stringify(snap.albums)}）`
          )
        }
        searchDetails.albumFiltered = await snapshotPage(cdp, sessionId).then((s) => ({
          albums: s.albums,
          overflow: s.overflow,
        }))
        await clickSelector(cdp, sessionId, 'button[aria-label="清空搜索"]', '清空专辑搜索')
        const albumRestored = await waitForCondition(
          cdp,
          sessionId,
          `(() => {
          const visibleAlbums = Array.from(document.querySelectorAll('button[aria-label^="查看专辑 "]')).filter(window.__probeVisible);
          return visibleAlbums.length === 2 && window.__probeFind('input[aria-label="搜索专辑或歌手"]')?.value === '';
        })()`,
          timeoutMs,
          100
        )
        if (!albumRestored) failures.push('清空专辑搜索后未恢复 2 张专辑')
        searchDetails.albumRestored = await snapshotPage(cdp, sessionId).then((s) => ({
          albums: s.albums,
          overflow: s.overflow,
        }))
        details.search = searchDetails
      }
    )

    // 7) 设置：打开 -> 切换四个标签 -> 关闭返回
    await runScenario(
      'settings-tabs-close',
      '设置打开→切换 通用/界面/播放/关于与帮助→关闭返回（真实点击）',
      async (failures, details) => {
        await clickSelector(cdp, sessionId, 'button[aria-label="设置"]', '侧栏「设置」')
        const opened = await waitForCondition(
          cdp,
          sessionId,
          `!!window.__probeFind('#settings-heading') && window.__probeFind('#settings-heading').innerText.trim() === '设置' && !!window.__probeFind('nav[aria-label="设置导航"]')`,
          timeoutMs,
          100
        )
        if (!opened) failures.push('点击设置后未出现设置页（#settings-heading 或设置导航缺失）')
        const tabExpects = [
          {
            tab: '通用',
            requiredTexts: ['通用', '音乐与曲库', '常规'],
            selector: '[data-testid="settings-general-common-card"]',
          },
          {
            tab: '界面',
            requiredTexts: ['界面', '主题色与界面缩放'],
            selector: '[data-testid="appearance-card"]',
          },
          { tab: '播放', requiredTexts: ['播放', '播放设置', '音频输出设备'], selector: '' },
          {
            tab: '关于与帮助',
            requiredTexts: ['关于与帮助', '软件更新', '版本历史'],
            selector: '[data-testid="about-card"]',
          },
        ]
        const tabSeen = []
        for (const item of tabExpects) {
          const clicked = await clickText(
            cdp,
            sessionId,
            'nav[aria-label="设置导航"] button',
            item.tab,
            `设置标签「${item.tab}」`
          )
          if (!clicked) failures.push(`未找到设置标签「${item.tab}」`)
          const active = await waitForCondition(
            cdp,
            sessionId,
            `(() => {
            const nav = window.__probeFind('nav[aria-label="设置导航"]');
            if (!nav) return false;
            const activeBtn = Array.from(nav.querySelectorAll('button[aria-current="page"]')).find(window.__probeVisible);
            const content = Array.from(document.querySelectorAll('h2')).filter(window.__probeVisible).map((e) => e.innerText.trim());
            return !!activeBtn && activeBtn.innerText.trim() === ${JSON.stringify(item.tab)} && content.includes(${JSON.stringify(item.tab)});
          })()`,
            timeoutMs,
            100
          )
          if (!active) failures.push(`切换设置标签「${item.tab}」后未激活或未显示对应页标题`)
          const snap = await assertCurrent(
            failures,
            {
              title: '设置',
              activeNav: '设置',
              requiredTexts: item.requiredTexts,
            },
            `设置「${item.tab}」`
          )
          if (item.selector) {
            const hasCard = await evaluate(
              cdp,
              sessionId,
              `(() => { const el = window.__probeFind(${JSON.stringify(item.selector)}); return !!el; })()`
            )
            if (!hasCard) failures.push(`设置标签「${item.tab}」缺少内容卡片 ${item.selector}`)
          }
          if (snap.settingsTabActive !== item.tab)
            failures.push(`设置当前标签应为「${item.tab}」，实际「${snap.settingsTabActive}」`)
          tabSeen.push({
            tab: item.tab,
            settingsTabActive: snap.settingsTabActive,
            headings: snap.headings.slice(0, 4),
            overflow: snap.overflow,
          })
        }
        details.tabs = tabSeen
        // 关闭设置：再次点击侧栏设置按钮返回上一视图（专辑视图）
        await clickSelector(cdp, sessionId, 'button[aria-label="设置"]', '侧栏「设置」关闭')
        const closed = await waitForCondition(
          cdp,
          sessionId,
          `!window.__probeFind('#settings-heading') && !!window.__probeFind('button[aria-label="设置"]') && window.__probeFind('button[aria-label="专辑"]')?.getAttribute('aria-current') === 'page'`,
          timeoutMs,
          100
        )
        if (!closed) failures.push('再次点击侧栏设置后未关闭设置页并返回上一视图（专辑）')
        const afterSnap = await assertCurrent(
          failures,
          { title: '专辑', activeNav: '专辑', requiredTexts: ['2 张'] },
          '关闭设置返回'
        )
        details.afterClose = {
          headings: afterSnap.headings.slice(0, 4),
          activeNav: afterSnap.activeNav,
          overflow: afterSnap.overflow,
        }
      }
    )

    // 8) 运行期不变量：无未捕获异常、无 ErrorBoundary、关键视图无横向溢出、未触发播放/解码命令
    await runScenario(
      'runtime-invariants',
      '运行期不变量（异常 0、ErrorBoundary 0、横向溢出 0、未触发播放/解码）',
      async (failures, details) => {
        const allExceptions = collectExceptions(cdp, sessionId)
        details.exceptions = allExceptions
        if (allExceptions.length)
          failures.push(
            `运行期未捕获异常 ${allExceptions.length} 条: ${allExceptions.slice(0, 3).join(' | ')}`
          )
        const snap = await assertCurrent(failures, { activeNav: '专辑' }, '当前视图')
        details.overflowCandidates = snap.overflowCandidates
        const state = await evaluate(
          cdp,
          sessionId,
          `(() => {
        const s = window.__PROBE_STATE__ || { invocations: [], windowCalls: [] };
        return { invocations: s.invocations || [], windowCalls: s.windowCalls || [] };
      })()`
        )
        const playbackCalls = (state.invocations || []).filter((cmd) =>
          /^(play_song|play_audio|decode_audio|load_audio|set_output_device|toggle_play|pause|resume_playback)/i.test(
            cmd
          )
        )
        details.commandCount = (state.invocations || []).length
        details.playbackCalls = playbackCalls
        if (playbackCalls.length)
          failures.push(`探针期间触发了播放/解码类命令: ${playbackCalls.join(', ')}`)
        const noTrack = await evaluate(
          cdp,
          sessionId,
          `(() => {
        const media = Array.from(document.querySelectorAll('audio, video'));
        return media.filter((m) => !m.paused).length;
      })()`
        )
        details.playingMediaElements = noTrack || 0
        if (noTrack > 0) failures.push(`存在正在播放的媒体元素 ${noTrack} 个`)
      }
    )

    const failures = scenarios.flatMap((s) => s.failures)
    const allExceptions = collectExceptions(cdp, sessionId)
    return {
      ok: failures.length === 0,
      failures,
      scenarios,
      screenshots,
      exceptions: allExceptions,
      viewport: VIEWPORT,
      finalSnapshot: lastSnapshot
        ? {
            headings: lastSnapshot.headings.slice(0, 4),
            activeNav: lastSnapshot.activeNav,
            overflow: lastSnapshot.overflow,
            songRowCount: lastSnapshot.songRows.length,
          }
        : null,
    }
  } finally {
    if (targetId) {
      try {
        await cdp?.send('Target.closeTarget', { targetId })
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
  if (args.selfTest) {
    const res = runSelfTest()
    process.exit(res.ok ? 0 : 1)
  }
  const started = Date.now()
  const writeReport = (report) => {
    if (args.jsonOut) {
      mkdirSync(path.dirname(args.jsonOut), { recursive: true })
      writeFileSync(args.jsonOut, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    }
  }
  const indexPath = path.join(args.dist, 'index.html')
  if (!existsSync(indexPath)) {
    const failures = [`未找到生产构建 ${indexPath}（dist 缺失或未构建）`]
    const report = {
      task: 'phase6-core-flow-probe',
      ok: false,
      failures,
      scenarios: [],
      screenshots: [],
      dist: args.dist,
      chrome: args.chrome || null,
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
    }
    writeReport(report)
    if (!args.quiet) {
      console.error(`❌ 主界面核心流程探针失败：${failures[0]}（${report.durationMs}ms）`)
      for (const failure of failures) console.error(`- ${failure}`)
    }
    process.exit(1)
  }
  const chromePath = findChrome(args.chrome)
  if (!chromePath) {
    console.error(
      '❌ 未找到 Chrome/Chromium/Edge 可执行文件；可用 --chrome <path> 或 CHROME_BIN 指定'
    )
    process.exit(2)
  }
  const lines = []
  const log = (line) => {
    lines.push(line)
    if (!args.quiet) console.log(line)
  }
  let result
  try {
    const probe = await runProbe({
      distDir: args.dist,
      chromePath,
      timeoutMs: args.timeoutMs,
      screenshotArg: args.screenshot,
      log,
    })
    result = {
      task: 'phase6-core-flow-probe',
      ...probe,
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      dist: args.dist,
      chrome: chromePath,
    }
  } catch (error) {
    result = {
      task: 'phase6-core-flow-probe',
      ok: false,
      failures: [`探针执行异常: ${error?.message || error}`],
      scenarios: [],
      screenshots: [],
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      dist: args.dist,
      chrome: chromePath,
    }
  }
  writeReport(result)
  if (args.jsonOut && !args.quiet) console.log(`JSON 结果：${args.jsonOut}`)
  if (args.screenshot && !args.quiet && result.screenshots?.length) {
    console.log(`截图（${result.screenshots.length} 张）：${result.screenshots.join(', ')}`)
  }
  if (!args.quiet) console.log(`耗时：${result.durationMs}ms`)
  if (result.ok) {
    if (!args.quiet)
      console.log(
        `✅ 主界面核心流程探针通过：${result.scenarios.length} 个场景（${result.durationMs}ms）`
      )
  } else {
    if (!args.quiet) {
      console.error(
        `❌ 主界面核心流程探针失败：${result.failures.length} 项失败（${result.durationMs}ms）`
      )
      for (const failure of result.failures) console.error(`- ${failure}`)
    }
  }
  process.exit(result.ok ? 0 : result.failures.some((f) => f.startsWith('探针执行异常')) ? 2 : 1)
}

const isDirectRun =
  !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectRun) {
  main().catch((error) => {
    console.error(`❌ 主界面核心流程探针异常：${error?.stack || error}`)
    process.exit(2)
  })
}
