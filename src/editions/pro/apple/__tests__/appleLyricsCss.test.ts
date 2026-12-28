import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做样式契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('Apple 6/7 号歌词共用控件样式契约', () => {
  it('播放/暂停字形、Bounce 与封面跟动动画存在，且降低动态效果时禁用', async () => {
    const css = await readProjectFile('src/styles/lyrics/apple-css.css')
    expect(css).toContain('.lyrics-apple-play-glyph::before')
    expect(css).toContain("data-playing='false'] .lyrics-apple-play-glyph::before")
    // 等边圆角播放三角：左右两片叠压 1.6px 并由左片覆盖接缝，斜边在接缝处对齐
    expect(css).toMatch(/\.lyrics-apple-play-glyph \{[\s\S]*?width: 28px;[\s\S]*?height: 28px;/)
    expect(css).toContain('translateX(-1.4px) scaleX(1.5333)')
    expect(css).toContain('translateX(5.6px) scaleX(1.3333)')
    // 不再单独提升两片为合成层：悬停放大时分离光栅化会在三角中缝留下抗锯齿细缝
    expect(css).not.toContain('will-change: transform, clip-path')
    expect(css).toMatch(
      /data-playing='false'\] \.lyrics-apple-play-glyph::before \{[^}]*z-index: 1;/
    )
    expect(css).toContain('@keyframes lyrics-apple-play-bounce-a')
    expect(css).toContain('@keyframes lyrics-apple-play-bounce-b')
    expect(css).toContain('@keyframes lyrics-apple-cover-play-a')
    expect(css).toContain('@keyframes lyrics-apple-cover-play-b')
    expect(css).toContain('@keyframes lyrics-apple-cover-pause-a')
    expect(css).toContain('@keyframes lyrics-apple-cover-pause-b')
    expect(css).toContain(".lyrics-apple-root[data-play-flash='a'] .lyrics-apple-play-glyph")
    expect(css).toContain(
      ".lyrics-apple-root[data-play-flash='a'][data-play-action='play'] .lyrics-apple-cover"
    )
    expect(css).toContain(
      ".lyrics-apple-root[data-play-flash='a'][data-play-action='pause'] .lyrics-apple-cover"
    )
    // 暂停态常驻缩小到 0.86，播放态回到 1
    expect(css).toMatch(
      /\.lyrics-apple-root\[data-lyrics-playing='false'\] \.lyrics-apple-cover \{[^}]*transform: scale\(0\.86\);/
    )
    expect(css).toMatch(
      /\.lyrics-apple-root\[data-lyrics-playing='true'\] \.lyrics-apple-cover \{[^}]*transform: scale\(1\);/
    )
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toContain('.lyrics-apple-root[data-play-flash] .lyrics-apple-cover')
    expect(reduced).toContain('.lyrics-apple-cover,')
  })

  it('切歌时歌词先完全淡出再淡入，避免半透状态下硬切与滚动跳位', async () => {
    const css = await readProjectFile('src/styles/lyrics/apple-css.css')
    expect(css).toMatch(
      /\.lyrics-apple-right\.is-swapping \.lyrics-apple-content \{[^}]*opacity: 0;/
    )
    expect(css).toMatch(
      /\.lyrics-apple-content \{[\s\S]*?transition: opacity 340ms cubic-bezier\(0\.22, 1, 0\.36, 1\);/
    )
  })

  it('进度条与右侧歌词重绘隔离，6 号扫光不再使用昂贵的 drop-shadow filter', async () => {
    const css = await readProjectFile('src/styles/lyrics/apple-css.css')
    expect(css).toContain('contain: layout style;')
    expect(css).toContain('transform: translateZ(0);')
    expect(css).not.toContain('filter: drop-shadow')
    expect(css).toContain('will-change: -webkit-mask-image, mask-image;')
  })

  it('6 号逐字动效以字脚为缩放锚点，扫光羽化 0.88em 封顶，行按压有缩放反馈', async () => {
    const css = await readProjectFile('src/styles/lyrics/apple-css.css')
    expect(css).toMatch(
      /\.lyrics-apple-line-text \.lyrics-apple-token \{[\s\S]*?transform-origin: 50% 100%;/
    )
    expect(css).toContain('min(4.5%, 0.44em)')
    expect(css).toMatch(
      /\.lyrics-apple-line:active,[\s\S]*?\.lyrics-apple-line:not\(\.is-active\):hover:active \{[\s\S]*?scale: 0\.976;/
    )
    expect(css).toContain('var(--apple-sweep, -4.5%)')
  })

  it('功能文案同步：样式 6 双版可用，样式 7 仍为 Pro 专属', async () => {
    const prompts = await readProjectFile('src/config/libraryPrompts.ts')
    expect(prompts).toContain('Apple 原生歌词样式 7')
    expect(prompts).toContain('普通版保留全屏歌词样式 1–3 与 6')
    expect(prompts).not.toContain('Apple 原生歌词样式 6–7')
    const skill = await readProjectFile('src/config/agentSkill.ts')
    expect(skill).toContain("'1 / 2 / 3 / 6'")
  })

  it('字号控件容器不带 hit-expand，双三角图标与 5 键播控位于 6/7 共用舞台', async () => {
    const view = await readProjectFile('src/views/LyricsView.tsx')
    expect(view).not.toContain('lyrics-apple-font-control hit-expand')
    const css = await readProjectFile('src/styles/lyrics/apple-css.css')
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
