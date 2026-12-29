import { describe, it, expect } from 'vitest'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做样式契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('详情顶栏与主视图对齐', () => {
  it('专辑 / 歌手 / 歌单详情的搜索框尺寸与主视图一致，且不再使用紧凑小号规格', async () => {
    const sources = [
      await readProjectFile('src/components/albums/EntityDetail.tsx'),
      await readProjectFile('src/components/playlist/PlaylistDetail.tsx'),
    ]
    for (const source of sources) {
      expect(source).toContain('pl-10 h-10 rounded-full text-[13px] w-64')
      expect(source).toContain(
        'className="view-subheader window-controls-safe px-6 pt-4 pb-2 flex items-center gap-1.5 shrink-0"'
      )
      expect(source).not.toContain('w-44 sm:w-56')
      expect(source).not.toContain('pl-9 h-9 rounded-full text-[12px]')
    }
  })

  it('Mac 上详情顶栏与主顶栏右边距同为 16px，Windows 同为 6px', async () => {
    const css = await readProjectFile('src/styles/base/base.css')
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

  it('返回按钮把箭头与列表名称合并为同一可点区域，并保留原有无障碍名称', async () => {
    const entity = await readProjectFile('src/components/albums/EntityDetail.tsx')
    const playlist = await readProjectFile('src/components/playlist/PlaylistDetail.tsx')
    expect(entity).toContain('aria-label={`返回${eyebrow}列表`}')
    expect(entity).toMatch(
      /<button[\s\S]*?<ChevronLeft size=\{24\}[\s\S]*?<span className="text-\[13px\] font-medium">\{eyebrow\}<\/span>[\s\S]*?<\/button>/
    )
    expect(playlist).toContain('aria-label="返回歌单列表"')
    expect(playlist).toMatch(
      /<button[\s\S]*?<ChevronLeft size=\{24\}[\s\S]*?<span className="text-\[13px\] font-medium">歌单<\/span>[\s\S]*?<\/button>/
    )
  })
})
