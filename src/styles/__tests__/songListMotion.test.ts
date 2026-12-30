import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('歌曲列表多选反馈动效契约', () => {
  it('勾选标记弹入，正在播放 / 选中行底色平滑过渡', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(/@keyframes song-select-pop\s*\{/)
    expect(css).toMatch(
      /\.song-select-check\s*\{[\s\S]*?animation:\s*song-select-pop 220ms var\(--md-ease-gravity-snap\) backwards;/
    )
    expect(css).toMatch(
      /\.song-item\.m3-state\s*\{[\s\S]*?background-color 200ms var\(--md-ease-gravity\)/
    )
  })

  it('批量工具条退场收拢高度并淡出，减少动态效果与低性能模式关闭过渡', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(
      /\.song-selection-toolbar-wrap\s*\{[\s\S]*?grid-template-rows:\s*1fr;[\s\S]*?transition:[\s\S]*?grid-template-rows 170ms var\(--md-ease-gravity-snap\),[\s\S]*?opacity 140ms ease-out;/
    )
    expect(css).toMatch(
      /\.song-selection-toolbar-wrap\[data-state='closing'\]\s*\{[\s\S]*?grid-template-rows:\s*0fr;[\s\S]*?opacity:\s*0;[\s\S]*?pointer-events:\s*none;/
    )
    expect(css).toMatch(
      /\.song-selection-toolbar-wrap\[data-state='closing'\] \.song-selection-toolbar-inner\s*\{[\s\S]*?transform:\s*translateY\(-6px\);/
    )

    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toMatch(/\.song-select-check,[\s\S]*?animation:\s*none !important;/)
    expect(reduced).toMatch(
      /\.song-item\.m3-state,\s*\.song-selection-toolbar-wrap,\s*\.song-selection-toolbar-inner\s*\{[\s\S]*?transition:\s*none !important;/
    )
    expect(css).toMatch(/html\.low-performance \.song-select-check\s*\{[\s\S]*?animation:\s*none;/)
    expect(css).toMatch(
      /html\.low-performance \.song-item\.m3-state,[\s\S]*?html\.low-performance \.song-selection-toolbar-inner\s*\{[\s\S]*?transition:\s*none;/
    )
  })

  it('歌曲行悬停操作按钮补 opacity 过渡，且保留原状态过渡与降级', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(
      /\.song-item button\.m3-state\.song-row-action-fade\s*\{[\s\S]*?background-color 200ms var\(--md-ease-gravity\)[\s\S]*?transform 280ms var\(--md-ease-gravity-snap\),[\s\S]*?opacity 160ms var\(--md-ease-gravity\);/
    )
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toMatch(
      /\.song-item button\.m3-state\.song-row-action-fade\s*\{[\s\S]*?transition:\s*none !important;/
    )
    expect(css).toMatch(
      /html\.low-performance \.song-item button\.m3-state\.song-row-action-fade\s*\{[\s\S]*?transition:\s*none;/
    )
  })
})
