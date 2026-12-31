#!/usr/bin/env node
/**
 * 歌词布局探针（第一阶段试点）
 *
 * 用无头 Chrome/Edge + 生产 dist/ + 最小 Tauri 桩打开内置样例歌，
 * 进入歌词并切到全屏沉浸歌词，检查歌词 1（光场）长英文行横向溢出，
 * 以及歌词 6（apple-css）当前行扫光遮罩底边是否给英文下伸笔画留出余量。
 * 本脚本不连接真实曲库、不播放/解码音频，只读 DOM 几何，不写生产源码。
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

const SAMPLE_SONG = {
  id: 'probe-song-1',
  title: 'Probe Overflow Song',
  artist: 'Probe Artist',
  album: 'Probe Album',
  duration: 240,
  path: '/probe/probe-overflow-song.mp3',
  created_at: '2026-01-01T00:00:00Z',
  file_mtime: 1767225600000,
  track_number: 1,
}

const SAMPLE_LYRICS = `[00:00.00]Don't ask why why why why why why why why
[00:05.00]yellow yogurt jumping quickly gave happy pandas jazzy rhythms
[00:10.00]Quietly enjoying extraordinary poetry while gazing joyfully upward
[00:15.00]Symphony of tiny daylight shadows playing gracefully across pages
[00:20.00]Pretty jasmine petals quietly dancing in the gentle evening breeze
[00:25.00]Every playful melody happily creates a lovely memory`

const KNOWN_OVERFLOW_LINE = "Don't ask why why why why why why why why"

function parseArgs(argv) {
  const args = {
    dist: path.join(REPO_ROOT, 'dist'),
    chrome: '',
    timeoutMs: 15000,
    style: 'classic',
    viewport: { width: 1600, height: 1000 },
    screenshot: '',
    jsonOut: '',
    quiet: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dist') args.dist = path.resolve(argv[++i] || '')
    else if (a === '--chrome') args.chrome = argv[++i] || ''
    else if (a === '--timeout-ms') args.timeoutMs = Number(argv[++i]) || 0
    else if (a === '--style') {
      const raw = String(argv[++i] || 'classic')
      args.style = raw === '1' ? 'classic' : raw === '6' ? 'apple-css' : raw
    } else if (a === '--viewport') {
      const m = String(argv[++i] || '').match(/^(\d+)x(\d+)$/i)
      if (!m) {
        console.error('--viewport 格式应为 宽x高，例如 1600x1000')
        process.exit(2)
      }
      args.viewport = { width: Number(m[1]), height: Number(m[2]) }
    } else if (a === '--screenshot') args.screenshot = path.resolve(argv[++i] || '')
    else if (a === '--json-out') args.jsonOut = path.resolve(argv[++i] || '')
    else if (a === '--quiet') args.quiet = true
    else if (a === '--help' || a === '-h') {
      console.log(
        'usage: node scripts/check-lyrics-layout.mjs [--dist <dir>] [--chrome <path>] [--timeout-ms <ms>] [--style classic|apple-css|1|6] [--viewport 1600x1000] [--screenshot <png>] [--json-out <json>] [--quiet]'
      )
      process.exit(0)
    } else {
      console.error(`未知参数: ${a}`)
      process.exit(2)
    }
  }
  return args
}

function buildLyricsStubSource() {
  return `(() => {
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
  const SAMPLE_SONG = ${JSON.stringify(SAMPLE_SONG)};
  const SAMPLE_LYRICS = ${JSON.stringify(SAMPLE_LYRICS)};
  const defaultData = (cmd) => {
    if (cmd === 'get_songs') return [SAMPLE_SONG];
    if (cmd === 'get_last_played_song') return SAMPLE_SONG;
    if (cmd === 'get_lyrics') return { type: 'embedded', content: SAMPLE_LYRICS, origin: 'embedded' };
    if (emptyArrayCmds.has(cmd)) return [];
    if (emptyObjectCmds.has(cmd)) return {};
    if (nullCmds.has(cmd)) return null;
    if (cmd === 'get_playback_settings') return { gapless: false, replay_gain_mode: 'off', output_device: null };
    if (cmd === 'get_system_settings') return { close_to_tray: false, autostart: false };
    if (cmd === 'get_primary_music_folder') return '';
    if (cmd === 'get_folder_watch_enabled') return false;
    if (cmd === 'get_cover_cache_stats') return { fileCount: 0, totalBytes: 0 };
    if (cmd === 'get_data_protection_status') return { backup_dir: '', auto_backup_enabled: false, keep_count: 0, backups: [], last_run_app_version: null, current_app_version: 'probe' };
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
      if (cmd === 'plugin:window|inner_size') return { width: window.innerWidth, height: window.innerHeight };
      if (cmd === 'plugin:window|outer_size') return { width: window.innerWidth, height: window.innerHeight };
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
}

async function waitForExpr(cdp, sessionId, expression, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await evaluate(cdp, sessionId, expression)) return
    await sleep(150)
  }
  throw new Error(message)
}

async function runProbe({ distDir, chromePath, timeoutMs, style, viewport, screenshot }) {
  const tmpRoot = mkdtempSync(path.join(tmpdir(), 'jlocal-lyrics-layout-'))
  const profileDir = path.join(tmpRoot, 'chrome-profile')
  mkdirSync(profileDir, { recursive: true })
  let server
  let chrome
  let cdp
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
        `--window-size=${viewport.width},${viewport.height}`,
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
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false },
      sessionId
    )
    await cdp.send(
      'Page.addScriptToEvaluateOnNewDocument',
      { source: buildLyricsStubSource() },
      sessionId
    )
    await cdp.send(
      'Page.addScriptToEvaluateOnNewDocument',
      {
        source: `(() => { try { localStorage.setItem('jlocal:lyrics-immersive-style', ${JSON.stringify(style)}); } catch {} })()`,
      },
      sessionId
    )
    // Page.navigate 的 CDP 响应受共享 CdpClient 的 10s 命令超时限制；启动慢时以 timeoutMs 内的 load event 为准，
    // 不让命令响应超时先误杀导航，超时后再汇总实际原因。
    const loadWaiter = cdp.waitForEvent('Page.loadEventFired', sessionId, timeoutMs)
    const navigationPromise = cdp.send('Page.navigate', { url }, sessionId).then(
      (result) => ({ result }),
      (error) => ({ error })
    )
    const loadEvent = await loadWaiter
    if (!loadEvent) {
      const navigation = await navigationPromise
      const detail = navigation.error
        ? `；Page.navigate: ${navigation.error.message}`
        : navigation.result?.errorText
          ? `；Page.navigate: ${navigation.result.errorText}`
          : ''
      throw new Error(`页面加载未在 ${timeoutMs}ms 内完成${detail}`)
    }
    void navigationPromise

    await waitForExpr(
      cdp,
      sessionId,
      `(() => {
        const root = document.getElementById('root');
        const lyricBtn = [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '').startsWith('打开歌词'));
        return !!root && root.childElementCount > 0 && !!document.querySelector('.sidebar-shell') && !!lyricBtn;
      })()`,
      timeoutMs,
      '应用未在超时内完成启动或未加载样例歌歌词按钮'
    )
    await sleep(500)
    await evaluate(
      cdp,
      sessionId,
      `(() => {
        const b = [...document.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') || '').startsWith('打开歌词'));
        if (b) b.click();
        return !!b;
      })()`
    )
    await waitForExpr(
      cdp,
      sessionId,
      `(() => document.querySelector('[data-lyrics-mode="normal"]')?.innerText?.includes(${JSON.stringify(KNOWN_OVERFLOW_LINE.slice(0, 18))}))()`,
      timeoutMs,
      '普通歌词页未在超时内显示样例歌词'
    )
    await sleep(800)
    await evaluate(
      cdp,
      sessionId,
      `(() => {
        const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === '全屏歌词');
        if (b) b.click();
        return !!b;
      })()`
    )
    try {
      await waitForExpr(
        cdp,
        sessionId,
        `(() => {
          const root = document.querySelector('[data-lyrics-mode="immersive"]');
          const pane = document.querySelector('[data-lyrics-pane]');
          return !!root && (!!pane || root.classList.contains('lyrics-apple-root')) && (document.querySelectorAll('.lyrics-p4-line, .lyrics-apple-line').length > 0);
        })()`,
        timeoutMs,
        '全屏沉浸歌词未在超时内渲染歌词行'
      )
    } catch (error) {
      const debug = await evaluate(
        cdp,
        sessionId,
        `(() => ({
          modes: [...document.querySelectorAll('[data-lyrics-mode]')].map((el) => ({
            mode: el.getAttribute('data-lyrics-mode'),
            style: el.getAttribute('data-lyrics-style'),
            cls: String(el.className).slice(0, 160),
          })),
          hasAppleRoot: !!document.querySelector('.lyrics-apple-root'),
          appleLineCount: document.querySelectorAll('.lyrics-apple-line').length,
          p4LineCount: document.querySelectorAll('.lyrics-p4-line').length,
          pane: document.querySelector('[data-lyrics-pane]')?.getAttribute('data-lyrics-pane') || null,
          bodyText: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 400),
        }))()`
      ).catch(() => null)
      throw new Error(`${error.message}；页面状态: ${JSON.stringify(debug)}`)
    }
    await sleep(1800)

    const layout = await evaluate(
      cdp,
      sessionId,
      `(() => {
        const root = document.querySelector('[data-lyrics-mode="immersive"]');
        const rootInfo = root ? {
          style: root.getAttribute('data-lyrics-style'),
          variant: root.getAttribute('data-lyrics-variant'),
        } : null;
        const pane = document.querySelector('[data-lyrics-pane]');
        const scroll = document.querySelector('[data-lyrics-scroll]');
        const round = (n) => Math.round(n * 10) / 10;
        const box = (el) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return [round(r.left), round(r.top), round(r.width), round(r.height)];
        };
        const lines = [...document.querySelectorAll('.lyrics-p4-line')].map((el, i) => {
          const inner = el.querySelector('.lyrics-p4-line-inner');
          const text = el.querySelector('.lyrics-p4-line-text');
          const cs = getComputedStyle(el);
          let textRangeRect = null;
          if (text && text.firstChild) {
            const range = document.createRange();
            range.selectNodeContents(text);
            const rr = range.getBoundingClientRect();
            textRangeRect = [round(rr.left), round(rr.right), round(rr.width), round(rr.height)];
          }
          return {
            index: el.getAttribute('data-line-index') ?? String(i),
            cls: String(el.className),
            text: (text?.textContent || '').slice(0, 120),
            fontSize: cs.fontSize,
            isCurrent: el.classList.contains('is-current'),
            rect: box(el),
            innerRect: box(inner),
            textRect: box(text),
            textRangeRect,
            elOverflow: [el.scrollWidth, el.clientWidth],
            innerOverflow: inner ? [inner.scrollWidth, inner.clientWidth] : null,
            overflowX: cs.overflowX,
            innerOverflowX: inner ? getComputedStyle(inner).overflowX : null,
          };
        });
        const appleLines = [...document.querySelectorAll('.lyrics-apple-line')].map((el, i) => {
          const main = el.querySelector('.lyrics-apple-line-main');
          const base = el.querySelector('.lyrics-apple-line-text-base');
          const sweep = el.querySelector('.lyrics-apple-line-text-sweep');
          const cs = getComputedStyle(el);
          const baseCs = base ? getComputedStyle(base) : null;
          const sweepCs = sweep ? getComputedStyle(sweep) : null;
          const glyphs = [...(sweep || base || el).querySelectorAll('.lyrics-apple-glyph')];
          const glyphRects = glyphs.map((g) => {
            const r = g.getBoundingClientRect();
            return [round(r.left), round(r.top), round(r.width), round(r.height)];
          });
          const glyphBottom = glyphRects.length ? Math.max(...glyphRects.map((r) => r[1] + r[3])) : null;
          const sweepRect = sweep ? sweep.getBoundingClientRect() : null;
          let maskBottom0 = null;
          const maskLayerHeights = [];
          if (sweepCs && sweepRect) {
            const maskSize = sweepCs.webkitMaskSize || sweepCs.maskSize || '';
            const maskPosition = sweepCs.webkitMaskPosition || sweepCs.maskPosition || '';
            const sizeLayers = maskSize.split(',').map((s) => s.trim()).filter(Boolean);
            const posLayers = maskPosition.split(',').map((s) => s.trim()).filter(Boolean);
            const toPx = (token, basis) => {
              if (!token) return null;
              const t = token.trim();
              if (t.endsWith('px')) return parseFloat(t);
              if (t.endsWith('%')) return (basis * parseFloat(t)) / 100;
              return null;
            };
            for (let i = 0; i < sizeLayers.length; i++) {
              const sizeParts = sizeLayers[i].split(/\\s+/);
              const hToken = sizeParts.length > 1 ? sizeParts[1] : sizeParts[0];
              const h = toPx(hToken, sweepRect.height);
              if (h == null) continue;
              maskLayerHeights.push(round(h));
              if (h <= 0.5) continue;
              const posParts = (posLayers[i] || '0px 0px').split(/\\s+/);
              const y = toPx(posParts.length > 1 ? posParts[1] : '0px', sweepRect.height) || 0;
              const bottom = sweepRect.top + y + h;
              maskBottom0 = maskBottom0 == null ? bottom : Math.max(maskBottom0, bottom);
            }
          }
          return {
            index: el.getAttribute('data-line-index') ?? el.getAttribute('data-apple-line-index') ?? String(i),
            cls: String(el.className),
            state: el.getAttribute('data-apple-line-state'),
            isActive: el.classList.contains('is-active'),
            text: (base?.textContent || '').slice(0, 120),
            fontSize: cs.fontSize,
            lineHeight: cs.lineHeight,
            rect: box(el),
            mainRect: box(main),
            baseRect: box(base),
            sweepRect: box(sweep),
            baseFont: baseCs ? { fontSize: baseCs.fontSize, lineHeight: baseCs.lineHeight, overflow: baseCs.overflow, padding: baseCs.padding } : null,
            sweepStyle: sweepCs
              ? {
                  position: sweepCs.position,
                  top: sweepCs.top,
                  bottom: sweepCs.bottom,
                  paddingTop: sweepCs.paddingTop,
                  paddingBottom: sweepCs.paddingBottom,
                  overflow: sweepCs.overflow,
                  lineHeight: sweepCs.lineHeight,
                  maskSize: sweepCs.webkitMaskSize || sweepCs.maskSize || '',
                  maskPosition: sweepCs.webkitMaskPosition || sweepCs.maskPosition || '',
                  sweepHeadroom: sweepCs.getPropertyValue('--apple-sweep-headroom').trim(),
                  sweepDescender: sweepCs.getPropertyValue('--apple-sweep-descender').trim(),
                  maskH0: sweepCs.getPropertyValue('--apple-mask-h0').trim(),
                }
              : null,
            baseOverflow: base ? [base.scrollWidth, base.clientWidth] : null,
            sweepOverflow: sweep ? [sweep.scrollWidth, sweep.clientWidth] : null,
            glyphCount: glyphs.length,
            glyphFirstRect: glyphRects[0] || null,
            glyphLastRect: glyphRects[glyphRects.length - 1] || null,
            glyphBottom,
            glyphBottomVsMainBottom: glyphBottom != null && main ? round(glyphBottom - main.getBoundingClientRect().bottom) : null,
            glyphBottomVsSweepBottom: glyphBottom != null && sweep ? round(glyphBottom - sweep.getBoundingClientRect().bottom) : null,
            maskLayerHeights,
            maskBottom0: maskBottom0 != null ? round(maskBottom0) : null,
            maskBottomVsGlyphBottom:
              maskBottom0 != null && glyphBottom != null ? round(maskBottom0 - glyphBottom) : null,
          };
        });
        return {
          root: rootInfo,
          viewport: [innerWidth, innerHeight],
          paneVariant: pane?.getAttribute('data-lyrics-pane') || null,
          scrollRect: box(scroll),
          lineCount: lines.length,
          lines,
          appleLineCount: appleLines.length,
          appleLines,
        };
      })()`
    )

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

    return { layout, exceptions }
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

export function evaluateLyricsOverflow(layout, requestedStyle = 'classic') {
  const failures = []
  const style = layout?.root?.style || ''
  if (requestedStyle === 'classic') {
    if (style !== 'lightfield') {
      failures.push(`未进入预期的歌词 1 光场样式（实际 data-lyrics-style="${style || '缺失'}"）`)
    }
    if (!layout?.lineCount) failures.push('未找到任何歌词行')
    const current = (layout?.lines || []).find((line) => line.isCurrent)
    if (!current) failures.push('未找到当前行 .lyrics-p4-line.is-current')
    const tolerancePx = 1
    for (const line of layout?.lines || []) {
      const elOverflow = line.elOverflow ? line.elOverflow[0] - line.elOverflow[1] : 0
      const innerOverflow = line.innerOverflow ? line.innerOverflow[0] - line.innerOverflow[1] : 0
      if (elOverflow > tolerancePx || innerOverflow > tolerancePx) {
        failures.push(
          `第 ${line.index} 行横向溢出：${JSON.stringify(line.text)}，` +
            `行盒 ${line.elOverflow?.[0]}/${line.elOverflow?.[1]}，` +
            `内层 ${line.innerOverflow?.[0]}/${line.innerOverflow?.[1]}，` +
            `溢出 ${Math.max(elOverflow, innerOverflow)}px`
        )
      }
    }
    return { ok: failures.length === 0, failures, currentLine: current || null }
  }

  // apple-css（歌词 6）
  if (style !== 'apple-css') {
    failures.push(
      `未进入预期的歌词 6 apple-css 样式（实际 data-lyrics-style="${style || '缺失'}"）`
    )
  }
  if (!layout?.appleLineCount) failures.push('未找到任何歌词 6 歌词行 .lyrics-apple-line')
  const active = (layout?.appleLines || []).find((line) => line.isActive)
  if (!active) failures.push('未找到歌词 6 当前行 .lyrics-apple-line.is-active')
  const tolerancePx = 1
  for (const line of layout?.appleLines || []) {
    const baseOverflow = line.baseOverflow ? line.baseOverflow[0] - line.baseOverflow[1] : 0
    const sweepOverflow = line.sweepOverflow ? line.sweepOverflow[0] - line.sweepOverflow[1] : 0
    if (baseOverflow > tolerancePx || sweepOverflow > tolerancePx) {
      failures.push(
        `第 ${line.index} 行横向溢出：${JSON.stringify(line.text)}，` +
          `底字 ${line.baseOverflow?.[0]}/${line.baseOverflow?.[1]}，` +
          `扫光 ${line.sweepOverflow?.[0]}/${line.sweepOverflow?.[1]}，` +
          `溢出 ${Math.max(baseOverflow, sweepOverflow)}px`
      )
    }
  }
  if (active) {
    if (active.maskBottomVsGlyphBottom == null) {
      failures.push('无法读取歌词 6 当前行扫光遮罩底边，无法判断下伸笔画是否被裁切')
    } else if (active.maskBottomVsGlyphBottom < tolerancePx) {
      failures.push(
        `歌词 6 当前行扫光遮罩底边余量不足：${JSON.stringify(active.text)}，` +
          `遮罩底边 ${active.maskBottom0}，字形底边 ${active.glyphBottom}，` +
          `余量 ${active.maskBottomVsGlyphBottom}px，可能裁切 y/g/j/p/q 下伸笔画`
      )
    }
  }
  return { ok: failures.length === 0, failures, currentLine: active || null }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const chromePath = findChrome(args.chrome)
  if (!chromePath) {
    console.error(
      '❌ 未找到 Chrome/Chromium/Edge 可执行文件；可用 --chrome <path> 或 CHROME_BIN 指定'
    )
    process.exit(2)
  }
  const indexPath = path.join(args.dist, 'index.html')
  if (!existsSync(indexPath)) {
    console.error(`❌ 未找到生产构建 ${indexPath}；请先执行 npm run build`)
    process.exit(2)
  }
  if (!['classic', 'apple-css'].includes(args.style)) {
    console.error(`❌ 当前试点仅支持 --style classic 或 --style apple-css，收到: ${args.style}`)
    process.exit(2)
  }

  const started = Date.now()
  let result
  try {
    const { layout, exceptions } = await runProbe({
      distDir: args.dist,
      chromePath,
      timeoutMs: args.timeoutMs,
      style: args.style,
      viewport: args.viewport,
      screenshot: args.screenshot,
    })
    const verdict = evaluateLyricsOverflow(layout, args.style)
    const failures = [...verdict.failures]
    if (exceptions.length) failures.unshift(`未捕获异常: ${exceptions.slice(0, 3).join(' | ')}`)
    result = {
      ok: failures.length === 0,
      failures,
      style: args.style,
      viewport: args.viewport,
      actualViewport: layout.viewport,
      durationMs: Date.now() - started,
      layout,
      screenshot: args.screenshot || null,
    }
  } catch (error) {
    result = {
      ok: false,
      failures: [`探针执行失败: ${error?.message || error}`],
      style: args.style,
      viewport: args.viewport,
      durationMs: Date.now() - started,
      layout: null,
    }
  }

  if (args.jsonOut) {
    mkdirSync(path.dirname(args.jsonOut), { recursive: true })
    writeFileSync(args.jsonOut, `${JSON.stringify(result, null, 2)}\n`, 'utf8')
  }
  if (!args.quiet) {
    if (result.ok) {
      const current =
        result.layout?.lines?.find((l) => l.isCurrent) ||
        result.layout?.appleLines?.find((l) => l.isActive)
      const extra =
        result.style === 'apple-css'
          ? current?.maskBottomVsGlyphBottom != null
            ? `，当前行「${current.text}」，扫光遮罩底边余量 ${current.maskBottomVsGlyphBottom}px`
            : ''
          : current
            ? `，当前行「${current.text}」${current.fontSize}，无横向溢出`
            : ''
      console.log(
        `✅ 歌词布局探针通过：style=${result.style} viewport=${result.actualViewport?.join('x') || `${args.viewport.width}x${args.viewport.height}`}` +
          `${extra}（${result.durationMs}ms）`
      )
    } else {
      console.error(`❌ 歌词布局探针失败：style=${args.style}（${result.durationMs}ms）`)
      for (const failure of result.failures) console.error(`- ${failure}`)
    }
  }
  process.exit(result.ok ? 0 : 1)
}

const isDirectRun =
  !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectRun) {
  main().catch((error) => {
    console.error(`❌ 歌词布局探针异常：${error?.stack || error}`)
    process.exit(2)
  })
}
