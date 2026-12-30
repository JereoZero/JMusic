import { describe, expect, it } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('文件拖入导入遮罩动效契约', () => {
  it('遮罩与中心卡片分别有入场/退场动画，并在低性能与减少动态效果下关闭', async () => {
    const css = await readProjectFile('src/styles/base/animations.css')
    expect(css).toMatch(
      /\.drop-import-overlay\s*\{[\s\S]*?animation:\s*drop-import-overlay-in 150ms ease-out both;/
    )
    expect(css).toMatch(
      /\.drop-import-overlay \.drop-import-overlay-card\s*\{[\s\S]*?animation:\s*drop-import-card-in 160ms var\(--md-ease-gravity\) both;/
    )
    expect(css).toMatch(
      /\.drop-import-overlay\[data-state='closing'\]\s*\{[\s\S]*?animation:\s*drop-import-overlay-out 120ms ease-in both;/
    )
    expect(css).toMatch(
      /\.drop-import-overlay\[data-state='closing'\] \.drop-import-overlay-card\s*\{[\s\S]*?animation:\s*drop-import-card-out 120ms ease-in both;/
    )
    expect(css).toMatch(
      /html\.low-performance \.drop-import-overlay,\s*html\.low-performance \.drop-import-overlay \.drop-import-overlay-card\s*\{[\s\S]*?animation:\s*none;/
    )
    const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
    expect(reduced).toMatch(
      /\.drop-import-overlay,\s*\.drop-import-overlay-card,[\s\S]*?animation:\s*none !important;/
    )
  })

  it('App 使用 DropImportOverlay 与 presence 驱动退场', async () => {
    const app = await readProjectFile('src/App.tsx')
    expect(app).toMatch(/<DropImportOverlay active=\{osDragActive\} \/>/)
    expect(app).not.toMatch(/osDragActive && \(/)

    const overlay = await readProjectFile('src/components/DropImportOverlay.tsx')
    expect(overlay).toMatch(/useOverlayPresence\(active \? true : null, DROP_OVERLAY_EXIT_MS\)/)
    expect(overlay).toMatch(/DROP_OVERLAY_EXIT_MS = 120/)
    expect(overlay).toMatch(/data-state=\{presence\.leaving \? 'closing' : 'open'\}/)
  })
})
