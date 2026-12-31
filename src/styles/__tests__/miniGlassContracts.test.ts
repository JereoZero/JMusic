// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { readSource } from '../../test/readSource'
import {
  STATIC_CONTRACT_ALLOWLIST,
  validateStaticContractAllowlist,
} from '../../test/staticContractAllowlist'

async function readWindowsGlassBlock(): Promise<string> {
  const css = await readSource('src/styles/background-theme.css')
  const start = css.indexOf('Windows 按钮玻璃观感校准')
  const end = css.indexOf('模糊背景切歌', start)
  expect(start).toBeGreaterThanOrEqual(0)
  expect(end).toBeGreaterThan(start)
  return css.slice(start, end)
}

async function readWindowsMiniQueueCssBlock(): Promise<string> {
  const css = await readSource('src/styles/base/base.css')
  const start = css.indexOf('html.platform-windows [data-mini-queue-panel]')
  expect(start).toBeGreaterThanOrEqual(0)
  const end = css.indexOf('/* mini 播放列表使用组件内自绘滚动条', start)
  expect(end).toBeGreaterThan(start)
  return css.slice(start, end)
}

describe('5号 小窗/Aura 液态玻璃与转场集中契约（node）', () => {
  beforeAll(() => {
    expect(validateStaticContractAllowlist(STATIC_CONTRACT_ALLOWLIST)).toEqual([])
  })

  describe('低性能 / 降低透明度下的液态玻璃背景降载', () => {
    it('关闭 .main-glass-tint 的全屏 backdrop blur，避免叠在已模糊底图上重复模糊', async () => {
      const css = await readSource('src/styles/background-theme.css')
      const match = css.match(
        /html\.low-performance\s+\.main-glass-tint[\s\S]*?\{\s*-webkit-backdrop-filter:\s*none;\s*backdrop-filter:\s*none;\s*\}/
      )
      expect(match).not.toBeNull()
    })

    it('低性能模式仍保留 .main-glass-art 的低半径模糊降级', async () => {
      const css = await readSource('src/styles/background-theme.css')
      expect(css).toMatch(
        /html\.low-performance\s+\.main-glass-art,\s*html\[data-window-inactive='true'\]\s+\.main-glass-art\s*\{\s*filter:\s*blur\(26px\)/
      )
    })

    it('低性能规则不再给悬停伪元素重新引入模糊（避免覆盖 Windows 的 backdrop-filter: none）', async () => {
      const css = await readSource('src/styles/performance.css')
      expect(css).not.toContain('.m3-state:hover::before')
      expect(css).not.toContain('.pb-btn:hover::before')
      // 搜索框仍保留低半径模糊降载
      expect(css).toContain('html.low-performance .main-bg-theme-shell .view-search-surface')
      expect(css).toContain('html.low-performance .main-bg-glass-shell .view-search-surface')
    })
  })

  describe('Windows Mini 右键弹窗视觉契约', () => {
    it('透明窗口由 CSS 自绘圆角面板，不启用会铺满整窗的 DWM Acrylic 或无效 backdrop-filter', async () => {
      const [css, miniPopupTs] = await Promise.all([
        readSource('src/styles/mini-popup.css'),
        readSource('src/utils/miniPopup.ts'),
      ])
      expect(css).not.toMatch(/-webkit-backdrop-filter:\s*blur\(/)
      expect(css).not.toMatch(/backdrop-filter:\s*blur\(/)
      expect(css).toContain('color-mix(in srgb, var(--primary-color) 14%, transparent)')
      expect(miniPopupTs).not.toContain('windowEffects')
      expect(miniPopupTs).not.toContain('Effect.Acrylic')
    })

    it('Rust 侧不再注册或执行弹窗整窗亚克力与 SetWindowRgn 命令', async () => {
      const [mainRs, windowHealthRs] = await Promise.all([
        readSource('src-tauri/src/main.rs'),
        readSource('src-tauri/src/window_health.rs'),
      ])
      expect(mainRs).not.toContain('set_mini_popup_glass_region')
      expect(windowHealthRs).not.toContain('set_mini_popup_glass_region')
      expect(windowHealthRs).not.toContain('set_windows_popup_glass_region')
    })
  })

  describe('Windows 按钮玻璃观感配置', () => {
    it('只作用于 Windows 的 main-bg-glass-shell，不修改 Mac 现有规则', async () => {
      const block = await readWindowsGlassBlock()
      expect(block).toContain('html.platform-windows.main-bg-glass-shell')
      expect(block).toContain('html.platform-windows .main-bg-glass-shell')
      // 新增段内不允许出现不带 platform-windows 限定的顶层玻璃壳选择器
      const selectorLines = block
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.endsWith(',') || line.endsWith('{'))
        .filter((line) => !line.startsWith('/*') && !line.startsWith('-'))
      expect(selectorLines.length).toBeGreaterThan(0)
      for (const line of selectorLines) {
        if (line.includes('main-bg-glass-shell')) {
          expect(line).toContain('html.platform-windows')
        }
      }
    })

    it('Windows 固定壳层不再重复 blur，并去掉整体压暗、降低填充不透明度', async () => {
      const block = await readWindowsGlassBlock()
      expect(block).toMatch(
        /html\.platform-windows\s+\.main-bg-glass-shell\[data-main-background-kind\]\s+\.sidebar-shell,\s*html\.platform-windows\s+\.main-bg-glass-shell\[data-main-background-kind\]\s+\[data-player-bar\]/
      )
      expect(block).toContain('backdrop-filter: saturate(190%) contrast(1.05) brightness(1.04);')
      expect(block).toContain(
        'background-color: color-mix(in srgb, var(--theme-surface-1, #111114) 34%, transparent) !important;'
      )
      expect(block).not.toContain('brightness(0.9)')
      expect(block).not.toContain('brightness(0.88)')
    })

    it('Windows 去掉悬停伪元素的嵌套模糊，并补齐高光与亮边', async () => {
      const block = await readWindowsGlassBlock()
      expect(block).toMatch(
        /html\.platform-windows\s+\.main-bg-glass-shell\s+\.m3-state:hover::before,\s*html\.platform-windows\s+\.main-bg-glass-shell\s+\.pb-btn:hover::before/
      )
      expect(block).toContain('backdrop-filter: none !important;')
      expect(block).toContain('inset 0 1px 0 rgba(255, 255, 255, 0.44)')
      expect(block).toContain('inset 0 0 0 1px rgba(255, 255, 255, 0.17)')
    })

    it('覆盖弹层、设置卡片、搜索框、正在播放与歌词顶部控制', async () => {
      const block = await readWindowsGlassBlock()
      expect(block).toContain('.theme-overlay')
      expect(block).toContain('.setting-card')
      expect(block).toContain('.view-search-surface')
      expect(block).toContain('.now-playing-button')
      expect(block).toContain('.lyrics-normal-top-controls')
      expect(block).toContain('.play-all-pill:not(:disabled)')
      expect(block).toContain('.pb-btn-play:not(:disabled)')
      expect(block).toContain(".sidebar-nav-item[aria-current='page']")
    })
  })

  describe('Aura Mini ↔ 全屏歌词转场契约', () => {
    it('AuraRoot 接入转场舞台、方向锚点、Mini 蓄力与落位类名，并保留降级静态幕布', async () => {
      const root = await readSource('src/aura/AuraRoot.tsx')
      expect(root).toContain("import AuraTransitionStage from './AuraTransitionStage'")
      expect(root).toContain('onExitMotion: handleExitMotion')
      expect(root).toMatch(/phase === 'mini-prelude' && 'aura-mini-launching'/)
      expect(root).toMatch(/phase === 'mini-reveal' && 'aura-mini-settling'/)
      expect(root).toContain('<AuraTransitionStage')
      expect(root).toContain('data-aura-transition-curtain')
      expect(root).toMatch(/shouldAnimateDetailMotion\(\)/)
      expect(root).toContain('coverDataUrl(startupCover)')
      expect(root).toContain('coverSrc={startupCoverSrc}')
    })

    it('袖卡落点读取歌词页真实封面几何（含暂停倾斜与弹性动画豁免）', async () => {
      const [stage, motion] = await Promise.all([
        readSource('src/aura/AuraTransitionStage.tsx'),
        readSource('src/utils/auraTransitionMotion.ts'),
      ])
      expect(stage).toContain('measureAuraLyricsCoverTarget')
      expect(stage).toContain('style={sleeve.style}')
      expect(motion).toContain('[data-lyrics-cover-art]')
      expect(motion).toContain('lg-cover-pop')
      expect(motion).toContain('borderTopLeftRadius')
    })

    it('LyricsView 的 Aura 退出直接交给外层编排，不再先内部淡出等待', async () => {
      const view = await readSource('src/views/LyricsView.tsx')
      expect(view).toMatch(
        /const handleClose = useCallback\(\(\) => \{[\s\S]*?if \(directExitToClose\) \{\s*onClose\(\)\s*return\s*\}[\s\S]*?if \(closingRef\.current\) return/
      )
    })

    it('animations.css 提供封面袖卡/幕布/弹性落位过渡与 reduced-motion、低性能降级', async () => {
      const css = await readSource('src/styles/base/animations.css')
      expect(css).toMatch(/@keyframes aura-mini-launch\s*\{/)
      expect(css).toMatch(
        /\.aura-mini-launching \[data-mini-player-root\]\s*\{[\s\S]*?animation:\s*aura-mini-launch 70ms cubic-bezier\(0\.4, 0, 0\.2, 1\) both;/
      )
      expect(css).toMatch(
        /\.aura-mini-settling \[data-mini-player-root\]\s*\{[\s\S]*?animation:\s*aura-mini-settle 300ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\) both;/
      )
      expect(css).toMatch(
        /\[data-aura-transition-stage\]\[data-aura-stage-phase='lyrics-veil'\] \[data-aura-stage-wash\]\s*\{[\s\S]*?transition:\s*opacity 170ms/
      )
      expect(css).toMatch(
        /\[data-aura-transition-stage\]\[data-aura-stage-phase='lyrics-reveal'\] \[data-aura-stage-sleeve\]\s*\{[\s\S]*?opacity 180ms/
      )
      expect(css).toMatch(
        /\[data-aura-transition-stage\]\[data-aura-stage-phase='mini-reveal'\] \[data-aura-stage-sleeve\]\s*\{[\s\S]*?opacity 160ms ease-out,[\s\S]*?transform 300ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\)/
      )
      expect(css).toMatch(
        /@media \(max-width: 260px\), \(max-height: 260px\)\s*\{\s*\[data-aura-transition-stage\]\[data-aura-stage-phase='shrinking'\] \[data-aura-stage-sleeve\]\s*\{[\s\S]*?left: 50% !important;[\s\S]*?width: 100vmin !important;[\s\S]*?border-radius: 18px !important;/
      )
      const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
      expect(reduced).toMatch(
        /\.aura-mini-launching \[data-mini-player-root\],[\s\S]*?animation:\s*none !important;/
      )
      expect(reduced).toMatch(
        /\[data-aura-transition-stage\] \[data-aura-stage-wash\],\s*\[data-aura-transition-stage\] \[data-aura-stage-sleeve\]\s*\{[\s\S]*?transition:\s*none !important;/
      )
      expect(css).toMatch(
        /html\.low-performance \.aura-mini-launching \[data-mini-player-root\],[\s\S]*?animation:\s*none !important;/
      )
    })
  })

  describe('小窗 ↔ 正常模式弹性交叉淡入强化（方向 C）', () => {
    it('React / Windows 路径与 macOS 原生采用同一 160/170ms 退场与 340ms 轻微过冲入场节奏', async () => {
      const css = await readSource('src/styles/base/animations.css')
      expect(css).toMatch(
        /\.mode-fade-out\s*\{\s*animation:\s*mode-fade-out 160ms cubic-bezier\(0, 0, 0\.58, 1\) both/
      )
      expect(css).toMatch(
        /\.mini-mode-enter\s*\{\s*animation:\s*mini-mode-enter 340ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\) both,\s*mini-mode-enter-fade 220ms cubic-bezier\(0, 0, 0\.58, 1\) 40ms both/
      )
      expect(css).toMatch(
        /@keyframes mini-mode-enter\s*\{[\s\S]*?translate3d\(0, 8px, 0\) scale\(0\.88\)/
      )
      expect(css).toMatch(
        /\.mini-mode-leave\s*\{\s*animation:\s*mini-mode-leave 180ms cubic-bezier\(0\.4, 0, 1, 1\) both,\s*mini-mode-leave-fade 140ms cubic-bezier\(0, 0, 0\.58, 1\) both/
      )
      expect(css).toMatch(
        /@keyframes mini-mode-leave\s*\{[\s\S]*?translate3d\(0, -6px, 0\) scale\(0\.94\)/
      )
      expect(css).toMatch(
        /\.mode-enter-normal\s*\{\s*animation:\s*normal-mode-enter 340ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\) both,\s*normal-mode-enter-fade 260ms cubic-bezier\(0, 0, 0\.58, 1\) both/
      )
      expect(css).toMatch(
        /@keyframes normal-mode-enter\s*\{[\s\S]*?translate3d\(var\(--mini-shift-x, 0px\), var\(--mini-shift-y, 8px\), 0\) scale\(0\.985\)/
      )
      expect(css).toMatch(
        /\.mode-enter-normal\s*\{[\s\S]*?transform-origin:\s*var\(--mini-origin-x, 50%\) var\(--mini-origin-y, 50%\)/
      )
    })

    it('macOS 原生 Mini 路径提供主窗内容退场 / 弹性归位类，且透明度交给原生窗口', async () => {
      const css = await readSource('src/styles/base/animations.css')
      expect(css).toMatch(
        /\.native-mini-shell-out\s*\{\s*animation:\s*native-mini-shell-out 160ms cubic-bezier\(0, 0, 0\.58, 1\) both/
      )
      expect(css).toMatch(
        /@keyframes native-mini-shell-out\s*\{[\s\S]*?translate3d\(0, -6px, 0\) scale\(0\.97\)/
      )
      expect(css).toMatch(
        /\.mode-enter-native\s*\{\s*animation:\s*native-normal-mode-enter 340ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\) backwards/
      )
      expect(css).toMatch(
        /@keyframes native-normal-mode-enter\s*\{[\s\S]*?translate3d\(var\(--mini-shift-x, 0px\), var\(--mini-shift-y, 8px\), 0\) scale\(0\.985\)/
      )
      expect(css).toMatch(
        /\.mode-enter-native\s*\{[\s\S]*?transform-origin:\s*var\(--mini-origin-x, 50%\) var\(--mini-origin-y, 50%\)/
      )
      // 原生路径不应在 root 上叠 opacity，避免与 NSWindow alpha 双重衰减
      const nativeShellBlock = css.slice(css.indexOf('.native-mini-shell-out {'))
      expect(nativeShellBlock).not.toMatch(/opacity/)
    })

    it('开启「减少动态效果」时禁用全部新动效类', async () => {
      const css = await readSource('src/styles/base/animations.css')
      const reducedStart = css.lastIndexOf('@media (prefers-reduced-motion: reduce)')
      expect(reducedStart).toBeGreaterThan(-1)
      const reduced = css.slice(reducedStart)
      for (const className of [
        '.mode-fade-out',
        '.mini-mode-enter',
        '.mini-mode-leave',
        '.mode-enter-normal',
        '.native-mini-shell-out',
        '.mode-enter-native',
      ]) {
        expect(reduced).toContain(className)
      }
      expect(reduced).toMatch(/animation:\s*none !important/)

      const style2 = await readSource('src/styles/lyrics/style2.css')
      expect(style2).toMatch(
        /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.native-mini-shell-out,\s*\.mode-enter-native,/
      )
    })

    it('前端延迟隐藏主窗口与 Rust / Swift 动效时长保持同一节奏', async () => {
      const [hook, transition, rust, mainRs, swift] = await Promise.all([
        readSource('src/hooks/useNativeMini.ts'),
        readSource('src/hooks/useMiniTransition.ts'),
        readSource('src-tauri/src/native_mini.rs'),
        readSource('src-tauri/src/main.rs'),
        readSource('src-tauri/native/macos/JlocalNativeMini.swift'),
      ])
      expect(hook).toMatch(/export const NATIVE_MINI_OUT_MS = 170/)
      expect(hook).toContain('native_mini_reveal_main')
      expect(transition).toMatch(/export const MINI_SWAP_MS = 170/)
      expect(rust).toMatch(/const MAIN_FADEOUT_SECS: f64 = 0\.16;/)
      expect(rust).toMatch(/const MAIN_REVEAL_SECS: f64 = 0\.26;/)
      expect(rust).toContain('animate_main_window_alpha(ptr, 0.0, MAIN_FADEOUT_SECS, "easeOut")')
      expect(rust).toContain('pub async fn native_mini_reveal_main')
      expect(rust).toContain('animate_main_window_alpha')
      expect(mainRs).toContain('native_mini::native_mini_reveal_main')
      expect(swift).toMatch(/kMiniEnterDuration: TimeInterval = 0\.34/)
      expect(swift).toMatch(/kMiniEnterStartScale: CGFloat = 0\.88/)
      expect(swift).toMatch(/kMiniEnterStartOffsetY: CGFloat = -8/)
      expect(swift).toMatch(/kMiniEnterFadeDelay: TimeInterval = 0\.04/)
      expect(swift).toMatch(/kMiniEnterFadeDuration: TimeInterval = 0\.22/)
      expect(swift).toMatch(/kMiniExitDuration: TimeInterval = 0\.18/)
      expect(swift).toMatch(/kMiniExitEndScale: CGFloat = 0\.94/)
      expect(swift).toMatch(/kMiniExitFadeDuration: TimeInterval = 0\.14/)
      expect(swift).toContain('x1: 0.34, y1: 1.56, x2: 0.64, y2: 1.0')
      expect(swift).toContain('fadeCurve: MiniMotionCurve? = nil')
      expect(swift).toContain('var totalDuration: TimeInterval')
      expect(swift).toContain('accessibilityDisplayShouldReduceMotion')
      expect(swift).toContain('invalidateShadow()')
    })

    it('Mini 退出时把两端屏幕坐标交给前端做方向性展开锚点', async () => {
      const [swift, rust] = await Promise.all([
        readSource('src-tauri/native/macos/JlocalNativeMini.swift'),
        readSource('src-tauri/src/native_mini.rs'),
      ])
      expect(swift).toContain('"miniFrame"')
      expect(swift).toContain('sendAction(\n            "exit"')
      expect(rust).toContain('static MAIN_FRAME: Mutex<Option<NSRect>>')
      expect(rust).toContain('"mainFrame"')
      expect(rust).toContain('fn frame_json(frame: NSRect)')
    })
  })

  describe('Windows Mini 控制键与歌词 6 / Mac 原生 Mini 配方契约', () => {
    it('玻璃图标单层投影加强对比，控制键保留薄白回退并叠加液态玻璃折射分支', async () => {
      const [css, lyricsCss] = await Promise.all([
        readSource('src/styles/base/base.css'),
        readSource('src/styles/lyrics/apple-css.css'),
      ])
      expect(css).toContain('[data-mini-hover-layer] .mini-control-icon-glass {')
      expect(css).toContain('filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.42));')
      expect(css).toContain('[data-mini-hover-layer] .mini-control-icon {')
      expect(css).toContain('filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.38));')
      // 旧的双层黑影不得回流；薄白玻璃 token 保留给歌词 6 播控与不支持折射滤镜时的回退
      expect(css).not.toContain('drop-shadow(0 1px 5px rgba(0, 0, 0, 0.38))')
      expect(css).toContain('--jlocal-glass-surface-bg: rgba(255, 255, 255, 0.14);')
      expect(css).toContain('--jlocal-glass-surface-border: rgba(255, 255, 255, 0.16);')
      expect(css).toContain('--jlocal-glass-surface-filter: blur(18px) saturate(150%);')
      expect(css).toContain('--jlocal-glass-surface-hover-bg: rgba(255, 255, 255, 0.22);')
      expect(css).toContain('--jlocal-glass-surface-hover-border: rgba(255, 255, 255, 0.26);')

      expect(css).toContain('[data-mini-player-root] .mini-glass-btn {')
      expect(css).toContain('border: 1px solid var(--jlocal-glass-surface-border);')
      expect(css).toContain('background: var(--jlocal-glass-surface-bg);')
      expect(css).toContain('-webkit-backdrop-filter: var(--jlocal-glass-surface-filter);')
      expect(css).toContain('backdrop-filter: var(--jlocal-glass-surface-filter);')
      expect(css).toContain('box-shadow: var(--jlocal-glass-surface-shadow);')
      expect(css).toContain('[data-mini-player-root] .mini-glass-btn:hover {')
      expect(css).toContain('background: var(--jlocal-glass-surface-hover-bg);')
      expect(css).toContain('border-color: var(--jlocal-glass-surface-hover-border);')

      // Windows 小窗液态玻璃（重做）：仅 Windows 有封面时启用按钮内封面副本折射，
      // 不再走 backdrop-filter: url()（WebView2 的 backdrop 路径不渲染 feImage 位移图）。
      expect(css).toContain(
        'html.platform-windows [data-mini-player-root] .mini-glass-btn-refract {'
      )
      expect(css).toContain('backdrop-filter: none;')
      expect(css).toContain('scale: 1 !important;')
      expect(css).not.toContain('@supports (backdrop-filter: url(#jlocal-mini-lens-46))')
      expect(css).toContain(
        'html.platform-windows [data-mini-player-root] .mini-glass-btn-refract::before,'
      )
      expect(css).toContain('html.platform-windows [data-mini-player-root] .mini-glass-copy {')
      expect(css).toContain(
        'filter: blur(0.95px) saturate(1.28) brightness(1.03) url(#jlocal-mini-lens-36);'
      )
      expect(css).toContain(
        'filter: blur(0.95px) saturate(1.28) brightness(1.03) url(#jlocal-mini-lens-38);'
      )
      expect(css).toContain(
        'filter: blur(0.95px) saturate(1.28) brightness(1.03) url(#jlocal-mini-lens-46);'
      )
      expect(css).toContain('clip-path: circle(23px at 50% 50%);')
      // 中间渐变层：0.74px 模糊 + 宽羽化遮罩，把 0.95px 内芯平滑接到 0.16px 通透外圈
      expect(css).toContain('.mini-glass-copy-mid.mini-glass-copy-36 {')
      expect(css).toContain('.mini-glass-copy-mid.mini-glass-copy-38 {')
      expect(css).toContain('.mini-glass-copy-mid.mini-glass-copy-46 {')
      expect(css, 'mid 36 filter').toContain(
        'filter: blur(0.74px) saturate(1.23) brightness(1.035) url(#jlocal-mini-lens-36);'
      )
      expect(css).toContain(
        'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 3px, #000 11px);'
      )
      expect(css).toContain(
        'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 3.2px, #000 11.5px);'
      )
      expect(css).toContain(
        'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 4px, #000 14px);'
      )
      // 外圈折射环：0.16px 低模糊 + 不提亮，只保留轻微增饱和，让边缘通透无雾感；羽化仍提前到 6.5/7/8px 与中间层交叠
      expect(css, 'rim 36 filter').toContain(
        'filter: blur(0.16px) saturate(1.06) brightness(1) url(#jlocal-mini-lens-36);'
      )
      expect(css).toContain(
        'filter: blur(0.16px) saturate(1.06) brightness(1) url(#jlocal-mini-lens-38);'
      )
      expect(css).toContain(
        'filter: blur(0.16px) saturate(1.06) brightness(1) url(#jlocal-mini-lens-46);'
      )
      expect(css).toContain('.mini-glass-copy-rim.mini-glass-copy-36 {')
      expect(css).toContain('.mini-glass-copy-rim.mini-glass-copy-38 {')
      expect(css).toContain('.mini-glass-copy-rim.mini-glass-copy-46 {')
      expect(css).toContain(
        'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 6.5px, #000 14.5px);'
      )
      expect(css).toContain(
        'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 7px, #000 15.2px);'
      )
      expect(css).toContain(
        'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 8px, #000 18.2px);'
      )
      expect(css).toContain('html.platform-windows [data-mini-player-root] .mini-glass-highlight {')
      expect(css).toContain('58% 34% at 36% 0%,')
      expect(css).toContain('rgba(255, 255, 255, 0.13) 0%,')
      expect(css).not.toContain('rgba(255, 255, 255, 0.22) 0%,')
      expect(css).toContain('inset 0 -1px 2px rgba(255, 255, 255, 0.045),')
      expect(css).not.toContain('inset 0 0 0 1px rgba(255, 255, 255, 0.2),')
      // 边缘高光改成左上定向弧光：只保留外沿环形遮罩，不再用整圈 inset 白线
      expect(css).toContain(
        'html.platform-windows [data-mini-player-root] .mini-glass-highlight::before {'
      )
      expect(css).toContain('from 215deg at 50% 50%,')
      expect(css).toContain('transparent calc(100% - 2.2px),')
      expect(css).toContain('#000 calc(100% - 0.6px)')
      expect(css).toContain(
        'html.platform-windows [data-mini-player-root] .mini-glass-btn-refract:hover .mini-glass-highlight {'
      )
      // 歌词 6 播放/退出键继续消费薄白玻璃 token，不跟着小窗控制键透明化/折射
      expect(lyricsCss).toContain('border: 1px solid var(--jlocal-glass-surface-border);')
      expect(lyricsCss).toContain('background: var(--jlocal-glass-surface-bg);')
      expect(lyricsCss).toContain('backdrop-filter: var(--jlocal-glass-surface-filter);')
    })

    it('Windows 小窗整窗外沿只留 0.5px 克制薄玻璃边，隐藏旧白圈且不做透明/高光带', async () => {
      const css = await readSource('src/styles/base/base.css')
      const outlineBlock =
        css.match(
          /html\.platform-windows \[data-mini-player-root\] \[data-mini-album-outline\] \{[\s\S]*?\n\}/
        )?.[0] ?? ''
      expect(outlineBlock).toContain('opacity: 0;')
      expect(css).toContain(
        '[data-mini-player-root] [data-mini-window-edge] {\n  display: none;\n}'
      )
      const edgeBlock =
        css.match(
          /html\.platform-windows \[data-mini-player-root\] \[data-mini-window-edge\] \{[\s\S]*?\n\}/
        )?.[0] ?? ''
      expect(edgeBlock).toContain('display: block;')
      expect(edgeBlock).toContain('border-radius: 18px;')
      expect(edgeBlock).toContain('inset 0 0 0 0.5px rgba(0, 0, 0, 0.18),')
      expect(edgeBlock).toContain('inset 0.5px 0.5px 0.65px rgba(255, 255, 255, 0.08),')
      expect(edgeBlock).not.toContain('backdrop-filter')
      const edgeBefore =
        css.match(
          /html\.platform-windows \[data-mini-player-root\] \[data-mini-window-edge\]::before \{[\s\S]*?\n\}/
        )?.[0] ?? ''
      expect(edgeBefore).toContain('padding: 0.5px;')
      expect(edgeBefore).toContain('from 215deg at 50% 50%,')
      expect(edgeBefore).toContain('rgba(255, 255, 255, 0) 84deg,')
      expect(edgeBefore).toContain('rgba(255, 255, 255, 0.18) 98deg,')
      expect(edgeBefore).toContain('rgba(255, 255, 255, 0) 114deg,')
      expect(edgeBefore).toContain('mask-composite: exclude;')
      const highlightAlphas = [...edgeBefore.matchAll(/rgba\(255, 255, 255, ([\d.]+)\)/g)].map(
        (m) => Number(m[1])
      )
      expect(Math.max(...highlightAlphas)).toBeLessThanOrEqual(0.18)
    })

    it('Windows 喜欢心形按点击方向播填满 / 排空动效，减少动态偏好下禁用', async () => {
      const css = await readSource('src/styles/base/base.css')
      expect(css).toContain('@keyframes mini-heart-fill-up')
      expect(css).toContain('@keyframes mini-heart-fill-down')
      expect(css).toContain('@keyframes mini-heart-bloom')
      expect(css).toContain('clip-path: inset(100% 0 0 0);')
      expect(css).toContain('clip-path: inset(0 0 0 0);')
      expect(css).toContain(
        'animation: mini-heart-fill-up 300ms cubic-bezier(0.22, 1, 0.36, 1) both;'
      )
      expect(css).toContain(
        'animation: mini-heart-fill-down 200ms cubic-bezier(0.4, 0, 0.6, 1) both;'
      )
      expect(css).toContain(
        'animation: mini-heart-bloom 300ms cubic-bezier(0.22, 1, 0.36, 1) both;'
      )
      expect(css).toContain("[data-mini-heart][data-mini-heart-anim='like']")
      expect(css).toContain("[data-mini-heart][data-mini-heart-anim='unlike']")
      expect(css).toContain('[data-mini-player-root] [data-mini-heart],')
    })

    it('上一首/下一首均为裸双三角，模式与喜欢改用玻璃圆，旧的暗色圆与上一首玻璃圆已移除', async () => {
      const css = await readSource('src/styles/base/base.css')
      // 模式/喜欢复用与播放/退出相同的 .mini-glass-btn 亮玻璃圆
      expect(css).not.toContain('[data-mini-player-root] .mini-aux-btn {')
      expect(css).not.toContain('background: rgba(0, 0, 0, 0.16);')
      // 上一首不再叠常驻玻璃圆：跳过键统一透明底
      expect(css).not.toContain('[data-mini-player-root] .mini-skip-btn.mini-glass-btn {')
      expect(css).toContain('[data-mini-player-root] .mini-skip-btn {')
      expect(css).toContain('background: transparent;')
      expect(css).toContain('color: rgba(255, 255, 255, 0.84);')

      // 跳过滚动从 22px 硬裁切改为 30px 渐隐窗（左右各 4px 羽化 + 26px 行程），避免边缘竖线
      expect(css).toContain('width: 30px;')
      expect(css).toContain('margin: 0 -4px;')
      expect(css).toContain(
        '-webkit-mask-image: linear-gradient(90deg, transparent 0, #000 4px, #000 26px, transparent 30px);'
      )
      expect(css).toContain(
        'mask-image: linear-gradient(90deg, transparent 0, #000 4px, #000 26px, transparent 30px);'
      )
      expect(css).toContain('translateX(26px)')
      expect(css).toContain('translateX(-26px)')
      expect(css).not.toContain('translateX(115%)')
      expect(css).not.toContain('translateX(-115%)')
    })

    it('上一首 / 下一首点击按方向滚动，播放与退出复用歌词 6 的形变和 Q 弹', async () => {
      const css = await readSource('src/styles/base/base.css')
      expect(css).toContain('@keyframes mini-skip-next-out-a')
      expect(css).toContain('@keyframes mini-skip-next-out-b')
      expect(css).toContain('@keyframes mini-skip-next-in-a')
      expect(css).toContain('@keyframes mini-skip-next-in-b')
      expect(css).toContain('@keyframes mini-skip-prev-out-a')
      expect(css).toContain('@keyframes mini-skip-prev-in-b')
      expect(css).toContain(
        'animation: mini-skip-next-out-a 360ms cubic-bezier(0.32, 0.72, 0, 1) both;'
      )
      expect(css).toContain(
        'animation: mini-skip-prev-in-b 360ms cubic-bezier(0.32, 0.72, 0, 1) both;'
      )

      expect(css).toContain('[data-mini-player-root] .mini-play-glyph {')
      expect(css).toContain('clip-path 320ms cubic-bezier(0.32, 0.72, 0, 1),')
      expect(css).toContain(
        "[data-mini-player-root] [data-mini-control='pause'][data-playing='false'] .mini-play-glyph::before {"
      )
      expect(css).toContain(
        "[data-mini-player-root] [data-mini-control='pause'][data-playing='false'] .mini-play-glyph::after {"
      )
      expect(css).toContain('transform: translateX(-0.975px) scaleX(1.5333);')
      expect(css).toContain('transform: translateX(6.025px) scaleX(1.3333);')
      expect(css).toContain('@keyframes mini-play-bounce {')
      expect(css).toContain(
        'animation: mini-play-bounce 420ms cubic-bezier(0.3, 0.7, 0.4, 1) both;'
      )
      // 玻璃键按压触感：按下 90ms 快速压缩，松手 280ms 弹簧回正（含轻微过冲）
      expect(css).toContain('transition: transform 280ms cubic-bezier(0.34, 1.32, 0.64, 1);')
      expect(css).toContain(
        'html.platform-windows [data-mini-player-root] .mini-glass-btn-refract:not(:disabled):active {'
      )
      expect(css).toContain('transition-duration: 90ms;')
      expect(css).toContain('--mini-glass-press-scale: 0.95;')
      expect(css).toContain('--mini-glass-press-scale: 0.94;')
      expect(css).not.toContain('@keyframes mini-aux-pop')
    })

    it('控制键悬停缩放不被局部 transition 覆盖，Windows 玻璃键统一按下压缩 / 松手回弹', async () => {
      const [css, utilities] = await Promise.all([
        readSource('src/styles/base/base.css'),
        readSource('src/styles/base/utilities.css'),
      ])

      // 基础玻璃圆/裸图标块不得再写 transition 简写，否则会以更高特异性覆盖 .dock-hover-scale 的 scale 过渡
      const glassBlock =
        css.match(/\[data-mini-player-root\] \.mini-glass-btn \{[\s\S]*?\n\}/)?.[0] ?? ''
      expect(glassBlock).not.toContain('transition:')
      const skipBlock =
        css.match(/\[data-mini-player-root\] \.mini-skip-btn \{[\s\S]*?\n\}/)?.[0] ?? ''
      expect(skipBlock).not.toContain('transition:')

      // 不带 dock-hover-scale 的返回键保留独立过渡；带缩放的键由全局工具类提供 scale 过渡
      expect(css).toContain('[data-mini-player-root] .mini-glass-btn:not(.dock-hover-scale) {')
      expect(css).toContain('[data-mini-player-root] .mini-skip-btn:not(.dock-hover-scale) {')
      expect(utilities).toContain('scale var(--dock-leave-duration) var(--dock-leave-ease),')

      // 悬停缩放键常驻合成层，避免 WebView2 在 scale 过渡结束时撤层重栅格化导致图标亚像素跳变
      expect(css).toContain('[data-mini-player-root] [data-mini-control].dock-hover-scale {')
      expect(css).toContain('will-change: transform;')
      const dockScaleBlock =
        utilities.match(/\.dock-hover-scale,\s*\n\.dock-hover-group-scale \{[\s\S]*?\n\}/)?.[0] ??
        ''
      expect(dockScaleBlock).not.toContain('will-change:')

      // Windows 折射玻璃键：悬停不缩放，按下时整键快速压缩、高光同步变暗，松手弹簧回正
      expect(css).toContain('scale: 1 !important;')
      expect(css).toContain('transform: scale(1);')
      expect(css).toContain("[data-mini-control='pause'] {")
      expect(css).toContain('transform: scale(var(--mini-glass-press-scale));')
      expect(css).toContain('transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);')
      expect(css).toContain(
        '.mini-glass-btn-refract:not(:disabled):active\n  .mini-glass-highlight {'
      )
      expect(css).toContain('filter: brightness(0.94);')
      expect(css).not.toContain('@keyframes mini-aux-pop')

      // 减少动态效果时关闭玻璃键压缩与回弹位移
      expect(css).toContain('[data-mini-player-root] .mini-glass-btn-refract,')
      expect(css).toContain('[data-mini-player-root] .mini-glass-btn-refract:active {')
      expect(css).toContain('transform: none !important;')
    })

    it('完整标题提示使用亮玻璃面板，所有平台标题投影统一保留', async () => {
      const css = await readSource('src/styles/base/base.css')
      expect(css).toContain('[data-mini-full-title-tip].mini-glass-panel {')
      expect(css).toContain('background: rgba(30, 30, 36, 0.3);')
      expect(css).toContain('[data-mini-full-title-tip] p {')
      expect(css).toContain('[data-mini-player-root] [data-mini-title-area] {')
      expect(css).not.toContain(
        'html.platform-windows [data-mini-player-root] [data-mini-title-area] {'
      )
      expect(css).toContain('text-shadow:')
    })

    it('Mini 窗口缩放只在右下角拖动时写入全局斜向缩放光标', async () => {
      const css = await readSource('src/styles/base/base.css')
      expect(css).not.toContain("html[data-mini-resize-cursor='e'],")
      expect(css).not.toContain('cursor: ew-resize !important;')
      expect(css).toContain("html[data-mini-resize-cursor='se'],")
      expect(css).toContain('cursor: nwse-resize !important;')
    })

    it('队列卡片与标题提示具备与 Mac 原生 Mini 对齐的淡入节奏', async () => {
      const css = await readSource('src/styles/base/base.css')
      expect(css).toContain('@keyframes mini-queue-panel-in')
      expect(css).toContain('@keyframes mini-hint-fade-in')
      expect(css).toContain('animation: mini-queue-panel-in 200ms ease-out')
      expect(css).toContain('animation: mini-hint-fade-in 160ms ease-out')
    })
  })

  describe('Windows Mini 队列卡片视觉契约', () => {
    it('使用自包含近实色深色卡片，不再用整窗 DWM 亚克力或无效的 backdrop-filter', async () => {
      const block = await readWindowsMiniQueueCssBlock()
      // 卡片表面是干净的中性近实色深底 + 轻微顶部高光；透明 WebView2 中半透明底会透出桌面文字
      expect(block).toContain('rgb(17, 17, 21) !important')
      expect(block).not.toMatch(/rgba\(14,\s*14,\s*17,\s*0\.86\)/)
      expect(block).toContain('rgba(255, 255, 255, 0.055)')
      expect(block).toContain('inset 0 1px 0 rgba(255, 255, 255, 0.08)')
      expect(block).not.toContain('radial-gradient')
      expect(block).not.toContain('color-mix(in srgb, var(--primary-color) 14%, transparent)')
      // 透明 WebView2 中 backdrop-filter 采样不到桌面，且整窗亚克力会把两卡片粘成一块
      expect(block).toContain('backdrop-filter: none !important;')
      expect(block).not.toMatch(/backdrop-filter:\s*blur\(/)
    })

    it('Windows 原生侧不再注册或开启队列整窗亚克力命令', async () => {
      const [mainRs, windowHealthRs] = await Promise.all([
        readSource('src-tauri/src/main.rs'),
        readSource('src-tauri/src/window_health.rs'),
      ])
      expect(mainRs).not.toContain('set_windows_mini_queue_blur')
      expect(windowHealthRs).not.toContain('set_windows_mini_queue_blur')
      expect(windowHealthRs).not.toContain('DWMSBT_TRANSIENTWINDOW')
      expect(windowHealthRs).toContain('ensure_windows_mini_system_backdrop_disabled')
    })
  })

  describe('macOS 交通灯胶囊表面主题对齐', () => {
    it('渐变 / 模糊主题下与侧栏共用半透明主题表面和模糊', async () => {
      const css = await readSource('src/styles/background-theme.css')
      const match = css.match(/\.main-bg-theme-shell\s+\[data-mac-traffic-pill\]\s*\{[\s\S]*?\}/)
      const block = match?.[0]
      expect(block).toContain(
        'background-color: color-mix(in srgb, var(--theme-surface-1, #111114) 52%, transparent) !important;'
      )
      expect(block).toContain('backdrop-filter: blur(24px) saturate(130%);')
    })

    it('液态玻璃质感开启时与侧栏共用染色层和更深的模糊', async () => {
      const css = await readSource('src/styles/background-theme.css')
      const block = css.match(
        /\.main-bg-glass-shell\s+\[data-mac-traffic-pill\]\s*\{[\s\S]*?\}/
      )?.[0]
      expect(block).toContain(
        'background-color: color-mix(in srgb, var(--theme-surface-1, #111114) 50%, transparent) !important;'
      )
      expect(block).toContain('backdrop-filter: blur(22px) saturate(136%) brightness(0.98);')
      expect(block).toContain('var(--primary-color) 8%')
    })
  })

  describe('Windows Mini 控制键 CSS 配方', () => {
    it('模式键玻璃圆 CSS 保留，旧伪元素选择器与辅助按钮样式已清理', async () => {
      const [utilities, base] = await Promise.all([
        readSource('src/styles/base/utilities.css'),
        readSource('src/styles/base/base.css'),
      ])
      expect(utilities).not.toContain('.play-mode-btn.pb-btn::before')
      expect(utilities).not.toContain('.mini-mode-btn.m3-state::before')
      expect(base).toContain('.mini-glass-btn')
      expect(base).toContain('--jlocal-glass-surface-bg: rgba(255, 255, 255, 0.14)')
      expect(base).toContain('--jlocal-glass-surface-filter: blur(18px) saturate(150%)')
      expect(base).toContain('background: var(--jlocal-glass-surface-bg)')
      expect(base).not.toContain('.mini-aux-btn')
      expect(base).toContain(
        'mask-image: linear-gradient(90deg, transparent 0, #000 4px, #000 26px, transparent 30px)'
      )
      expect(base).toContain('@keyframes mini-skip-next-out-a')
      expect(base).toContain('@keyframes mini-play-bounce')
      expect(base).toContain('transition: transform 280ms cubic-bezier(0.34, 1.32, 0.64, 1);')
      expect(base).toContain(
        'html.platform-windows [data-mini-player-root] .mini-glass-btn-refract:not(:disabled):active {'
      )
    })
  })
})
