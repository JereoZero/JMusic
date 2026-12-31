// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { readSource } from '../../test/readSource'
import {
  STATIC_CONTRACT_ALLOWLIST,
  validateStaticContractAllowlist,
} from '../../test/staticContractAllowlist'
import { AGENT_SKILL_TEXT } from '../../config/agentSkill'
import { IS_PRO_EDITION } from '../../config/edition'
import { buildLibraryPromptItems } from '../../config/libraryPrompts'

function reducedMotionFromFirstBlock(css: string): string {
  return css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
}

describe('歌词静态样式契约（3号第二批集中收口，node）', () => {
  beforeAll(() => {
    expect(validateStaticContractAllowlist(STATIC_CONTRACT_ALLOWLIST)).toEqual([])
  })

  describe('沉浸歌词顶部控件避让与 11 / 12 视觉分叉', () => {
    it('样式 1 左上角模式胶囊的定位规则位于标准版也加载的 common.css，而非仅 Pro 的 style4.css', async () => {
      const [common, style4, indexCss] = await Promise.all([
        readSource('src/styles/lyrics/common.css'),
        readSource('src/styles/lyrics/style4.css'),
        readSource('src/styles/index.css'),
      ])

      expect(indexCss).toContain("@import './lyrics/common.css';")
      expect(common).toMatch(/\.lyrics-classic-badge\s*\{[^}]*top:\s*52px;/)
      expect(style4).not.toContain('.lyrics-classic-badge')
    })

    it('Windows 样式 2 退出胶囊收进歌词玻璃框右上角，玻璃框顶部上移到原退出胶囊所在的 56px', async () => {
      const [base, component] = await Promise.all([
        readSource('src/styles/base/base.css'),
        readSource('src/components/player/LyricsWindowsImmersive.tsx'),
      ])
      const controls = base.slice(
        base.indexOf('html.platform-windows .lyrics-immersive-top-controls')
      )
      const block = controls.slice(0, controls.indexOf('}') + 1)
      expect(block).toContain('top: 56px;')
      expect(block).toContain('right: 36px;')
      expect(block).toContain('.lyrics-flat-top-controls')
      expect(base).toMatch(
        /html\.platform-windows\s+\.lyrics-immersive-top-controls\.lyrics-fx-top-controls\s*\{[^}]*top:\s*72px;[^}]*right:\s*36px;/
      )
      expect(base).toMatch(
        /html\.platform-windows\s+\[data-lyrics-style='flat-fx'\]\s+\.lyrics-fx-pane-slot\s*\{[^}]*padding-top:\s*44px;/
      )
      expect(component).toContain("isFx && 'lyrics-fx-pane-slot'")
    })

    it('11 / 12 视觉分叉：硬圆角面板与歌词高亮只作用于 11，11 退出键默认无材质仅悬停出现圆底', async () => {
      const common = await readSource('src/styles/lyrics/common.css')
      expect(common).toContain("[data-lyrics-style='lightfield'] .lyrics-immersive-panel {")
      expect(common).not.toMatch(
        /:is\(\[data-lyrics-style='lightfield'\], \[data-lyrics-style='vinyl'\]\)\s*\.lyrics-immersive-panel\s*\{/
      )
      expect(common).toMatch(
        /\[data-lyrics-style='lightfield'\]\s+\.lg-lyric-capsule\s*\{[^}]*border-radius:\s*8px;/
      )
      expect(common).toMatch(
        /\[data-lyrics-style='lightfield'\]\s+\.lyrics-immersive-exit\s*\{[^}]*background:\s*transparent;[^}]*\}/
      )
      expect(common).toMatch(
        /\[data-lyrics-style='lightfield'\]\s+\.lyrics-immersive-exit:hover,[^{]*\{[^}]*border-color:\s*rgba\(255,\s*255,\s*255,\s*0\.24\);/
      )
    })
  })

  describe('Apple 6/7 歌词 CSS 视觉与动效契约', () => {
    it('播放/暂停字形、Bounce 与封面跟动动画存在，且降低动态效果时禁用', async () => {
      const css = await readSource('src/styles/lyrics/apple-css.css')
      expect(css).toContain('.lyrics-apple-play-glyph::before')
      expect(css).toContain("data-playing='false'] .lyrics-apple-play-glyph::before")
      // 等边圆角播放三角：左右两片叠压 1.6px 并由左片覆盖接缝，斜边在接缝处对齐
      expect(css).toMatch(/\.lyrics-apple-play-glyph \{[\s\S]*?width: 28px;[\s\S]*?height: 28px;/)
      expect(css).toContain('translateX(-0.975px) scaleX(1.5333)')
      expect(css).toContain('translateX(6.025px) scaleX(1.3333)')
      expect(css).toContain('83.4% 45.7%')
      expect(css).toContain('.lyrics-apple-play-glyph::after {')
      // 不再单独提升两片为合成层：悬停放大时分离光栅化会在三角中缝留下抗锯齿细缝
      expect(css).not.toContain('will-change: transform, clip-path')
      expect(css).toMatch(
        /data-playing='false'\] \.lyrics-apple-play-glyph::before \{[^}]*z-index: 1;/
      )
      expect(css).toContain('@keyframes lyrics-apple-play-bounce-a')
      expect(css).toContain('@keyframes lyrics-apple-play-bounce-b')
      expect(css).toContain(".lyrics-apple-root[data-play-flash='a'] .lyrics-apple-play-glyph")
      // 专辑封面不再走多段过冲 keyframes，改为单次阻尼弹簧 linear() + 独立 scale 悬停过渡；
      // 点击封面不再叠加 :active 缩放，避免松手回弹与播放/暂停弹簧打架
      expect(css).not.toContain('@keyframes lyrics-apple-cover-')
      expect(css).toContain('--apple-cover-spring: linear(')
      expect(css).toContain('transform 540ms var(--apple-cover-spring)')
      expect(css).toMatch(/\.lyrics-apple-cover:hover \{[^}]*scale: 1\.012;/)
      expect(css).not.toMatch(/\.lyrics-apple-cover:active\s*\{/)
      expect(css).not.toMatch(/\.lyrics-apple-cover:active[^{]*\{[^}]*scale:/)
      // 暂停态常驻缩小到 0.86，播放态回到 1
      expect(css).toMatch(
        /\.lyrics-apple-root\[data-lyrics-playing='false'\] \.lyrics-apple-cover \{[^}]*transform: scale\(0\.86\);/
      )
      expect(css).toMatch(
        /\.lyrics-apple-root\[data-lyrics-playing='true'\] \.lyrics-apple-cover \{[^}]*transform: scale\(1\);/
      )
      const reduced = reducedMotionFromFirstBlock(css)
      expect(reduced).toContain('.lyrics-apple-cover,')
    })

    it('模式键 / 心形键与底部四个小按钮点击后有轻量微弹反馈，并在减少动态效果时关闭', async () => {
      const css = await readSource('src/styles/lyrics/apple-css.css')
      expect(css).toContain('.lyrics-apple-transport-aux[data-apple-pop]')
      expect(css).toContain('@keyframes lyrics-apple-aux-pop')
      expect(css).toContain('.lyrics-apple-utility button[data-apple-pop]')
      expect(css).toContain('@keyframes lyrics-apple-utility-pop')
      // 右上角退出键与心形键共用 260ms aux-pop（外圈随点击回弹），内部图标再叠加播放键 420ms Bounce
      expect(css).toContain('.lyrics-apple-root .lyrics-apple-exit[data-apple-pop] {')
      expect(css).toContain('.lyrics-apple-root .lyrics-apple-exit[data-apple-pop] svg')
      expect(css).toContain(
        'animation: lyrics-apple-aux-pop 260ms cubic-bezier(0.22, 1, 0.36, 1) both;'
      )
      expect(css).toContain('animation: lyrics-apple-play-bounce-a 420ms')
      const reduced = reducedMotionFromFirstBlock(css)
      expect(reduced).toContain('.lyrics-apple-root .lyrics-apple-exit[data-apple-pop],')
      expect(reduced).toContain('.lyrics-apple-root .lyrics-apple-exit[data-apple-pop] svg')
      expect(reduced).toContain('.lyrics-apple-transport-aux[data-apple-pop]')
      expect(reduced).toContain('.lyrics-apple-utility button[data-apple-pop]')
    })

    it('播放/模式/切歌/退出键基础规则不覆盖全局 Dock 过渡（组件挂 Dock 类由 DOM 行为用例覆盖）', async () => {
      const css = await readSource('src/styles/lyrics/apple-css.css')
      for (const selector of [
        '.lyrics-apple-transport-aux {',
        '.lyrics-apple-skip {',
        '.lyrics-apple-play {',
        '.lyrics-apple-root .lyrics-apple-exit {',
      ]) {
        const start = css.indexOf(selector)
        expect(start, `${selector} 缺少基础规则`).toBeGreaterThanOrEqual(0)
        const block = css.slice(start, css.indexOf('}', start))
        // 组件自身的 transition 简写若不含 scale，会覆盖 .dock-hover-scale 的 260/560ms 缩放过渡
        expect(block, `${selector} 不得覆盖 Dock 的 scale 过渡`).not.toContain('transition:')
      }
    })

    it('切歌时歌词先完全淡出再淡入，避免半透状态下硬切与滚动跳位', async () => {
      const css = await readSource('src/styles/lyrics/apple-css.css')
      expect(css).toMatch(
        /\.lyrics-apple-right\.is-swapping \.lyrics-apple-content \{[^}]*opacity: 0;/
      )
      expect(css).toMatch(
        /\.lyrics-apple-content \{[\s\S]*?transition: opacity 340ms cubic-bezier\(0\.22, 1, 0\.36, 1\);/
      )
    })

    it('切歌背景以整幕场景交叉淡化，封面 / wash / 色团不再原地硬切', async () => {
      const css = await readSource('src/styles/lyrics/apple-css.css')
      expect(css).toContain('.lyrics-apple-backdrop-scene {')
      expect(css).toContain('.lyrics-apple-backdrop-scene.is-entering {')
      expect(css).toContain('@keyframes lyrics-apple-backdrop-scene-in')
      expect(css).toMatch(
        /\.lyrics-apple-backdrop-scene\.is-entering \{[^}]*animation: lyrics-apple-backdrop-scene-in 1000ms/
      )
      expect(css).toMatch(
        /\.lyrics-apple-root \{[\s\S]*?transition: background-color 1000ms var\(--apple-smooth-ease\);/
      )
      // 背景封面改为预模糊小图放大，不再对整屏使用 CSS blur（WebView2 分块光栅化会产生拼接缝）
      expect(css).not.toContain('filter: blur(150px)')
      // 色团改用径向透明遮罩，不再使用大面积 blur + screen 混合（快速切歌时会产生分块撕裂）
      const blobBlock = (css.match(/\.lyrics-apple-backdrop-blob \{([^}]*)\}/)?.[1] ?? '').replace(
        /\/\*[\s\S]*?\*\//g,
        ''
      )
      expect(blobBlock).not.toContain('filter: blur')
      expect(blobBlock).not.toContain('mix-blend-mode')
      expect(blobBlock).toContain('mask-image: radial-gradient(')
      // 封面交叉淡化与背景共用 smoothstep，520ms 内完成并早于 CrossfadeImage 的 540ms 清理定时器
      expect(css).toMatch(
        /\.lyrics-apple-cover \.crossfade-image-enter \{[^}]*animation: crossfade-image-enter 520ms var\(--apple-smooth-ease\) both;/
      )
    })

    it('进度条与右侧歌词重绘隔离，6 号扫光不再使用昂贵的 drop-shadow filter', async () => {
      const css = await readSource('src/styles/lyrics/apple-css.css')
      expect(css).toContain('contain: layout style;')
      expect(css).toContain('transform: translateZ(0);')
      expect(css).not.toContain('filter: drop-shadow')
      expect(css).toContain('will-change: -webkit-mask-image, mask-image;')
    })

    it('6 号逐字动效以字脚为缩放锚点，扫光羽化 0.88em 封顶，行按压有缩放反馈', async () => {
      const css = await readSource('src/styles/lyrics/apple-css.css')
      expect(css).toMatch(
        /\.lyrics-apple-line-text \.lyrics-apple-token \{[\s\S]*?transform-origin: 50% 100%;/
      )
      expect(css).toContain('min(4.5%, 0.44em)')
      expect(css).toMatch(
        /\.lyrics-apple-line:active,[\s\S]*?\.lyrics-apple-line:not\(\.is-active\):hover:active \{[\s\S]*?scale: 0\.976;/
      )
      expect(css).toContain('var(--apple-sweep-0, -4.5%)')
      // 折行时按视觉行分层扫光，后续行默认关闭，避免上下两行同时被揭开
      expect(css).toContain('var(--apple-mask-row0, 1)')
      expect(css).toContain('var(--apple-mask-row1, 0)')
      expect(css).toContain('mask-composite: add;')
      // 遮罩层不能带 text-shadow（会被行矩形 mask 硬裁成直边背景板），且顶部留出抬升余量避免字顶被裁
      expect(css).toContain('--apple-sweep-headroom: 0.4em;')
      expect(css).not.toContain('0 0 14px rgba(255, 255, 255, 0.12)')
      expect(css).toMatch(
        /\.lyrics-apple-line-text-sweep \{[\s\S]*?padding-top: var\(--apple-sweep-headroom\);[\s\S]*?text-shadow: none;/
      )
    })

    it('6 号扫光层为英文下伸笔画预留底部余量，g/j/p/q/y 字脚不被行盒遮罩裁切', async () => {
      const css = await readSource('src/styles/lyrics/apple-css.css')
      expect(css).toContain('--apple-sweep-descender: 0.2em;')
      expect(css).toMatch(
        /\.lyrics-apple-line-text-sweep \{[\s\S]*?bottom: calc\(-1 \* var\(--apple-sweep-descender\)\);[\s\S]*?padding-bottom: var\(--apple-sweep-descender\);/
      )
      expect(css).toMatch(
        /-webkit-mask-size:\s*calc\(100%\)\s+calc\(var\(--apple-mask-h0, 100%\) \+ var\(--apple-sweep-headroom\) \+ var\(--apple-sweep-descender\)\),\s*100% calc\(var\(--apple-mask-h1, 0px\) \+ var\(--apple-sweep-descender\)\),/
      )
      expect(css).toMatch(
        /mask-size:\s*100%\s+calc\(var\(--apple-mask-h0, 100%\) \+ var\(--apple-sweep-headroom\) \+ var\(--apple-sweep-descender\)\),\s*100% calc\(var\(--apple-mask-h1, 0px\) \+ var\(--apple-sweep-descender\)\),/
      )
    })

    it('功能文案同步：样式 6 双版可用，样式 7 仍为 Pro 专属', () => {
      const promptText = buildLibraryPromptItems()
        .map((item) => `${item.title}\n${item.description}\n${item.prompt}`)
        .join('\n')
      expect(promptText).toContain('普通版保留全屏歌词样式 1–3 与 6')
      expect(promptText).not.toContain('Apple 原生歌词样式 6–7')
      expect(AGENT_SKILL_TEXT).toContain(IS_PRO_EDITION ? '1 / 2 / 3 / 4 / 6 / 7' : '1 / 2 / 3 / 6')
      if (IS_PRO_EDITION) {
        expect(promptText).toContain('Apple 原生歌词样式 7')
      }
    })

    it('字号控件容器不带 hit-expand，双三角图标与 5 键播控位于 6/7 共用舞台', async () => {
      const [view, css] = await Promise.all([
        readSource('src/views/LyricsView.tsx'),
        readSource('src/styles/lyrics/apple-css.css'),
      ])
      expect(view).not.toContain('lyrics-apple-font-control hit-expand')
      expect(css).toContain('.lyrics-apple-transport-aux')
      expect(css).toContain('.lyrics-apple-skip-icon')
      // 下一首向右滚、上一首向左滚，a/b 交替强制重播
      expect(css).toContain('@keyframes lyrics-apple-skip-next-out-a')
      expect(css).toContain('@keyframes lyrics-apple-skip-next-in-a')
      expect(css).toContain('@keyframes lyrics-apple-skip-prev-out-a')
      expect(css).toContain('@keyframes lyrics-apple-skip-prev-in-a')
      expect(css).toContain("data-skip-direction='next'")
      expect(css).toContain("data-skip-direction='prev'")
      expect(css).toContain(".lyrics-apple-skip[data-skip-flash='a'][data-skip-direction='next']")
      expect(css).toContain(".lyrics-apple-skip[data-skip-flash='a'][data-skip-direction='prev']")
      expect(css).not.toContain('.lyrics-apple-root[data-skip-flash=')
    })
  })

  describe('Apple 6/7 号样式 6 变体与 7 号 token CSS 规则', () => {
    it('CSS 背景行倾斜、纯白扫光档取消逐字形变与减少动态效果降级规则存在', async () => {
      const [css, tokenCss] = await Promise.all([
        readSource('src/styles/lyrics/apple-css.css'),
        readSource('src/styles/lyrics/apple-token.css'),
      ])
      expect(css).toContain("data-apple-css-variant='6-1-1'")
      expect(css).toContain('skewX(-8.5deg)')
      expect(css).toContain("data-apple-css-variant='6-1-2'")
      expect(css).toContain('perspective(900px) rotateX(24deg)')
      expect(css).toContain("data-apple-css-variant='6-2-clean'")
      expect(css).toContain("data-apple-css-variant='6-1-2b6'")
      expect(css).toContain('rotateX(6.8deg)')
      expect(css).toContain('--apple-sweep-angle: 114deg')
      expect(css).toContain('--apple-mask-feather: min(3.5%, 0.34em)')
      expect(css).toContain('calc(var(--apple-mask-row0, 1) * 0.86)')
      expect(tokenCss).toContain('.lyrics-apple-token-line-71-sweep')
      expect(tokenCss).toContain('--apple-token-sweep')
      expect(tokenCss).toContain('.lyrics-apple-token-line-72')
      expect(tokenCss).toContain('var(--apple-token-progress, 0)')
    })
  })
})
