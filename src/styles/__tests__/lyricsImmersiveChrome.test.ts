import { describe, it, expect } from 'vitest'

async function readCss(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('沉浸歌词顶部控件避让', () => {
  it('样式 1 左上角模式胶囊的定位规则位于标准版也加载的 common.css，而非仅 Pro 的 style4.css', async () => {
    const common = await readCss('src/styles/lyrics/common.css')
    const style4 = await readCss('src/styles/lyrics/style4.css')
    const indexCss = await readCss('src/styles/index.css')

    expect(indexCss).toContain("@import './lyrics/common.css';")
    expect(common).toMatch(/\.lyrics-classic-badge\s*\{[^}]*top:\s*52px;/)
    expect(style4).not.toContain('.lyrics-classic-badge')
  })

  it('Windows 沉浸歌词右上角退出控件回到窗口按钮下方，样式2歌词玻璃框整体下移到退出胶囊下方', async () => {
    const base = await readCss('src/styles/base/base.css')
    const controls = base.slice(
      base.indexOf('html.platform-windows .lyrics-immersive-top-controls')
    )
    const block = controls.slice(0, controls.indexOf('}') + 1)
    expect(block).toContain('top: 56px;')
    expect(block).toContain('right: 36px;')
    expect(block).toContain('.lyrics-flat-top-controls')
    expect(base).toMatch(
      /html\.platform-windows\s+\.lyrics-immersive-top-controls\.lyrics-fx-top-controls\s*\{[^}]*top:\s*56px;[^}]*right:\s*36px;/
    )
    expect(base).toMatch(
      /html\.platform-windows\s+\[data-lyrics-style='flat-fx'\]\s+\.lyrics-fx-pane-slot\s*\{[^}]*padding-top:\s*92px;/
    )
    const component = await readCss('src/components/player/LyricsWindowsImmersive.tsx')
    expect(component).toContain("isFx && 'lyrics-fx-pane-slot'")
  })
})
