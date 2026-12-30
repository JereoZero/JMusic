import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('零散控件微状态动效契约', () => {
  it('清空搜索/筛选按钮统一淡入与 120ms closing 退场', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(/@keyframes clear-control-in\s*\{/)
    expect(css).toMatch(/@keyframes clear-control-out\s*\{/)
    expect(css).toMatch(
      /\.clear-control-pop\s*\{[\s\S]*?animation:\s*clear-control-in 150ms var\(--md-ease-gravity\) both;/
    )
    expect(css).toMatch(
      /\.clear-control-pop\[data-state='closing'\]\s*\{[\s\S]*?animation:\s*clear-control-out 120ms ease-in both;[\s\S]*?pointer-events:\s*none;/
    )
    for (const file of [
      'src/components/ViewHeader.tsx',
      'src/components/albums/EntityDetail.tsx',
      'src/components/playlist/PlaylistDetail.tsx',
      'src/components/player/QueueFilterBar.tsx',
    ]) {
      const source = await readProjectFile(file)
      expect(source).toMatch(/useOverlayPresence\(/)
      expect(source).toMatch(/data-state=\{clearPresence\.leaving \? 'closing' : 'open'\}/)
      expect(source).toMatch(/clear-control-pop/)
    }
  })

  it('队列筛选输入框焦点边框/背景带短过渡', async () => {
    const source = await readProjectFile('src/components/player/QueueFilterBar.tsx')
    expect(source).toMatch(/transition-\[border-color,background-color,box-shadow\] duration-200/)
    expect(source).toMatch(/focus:border-white\/25/)
    expect(source).toMatch(/focus:bg-white\/\[0\.08\]/)
  })

  it('界面缩放选中环始终保留宽度与 offset，仅切换环颜色并过渡文字色', async () => {
    const source = await readProjectFile('src/components/settings/UiScaleSection.tsx')
    expect(source).toMatch(/'ring-2 ring-offset-2 ring-offset-\[var\(--surface-1\)\]'/)
    expect(source).toMatch(
      /isSelected \? 'ring-white' : 'ring-transparent opacity-85 hover:opacity-100'/
    )
    expect(source).toMatch(/transition-colors duration-200/)
  })

  it('播放模式图标按 mode 重挂内层并短促弹入淡入', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(/@keyframes play-mode-icon-in\s*\{/)
    expect(css).toMatch(
      /\.play-mode-icon-layer\s*\{[\s\S]*?animation:\s*play-mode-icon-in 180ms var\(--md-ease-gravity\) both;/
    )
    const source = await readProjectFile('src/components/player/PlayModeIcon.tsx')
    expect(source).toMatch(/<span key=\{mode\} className="play-mode-icon-layer">/)
    expect(source).toMatch(/className="play-mode-icon-frame"/)
  })

  it('减少动态效果与低性能模式关闭微状态动画', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(
      /html\.low-performance \.clear-control-pop,\s*html\.low-performance \.play-mode-icon-layer\s*\{[\s\S]*?animation:\s*none;/
    )
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toMatch(
      /\.clear-control-pop,\s*\.play-mode-icon-layer,[\s\S]*?animation:\s*none !important;/
    )
  })
})
