// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { readSource } from '../../test/readSource'
import {
  STATIC_CONTRACT_ALLOWLIST,
  validateStaticContractAllowlist,
} from '../../test/staticContractAllowlist'

const TEST_FILE = 'src/styles/__tests__/componentStyleContracts.test.ts'
const CONTRACT_SOURCES = new Set(
  STATIC_CONTRACT_ALLOWLIST.find((entry) => entry.testFile === TEST_FILE)?.sources ?? []
)

const sourceCache = new Map<string, Promise<string>>()

function read(relativePath: string): Promise<string> {
  if (!CONTRACT_SOURCES.has(relativePath)) {
    throw new Error(`静态契约读取了未登记的生产文件: ${relativePath}`)
  }
  let pending = sourceCache.get(relativePath)
  if (!pending) {
    pending = readSource(relativePath)
    sourceCache.set(relativePath, pending)
  }
  return pending
}

function reducedMotionTail(css: string): string {
  return css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
}

/**
 * 1号第三阶段：把组件/样式测试中无法由 jsdom 布局验证的 CSS 数值、
 * 动画时序与少量无 DOM 覆盖的接线锚点集中为 node 契约；对应行为断言仍留在组件测试。
 */
describe('组件与样式集中静态契约（node）', () => {
  beforeAll(() => {
    expect(validateStaticContractAllowlist(STATIC_CONTRACT_ALLOWLIST)).toEqual([])
  })

  describe('详情页顶栏对齐', () => {
    it('Mac 上详情顶栏与主顶栏右边距同为 16px，Windows 同为 6px', async () => {
      const css = await read('src/styles/base/base.css')
      expect(css).toMatch(
        /\.view-header\.window-controls-safe\s*\{\s*padding-right:\s*16px !important;/
      )
      expect(css).toMatch(
        /\.view-subheader\.window-controls-safe\s*\{\s*padding-right:\s*16px !important;/
      )
      expect(css).toMatch(
        /html\.platform-windows \.view-header\.window-controls-safe\s*\{\s*padding-right:\s*6px !important;/
      )
      expect(css).toMatch(
        /html\.platform-windows \.view-subheader\.window-controls-safe\s*\{\s*padding-right:\s*6px !important;/
      )
    })
  })

  describe('「正在播放」定位高亮', () => {
    it('定位高亮不绘制硬描边框，只保留柔和背景呼吸', async () => {
      const css = await read('src/styles/base/animations.css')
      const start = css.indexOf('@keyframes song-locate-pulse-a')
      const end = css.indexOf('.song-locate-pulse {', start)
      const keyframes = css.slice(start, end)
      expect(keyframes.length).toBeGreaterThan(0)
      expect(keyframes).not.toContain('box-shadow')
      expect(keyframes).toContain('background-color')
      expect(keyframes).toContain('song-locate-pulse-b')
    })
  })

  describe('PlayAllButton 悬停 / 按压 / 闪光与玻璃模式', () => {
    it('悬停、按压与闪光动画只缩放独立背景层，按钮本体与文字不参与 transform', async () => {
      const css = await read('src/styles/base/utilities.css')
      expect(css).toMatch(
        /\.play-all-pill:hover:not\(:disabled\) \.play-all-pill-bg\s*\{[^}]*transform:\s*scale\(1\.045\);/
      )
      expect(css).toMatch(
        /\.play-all-pill:active:not\(:disabled\) \.play-all-pill-bg\s*\{[^}]*transform:\s*scale\(0\.96\);/
      )
      expect(css).toMatch(
        /\.play-all-pill\.is-flash-a \.play-all-pill-bg,[\s\S]*?animation:\s*play-all-pill-pop-a/
      )
      expect(css).not.toMatch(/\.play-all-pill:hover:not\(:disabled\)\s*\{/)
      expect(css).not.toMatch(/\.play-all-pill:active:not\(:disabled\)\s*\{/)
      expect(css).not.toMatch(
        /\.play-all-pill\.is-flash-a,\s*\n\.play-all-pill\.is-flash-b\s*\{\s*\n\s*animation:/
      )
    })

    it('玻璃模式只在可用态给播放全部胶囊补主题色背景，禁用态与普通模式保持透明（#S4-17）', async () => {
      const css = await read('src/styles/background-theme.css')
      expect(css).toMatch(/\.main-bg-glass-shell \.play-all-pill:not\(:disabled\)/)
      expect(css).not.toMatch(/\.main-bg-glass-shell \.play-all-pill\s*,/)
      expect(css).not.toMatch(/\.main-bg-glass-shell \.play-all-pill\s*\{/)
    })
  })

  describe('侧栏与底栏专辑底色过渡', () => {
    it('侧栏宽度收起过渡与 320ms 背景色通道由 sidebar.css 统一管理', async () => {
      const sidebarCss = await read('src/styles/sidebar.css')
      expect(sidebarCss).toContain(
        'width var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
      )
      expect(sidebarCss).toContain('background-color 320ms cubic-bezier(0.33, 0, 0.67, 1)')
    })
  })

  describe('PlaybackControls 与共享按钮圆底', () => {
    it('播放模式按钮沿用共享 pb-btn 悬停 / 按压圆底，不额外屏蔽也不会铺常驻圆底', async () => {
      const css = await read('src/styles/base/utilities.css')
      expect(css).not.toContain('.play-mode-btn.pb-btn::before')
      expect(css).not.toContain('.mini-mode-btn.m3-state::before')
      expect(css).toMatch(
        /\.pb-btn:hover::before\s*\{[^}]*opacity:\s*0\.12;[^}]*transform:\s*scale\(1\.16\);/
      )
      expect(css).toMatch(
        /\.pb-btn:active::before\s*\{[^}]*opacity:\s*0\.22;[^}]*transform:\s*scale\(1\.06\);/
      )
    })
  })

  describe('侧栏主题色 Logo 遮罩接线', () => {
    it('侧栏使用 useThemedLogoMask 遮罩，并以 var(--primary-color) 同步主题色', async () => {
      const sidebar = await read('src/components/Sidebar.tsx')
      expect(sidebar).toContain('useThemedLogoMask(logoFollowTheme)')
      expect(sidebar).toContain("backgroundColor: 'var(--primary-color)'")
      expect(sidebar).not.toContain('useThemedLogoSrc')
    })
  })

  describe('专辑 / 歌手 / 歌单列表 ↔ 二级详情动效契约', () => {
    it('列表淡出 / 返回淡入与详情方向性入场使用统一节奏', async () => {
      const css = await read('src/styles/base/animations.css')
      expect(css).toMatch(
        /\.detail-grid-stage\s*\{[\s\S]*?transition:\s*opacity 220ms var\(--md-ease-gravity\)/
      )
      expect(css).toMatch(
        /\.detail-grid-stage\.detail-grid-covered\s*\{[\s\S]*?opacity:\s*0;[\s\S]*?visibility:\s*hidden;[\s\S]*?opacity 130ms cubic-bezier\(0\.4, 0, 1, 1\),\s*visibility 0s linear 140ms/
      )
      expect(css).toMatch(
        /@keyframes detail-grid-return\s*\{[\s\S]*?opacity:\s*0\.55;[\s\S]*?translate3d\(0, 6px, 0\)/
      )
      expect(css).toMatch(
        /\.detail-grid-stage\.detail-grid-returning\s*\{\s*animation:\s*detail-grid-return 220ms var\(--md-ease-gravity\) backwards/
      )
      expect(css).toMatch(
        /@keyframes detail-pane-in\s*\{[\s\S]*?translate3d\(var\(--detail-enter-from-x, -18px\), 0, 0\)\s*scale\(var\(--detail-enter-scale, 1\)\)/
      )
      expect(css).toMatch(
        /\.detail-pane-enter\s*\{\s*animation:\s*detail-pane-in var\(--detail-enter-duration, 300ms\)\s*var\(--detail-enter-easing, var\(--md-ease-gravity\)\) backwards/
      )
    })

    it('共享封面覆盖层只动合成层属性，并保留减少动态效果与低性能降级', async () => {
      const css = await read('src/styles/base/animations.css')
      expect(css).toMatch(
        /\.detail-cover-morph\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?pointer-events:\s*none;[\s\S]*?transform-origin:\s*top left;[\s\S]*?contain:\s*layout style paint;/
      )
      expect(css).toMatch(/\.motion-cover-hidden\s*\{\s*opacity:\s*0 !important;/)
      expect(css).toMatch(
        /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.detail-pane-enter,\s*\.detail-grid-stage\.detail-grid-returning\s*\{\s*animation:\s*none !important;/
      )
      expect(css).toMatch(
        /html\.low-performance \.detail-grid-stage\s*\{[\s\S]*?transition:\s*opacity 120ms linear/
      )
      expect(css).toMatch(
        /html\.low-performance \.detail-pane-enter\s*\{\s*animation:\s*none !important;/
      )
    })
  })

  describe('右键菜单 / 歌单浮层统一退场动效契约', () => {
    it('退场保持 150ms 收束淡出，并禁止关闭中的浮层继续命中', async () => {
      const animations = await read('src/styles/base/animations.css')
      expect(animations).toMatch(/@keyframes overlay-pop-out\s*\{[\s\S]*?opacity:\s*0;/)
      expect(animations).toMatch(
        /\.animate-menu-in\[data-state='closing'\],\s*\.animate-card-in\[data-state='closing'\]\s*\{[\s\S]*?animation:\s*overlay-pop-out 150ms cubic-bezier\(0\.4, 0, 1, 1\) both;[\s\S]*?pointer-events:\s*none;/
      )
    })

    it('全局搜索与歌曲属性弹窗共用遮罩淡入淡出与面板上浮收束规则', async () => {
      const animations = await read('src/styles/base/animations.css')
      expect(animations).toMatch(
        /\.overlay-dialog-scrim-in\s*\{\s*animation:\s*overlay-scrim-in 180ms ease-out backwards;/
      )
      expect(animations).toMatch(
        /\.overlay-dialog-in\s*\{\s*animation:\s*overlay-dialog-in 300ms var\(--md-ease-gravity\) backwards;/
      )
      expect(animations).toMatch(
        /\.overlay-dialog-scrim-in\[data-state='closing'\]\s*\{[\s\S]*?animation:\s*overlay-scrim-out 150ms cubic-bezier\(0\.4, 0, 1, 1\) both;[\s\S]*?pointer-events:\s*none;/
      )
      expect(animations).toMatch(
        /\.overlay-dialog-scrim-in\[data-state='closing'\] \.overlay-dialog-in\s*\{[\s\S]*?animation:\s*overlay-dialog-sink 150ms cubic-bezier\(0\.4, 0, 1, 1\) both;/
      )
    })

    it('队列更多菜单、歌词菜单、主题色取色器与 Aura 兜底菜单统一接入退场 presence', async () => {
      const [queueMore, lyricsFont, themeColor, auraMenu] = await Promise.all([
        read('src/components/player/QueueMoreMenu.tsx'),
        read('src/components/player/LyricsFontMenu.tsx'),
        read('src/components/settings/ThemeColorSection.tsx'),
        read('src/aura/mini/AuraSongContextMenu.tsx'),
      ])
      expect(queueMore).toContain('useOverlayPresence(open ? true : null)')
      expect(queueMore).toContain("data-state={leaving ? 'closing' : 'open'}")
      expect(queueMore).toContain('animate-menu-in')

      expect(lyricsFont).toContain('useOverlayPresence(menu)')
      expect(lyricsFont).toContain("data-state={leaving ? 'closing' : 'open'}")
      expect(lyricsFont).toContain('visibleMenu.x')

      expect(themeColor).toContain('useOverlayPresence(freePickerOpen ? true : null)')
      expect(themeColor).toContain('useOverlayPresence(customPickerOpen ? true : null)')
      expect(themeColor).toContain("data-state={freePickerPresence.leaving ? 'closing' : 'open'}")
      expect(themeColor).toContain("data-state={customPickerPresence.leaving ? 'closing' : 'open'}")

      expect(auraMenu).toContain('useOverlayPresence(activeMenu)')
      expect(auraMenu).toContain('leaving={leaving}')
    })
  })

  describe('分段控件 / 设置页签滑动指示器动效契约', () => {
    it('指示器用 280ms 重力缓动移动与改变宽度，低性能与减少动态效果时关闭过渡', async () => {
      const [utilities, performanceCss] = await Promise.all([
        read('src/styles/base/utilities.css'),
        read('src/styles/performance.css'),
      ])
      expect(utilities).toMatch(/\.sliding-tab-indicator\s*\{[\s\S]*?position:\s*absolute;/)
      expect(utilities).toMatch(
        /\.sliding-tab-indicator\[data-ready='true'\][\s\S]*?transform 280ms var\(--md-ease-gravity-snap\)[\s\S]*?width 280ms var\(--md-ease-gravity-snap\)/
      )
      expect(utilities).toMatch(
        /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.sliding-tab-indicator\s*\{[\s\S]*?transition:\s*none !important;/
      )
      expect(performanceCss).toMatch(
        /html\.low-performance \.sliding-tab-indicator\s*\{[\s\S]*?transition:\s*none !important;/
      )
    })
  })

  describe('歌曲列表多选反馈动效契约', () => {
    it('勾选标记弹入，正在播放 / 选中行底色平滑过渡', async () => {
      const css = await read('src/styles/base/animations.css')
      expect(css).toMatch(/@keyframes song-select-pop\s*\{/)
      expect(css).toMatch(
        /\.song-select-check\s*\{[\s\S]*?animation:\s*song-select-pop 220ms var\(--md-ease-gravity-snap\) backwards;/
      )
      expect(css).toMatch(
        /\.song-item\.m3-state\s*\{[\s\S]*?background-color 200ms var\(--md-ease-gravity\)/
      )
    })

    it('批量工具条退场收拢高度并淡出，减少动态效果与低性能模式关闭过渡', async () => {
      const css = await read('src/styles/base/animations.css')
      expect(css).toMatch(
        /\.song-selection-toolbar-wrap\s*\{[\s\S]*?grid-template-rows:\s*1fr;[\s\S]*?transition:[\s\S]*?grid-template-rows 170ms var\(--md-ease-gravity-snap\),[\s\S]*?opacity 140ms ease-out;/
      )
      expect(css).toMatch(
        /\.song-selection-toolbar-wrap\[data-state='closing'\]\s*\{[\s\S]*?grid-template-rows:\s*0fr;[\s\S]*?opacity:\s*0;[\s\S]*?pointer-events:\s*none;/
      )
      expect(css).toMatch(
        /\.song-selection-toolbar-wrap\[data-state='closing'\] \.song-selection-toolbar-inner\s*\{[\s\S]*?transform:\s*translateY\(-6px\);/
      )

      const reduced = reducedMotionTail(css)
      expect(reduced).toMatch(/\.song-select-check,[\s\S]*?animation:\s*none !important;/)
      expect(reduced).toMatch(
        /\.song-item\.m3-state,\s*\.song-selection-toolbar-wrap,\s*\.song-selection-toolbar-inner\s*\{[\s\S]*?transition:\s*none !important;/
      )
      expect(css).toMatch(
        /html\.low-performance \.song-select-check\s*\{[\s\S]*?animation:\s*none;/
      )
      expect(css).toMatch(
        /html\.low-performance \.song-item\.m3-state,[\s\S]*?html\.low-performance \.song-selection-toolbar-inner\s*\{[\s\S]*?transition:\s*none;/
      )
    })

    it('歌曲行悬停操作按钮补 opacity 过渡，且保留原状态过渡与降级', async () => {
      const css = await read('src/styles/base/animations.css')
      expect(css).toMatch(
        /\.song-item button\.m3-state\.song-row-action-fade\s*\{[\s\S]*?background-color 200ms var\(--md-ease-gravity\)[\s\S]*?transform 280ms var\(--md-ease-gravity-snap\),[\s\S]*?opacity 160ms var\(--md-ease-gravity\);/
      )
      const reduced = reducedMotionTail(css)
      expect(reduced).toMatch(
        /\.song-item button\.m3-state\.song-row-action-fade\s*\{[\s\S]*?transition:\s*none !important;/
      )
      expect(css).toMatch(
        /html\.low-performance \.song-item button\.m3-state\.song-row-action-fade\s*\{[\s\S]*?transition:\s*none;/
      )
    })
  })
})
