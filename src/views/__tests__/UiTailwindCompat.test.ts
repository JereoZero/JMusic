import { describe, it, expect } from 'vitest'

interface NodeFs {
  readFileSync(path: string, encoding: string): string
  readdirSync(
    path: string,
    options: { withFileTypes: true }
  ): Array<{
    name: string
    isDirectory(): boolean
    isFile(): boolean
  }>
}

const EXCLUDED_D1_PATHS = new Set(['src/views/LyricsView.tsx', 'src/views/MiniPlayerView.tsx'])
const EXCLUDED_D1_DIRS = new Set(['src/components/player', 'src/components/miniPopup'])
const SOURCE_FILE = /\.(?:js|jsx|ts|tsx)$/
const TEST_FILE = /\.(?:test|spec)\.(?:js|jsx|ts|tsx)$/

function collectD1Sources(fs: NodeFs, cwd: string): string[] {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(`${cwd}/${dir}`, { withFileTypes: true })) {
      if (entry.name === '__tests__') continue
      const relative = `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        if (EXCLUDED_D1_DIRS.has(relative)) continue
        walk(relative)
      } else if (
        entry.isFile() &&
        SOURCE_FILE.test(entry.name) &&
        !TEST_FILE.test(entry.name) &&
        !EXCLUDED_D1_PATHS.has(relative)
      ) {
        files.push(relative)
      }
    }
  }
  walk('src/views')
  walk('src/components')
  return Array.from(new Set(files)).sort()
}

async function readD1Sources() {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const fs = (await import(/* @vite-ignore */ 'node:fs')) as NodeFs
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return collectD1Sources(fs, cwd).map((path) => ({
    path,
    content: fs.readFileSync(`${cwd}/${path}`, 'utf8'),
  }))
}

/**
 * D1 视图/组件域（歌词与 Mini 专用域由各自契约测试覆盖）在 Tailwind CSS v3 → v4
 * 迁移后必须保持既有尺度与描边语义，防止旧类名重新回到源码后静默改变观感。
 */
describe('D1 视图/组件 Tailwind v3 视觉兼容契约', () => {
  it('扫描范围覆盖 D1 视图与通用组件，并排除测试及歌词/Mini 专用域', async () => {
    const sources = await readD1Sources()
    const paths = sources.map((source) => source.path)

    expect(paths).toContain('src/views/AlbumsView.tsx')
    expect(paths).toContain('src/components/Sidebar.tsx')
    expect(paths.some((path) => path.includes('/__tests__/'))).toBe(false)
    expect(paths.some((path) => path.startsWith('src/components/player/'))).toBe(false)
    expect(paths.some((path) => path.startsWith('src/components/miniPopup/'))).toBe(false)
    expect(paths).not.toContain('src/views/LyricsView.tsx')
    expect(paths).not.toContain('src/views/MiniPlayerView.tsx')
  })

  it('不使用 v4 中尺度或语义已变化的 utility', async () => {
    const sources = await readD1Sources()
    const forbidden = [
      ['rounded-sm', 'v4 4px（v3 2px），请用 rounded-xs'],
      ['blur-sm', 'v4 8px（v3 4px），请用 blur-xs'],
      ['backdrop-blur-sm', 'v4 8px（v3 4px），请用 backdrop-blur-xs'],
      ['shadow-sm', 'v4 尺度上移，请用 shadow-xs'],
      ['drop-shadow-sm', 'v4 尺度上移，请用 drop-shadow-xs'],
      ['outline-none', 'v4 outline-style:none（v3 透明 outline），请用 outline-hidden'],
    ] as const
    const violations: string[] = []
    for (const { path, content } of sources) {
      for (const [token, hint] of forbidden) {
        const pattern = new RegExp(`(?<![\\w-])${token.replace('-', '\\-')}(?![\\w-])`)
        if (pattern.test(content)) violations.push(`${path}: ${token}（${hint}）`)
      }
    }
    expect(violations).toEqual([])
  })

  it('不使用 v4 已改名的旧工具别名', async () => {
    const sources = await readD1Sources()
    const forbidden = [
      ['flex-shrink-0', 'v4 标准写法为 shrink-0'],
      ['placeholder-zinc-600', 'v4 标准写法为 placeholder:text-zinc-600'],
    ] as const
    const violations: string[] = []
    for (const { path, content } of sources) {
      for (const [token, hint] of forbidden) {
        const pattern = new RegExp(`(?<![\\w-])${token.replace('-', '\\-')}(?![\\w-])`)
        if (pattern.test(content)) violations.push(`${path}: ${token}（${hint}）`)
      }
    }
    expect(violations).toEqual([])
  })
})
