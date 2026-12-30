import { describe, it, expect } from 'vitest'

async function readFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('主界面侧栏收起 / 展开动效', () => {
  it('sidebar.css 在 m3.css 之后加载，并能覆盖 .m3-state 的 transition 简写', async () => {
    const indexCss = await readFile('src/styles/index.css')
    const m3Index = indexCss.indexOf("@import './base/m3.css';")
    const sidebarIndex = indexCss.indexOf("@import './sidebar.css';")
    expect(m3Index).toBeGreaterThanOrEqual(0)
    expect(sidebarIndex).toBeGreaterThan(m3Index)

    const css = await readFile('src/styles/sidebar.css')
    const navBlock = css.slice(
      css.indexOf('.sidebar-nav-item.m3-state {'),
      css.indexOf('}', css.indexOf('.sidebar-nav-item.m3-state {')) + 1
    )
    // 宽度 / 外边距 / 左右内边距必须一起过渡，且高度固定不再参与过渡
    expect(navBlock).toContain('height: 3rem;')
    expect(navBlock).toContain('width var(--sidebar-motion-duration) var(--sidebar-motion-ease)')
    expect(navBlock).toContain(
      'margin-left var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
    )
    expect(navBlock).toContain(
      'padding-left var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
    )
    expect(navBlock).toContain(
      'padding-right var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
    )
    expect(navBlock).not.toContain('height var(')
    expect(navBlock).not.toContain('margin-left var(--md-dur-short)')

    const logoBlock = css.slice(
      css.indexOf('.sidebar-logo-button.m3-state {'),
      css.indexOf('}', css.indexOf('.sidebar-logo-button.m3-state {')) + 1
    )
    expect(logoBlock).toContain('width var(--sidebar-motion-duration) var(--sidebar-motion-ease)')
  })

  it('收起快于展开，宽度与内部几何共用同一条无过冲缓出曲线', async () => {
    const css = await readFile('src/styles/sidebar.css')
    expect(css).toContain('--sidebar-motion-ease: cubic-bezier(0.33, 0, 0.2, 1);')
    expect(css).toContain('--sidebar-motion-duration: 280ms;')
    expect(css).toContain('--sidebar-motion-duration: 200ms;')
    expect(css).toContain('background-color 320ms cubic-bezier(0.33, 0, 0.67, 1)')
    expect(css).not.toContain('cubic-bezier(0.34, 1.56')

    const innerBlock = css.slice(
      css.indexOf('.sidebar-inner {'),
      css.indexOf('}', css.indexOf('.sidebar-inner {')) + 1
    )
    expect(innerBlock).toContain('transform: translateX(0);')
    expect(innerBlock).toContain(
      'transition: transform var(--sidebar-motion-duration) var(--sidebar-motion-ease);'
    )
    expect(innerBlock).toContain('contain: layout;')
    expect(css).toContain(
      ".sidebar-shell[data-sidebar-collapsed='true'] .sidebar-inner {\n  transform: translateX(-10px);\n}"
    )
  })

  it('文字只做透明度揭示 / 淡出，品牌文字用 transform 抵消内层平移，图标过渡 scale 属性', async () => {
    const css = await readFile('src/styles/sidebar.css')
    const labelBlock = css.slice(
      css.indexOf('.sidebar-nav-label {'),
      css.indexOf('}', css.indexOf('.sidebar-nav-label {')) + 1
    )
    expect(labelBlock).toContain('opacity: 1;')
    expect(labelBlock).toContain(
      'opacity var(--sidebar-label-duration) linear var(--sidebar-label-delay)'
    )
    expect(labelBlock).not.toContain('transform')

    const brandBlock = css.slice(
      css.indexOf('.sidebar-brand-text {'),
      css.indexOf('}', css.indexOf('.sidebar-brand-text {')) + 1
    )
    expect(brandBlock).toContain('transform: translateX(0);')
    expect(brandBlock).toContain(
      'transform var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
    )
    expect(css).toContain(
      ".sidebar-shell[data-sidebar-collapsed='true'] .sidebar-brand-text {\n  opacity: 0;\n  transform: translateX(10px);\n}"
    )

    const logoBlock = css.slice(
      css.indexOf('.sidebar-logo-icon,'),
      css.indexOf('}', css.indexOf('.sidebar-logo-icon,')) + 1
    )
    expect(logoBlock).toContain('scale var(--sidebar-motion-duration) var(--sidebar-motion-ease)')
    expect(logoBlock).not.toContain('transform var(')
  })

  it('Logo 行、主导航与 macOS 交通灯区共用同一节奏，并在减少动效时直接去掉过渡', async () => {
    const css = await readFile('src/styles/sidebar.css')
    const logoRow = css.slice(
      css.indexOf('.sidebar-logo-row {'),
      css.indexOf('}', css.indexOf('.sidebar-logo-row {')) + 1
    )
    expect(logoRow).toContain(
      'padding-top var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
    )
    expect(logoRow).toContain(
      'padding-bottom var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
    )
    expect(logoRow).toContain(
      'margin-bottom var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
    )

    const traffic = css.slice(
      css.indexOf('[data-mac-traffic-zone] {'),
      css.indexOf('}', css.indexOf('[data-mac-traffic-zone] {')) + 1
    )
    expect(traffic).toContain('height var(--sidebar-motion-duration) var(--sidebar-motion-ease)')
    expect(traffic).toContain(
      'margin-bottom var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
    )

    const reducedStart = css.indexOf('@media (prefers-reduced-motion: reduce)')
    expect(reducedStart).toBeGreaterThanOrEqual(0)
    const reduced = css.slice(reducedStart)
    for (const selector of [
      '.sidebar-shell,',
      '.sidebar-inner,',
      '.sidebar-nav-item.m3-state,',
      '.sidebar-logo-button.m3-state,',
      '.sidebar-nav-label,',
      '.sidebar-brand-text,',
      '.sidebar-logo-icon,',
      '.sidebar-logo-glass,',
      '.sidebar-logo-row,',
      '.sidebar-nav-primary,',
      '.sidebar-nav-slot--collapsible,',
      '[data-mac-traffic-zone]',
    ]) {
      expect(reduced, `减少动效规则缺少 ${selector}`).toContain(selector)
    }
    expect(reduced).toContain('transition: none !important;')
  })

  it('收起时历史 / 隐藏先淡出再回收占位，展开时延迟展开并淡入', async () => {
    const css = await readFile('src/styles/sidebar.css')
    expect(css).toContain('.sidebar-nav-slot + .sidebar-nav-slot {')
    const expandedBlock = css.slice(
      css.indexOf('.sidebar-nav-slot--collapsible {'),
      css.indexOf('}', css.indexOf('.sidebar-nav-slot--collapsible {')) + 1
    )
    expect(expandedBlock).toContain('height: 3rem;')
    expect(expandedBlock).toContain('opacity: 1;')
    expect(expandedBlock).toContain('overflow: visible;')
    expect(expandedBlock).not.toContain('overflow: hidden;')
    expect(expandedBlock).toContain('height 160ms var(--sidebar-motion-ease) 40ms')
    expect(expandedBlock).toContain('opacity 140ms linear 90ms')
    expect(expandedBlock).toContain('visibility 0s linear 0s')

    const collapsedBlock = css.slice(
      css.indexOf(".sidebar-shell[data-sidebar-collapsed='true'] .sidebar-nav-slot--collapsible {"),
      css.indexOf(
        '}',
        css.indexOf(
          ".sidebar-shell[data-sidebar-collapsed='true'] .sidebar-nav-slot--collapsible {"
        )
      ) + 1
    )
    expect(collapsedBlock).toContain('height: 0;')
    expect(collapsedBlock).toContain('margin-top: 0;')
    expect(collapsedBlock).toContain('opacity: 0;')
    expect(collapsedBlock).toContain('overflow: hidden;')
    expect(collapsedBlock).toContain('visibility: hidden;')
    expect(collapsedBlock).toContain('pointer-events: none;')
    expect(collapsedBlock).toContain('opacity 70ms linear 0s')
    expect(collapsedBlock).toContain('height 120ms var(--sidebar-motion-ease) 80ms')
    expect(collapsedBlock).toContain('visibility 0s linear 200ms')
  })

  it('主导航用 wrapper 管理项间距，历史 / 隐藏收起时保留挂载以承载过渡', async () => {
    const source = await readFile('src/components/Sidebar.tsx')
    expect(source).toContain('sidebar-nav-slot--collapsible')
    expect(source).toContain('data-sidebar-nav-slot')
    expect(source).not.toContain('sidebar-nav-primary space-y-1')
  })
})
