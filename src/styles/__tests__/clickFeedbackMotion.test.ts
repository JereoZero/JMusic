import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('主界面整体点击反馈契约', () => {
  it('按压缩短到 90ms，松开 280ms 带回弹；悬停离开仍保留 560ms 慢回落', async () => {
    const tokens = await readProjectFile('src/styles/base/tokens.css')
    const utilities = await readProjectFile('src/styles/base/utilities.css')
    expect(tokens).toContain('--md-dur-press: 90ms;')
    expect(tokens).toContain('--md-dur-press-release: 280ms;')
    expect(utilities).toContain('--dock-leave-duration: 560ms;')
    expect(utilities).toContain('transition-duration: var(--md-dur-press);')
    expect(utilities).toContain('.dock-hover-scale[data-press-release]:not(:disabled):hover')
    expect(utilities).toContain('transition-duration: var(--md-dur-press-release);')
    expect(utilities).toContain('transition-timing-function: var(--md-ease-gravity-snap);')
  })

  it('m3 状态层与 gravity-press 按钮按下 / 松开分别使用快压实和回弹曲线', async () => {
    const css = await readProjectFile('src/styles/base/m3.css')
    expect(css).toContain('--state-bg-duration: var(--md-dur-press);')
    expect(css).toContain('.m3-state[data-press-release]::before')
    expect(css).toContain('--state-bg-duration: var(--md-dur-press-release);')
    expect(css).toContain('.gravity-press:active:not(:disabled),')
    expect(css).toContain('.gravity-press[data-press-release]:not(:disabled),')
    expect(css).toContain('--press-transform-duration: var(--md-dur-press);')
    expect(css).toContain('--press-transform-duration: var(--md-dur-press-release);')
    expect(css).toContain('var(--press-transform-ease, var(--md-ease-gravity-snap));')
  })

  it('专辑 / 歌手 / 歌单卡片由外层整体承压，规避封面近邻 hover 的内联 scale 覆盖', async () => {
    const utilities = await readProjectFile('src/styles/base/utilities.css')
    const albumCard = await readProjectFile('src/components/albums/AlbumCoverCard.tsx')
    const playlistCards = await readProjectFile('src/components/playlist/PlaylistCards.tsx')
    expect(utilities).toContain('.card-press-scale {')
    expect(utilities).toContain('.group:active .card-press-scale {')
    expect(utilities).toContain('scale: 0.97;')
    expect(albumCard).toContain('card-press-scale')
    expect(playlistCards).toContain('card-press-scale')
  })

  it('侧栏点击有图标落定回弹，主应用挂载全局松开反馈并支持降级', async () => {
    const sidebarCss = await readProjectFile('src/styles/sidebar.css')
    const sidebar = await readProjectFile('src/components/Sidebar.tsx')
    const app = await readProjectFile('src/App.tsx')
    const utilities = await readProjectFile('src/styles/base/utilities.css')
    expect(sidebarCss).toContain('@keyframes sidebar-nav-icon-click {')
    expect(sidebarCss).toContain('.sidebar-nav-icon-click {')
    expect(sidebarCss).toContain(
      'animation: sidebar-nav-icon-click 300ms var(--md-ease-gravity-snap);'
    )
    expect(sidebarCss).toContain('html.low-performance .sidebar-nav-icon-click {')
    expect(sidebar).toContain("clickPulse > 0 && 'sidebar-nav-icon-click'")
    const m3Css = await readProjectFile('src/styles/base/m3.css')
    expect(m3Css).toContain('.sidebar-nav-item:hover .sidebar-nav-icon {')
    expect(m3Css).toContain('scale: 1.035;')
    expect(m3Css).not.toContain(
      'box-shadow: 0 0 0 4px color-mix(in srgb, currentColor 12%, transparent);'
    )
    expect(app).toContain('usePressReleaseFeedback()')
    expect(utilities).toContain('.card-press-scale {')
    expect(utilities).toContain('html.low-performance .card-press-scale')
    expect(utilities).toContain('html.low-performance .group:active .card-press-scale')
  })
})
