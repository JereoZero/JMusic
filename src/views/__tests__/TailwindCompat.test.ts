import { describe, it, expect } from 'vitest'
import { readSource } from '../../test/readSource'

interface NodeFs {
  readdirSync(
    path: string,
    options: { withFileTypes: true }
  ): Array<{
    name: string
    isDirectory(): boolean
    isFile(): boolean
  }>
}

interface SourceFile {
  path: string
  content: string
}

type ForbiddenToken = readonly [token: string, hint: string]

const V3_OPACITY_SCALE = new Set([0, 5, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90, 95, 100])

const FORBIDDEN_V4_UTILITIES: readonly ForbiddenToken[] = [
  ['rounded-sm', 'v4 4px（v3 2px），请用 rounded-xs'],
  ['blur-sm', 'v4 8px（v3 4px），请用 blur-xs'],
  ['backdrop-blur-sm', 'v4 8px（v3 4px），请用 backdrop-blur-xs'],
  ['shadow-sm', 'v4 尺度上移，请用 shadow-xs'],
  ['drop-shadow-sm', 'v4 尺度上移，请用 drop-shadow-xs'],
  ['outline-none', 'v4 outline-style:none（v3 透明 outline），请用 outline-hidden'],
]

const RENAMED_V4_ALIASES: readonly ForbiddenToken[] = [
  ['flex-shrink-0', 'v4 标准写法为 shrink-0'],
  ['placeholder-zinc-600', 'v4 标准写法为 placeholder:text-zinc-600'],
]

const EXCLUDED_D1_PATHS = new Set(['src/views/LyricsView.tsx', 'src/views/MiniPlayerView.tsx'])
const EXCLUDED_D1_DIRS = new Set(['src/components/player', 'src/components/miniPopup'])
const SOURCE_FILE = /\.(?:js|jsx|ts|tsx)$/
const TEST_FILE = /\.(?:test|spec)\.(?:js|jsx|ts|tsx)$/

function collectLyricsSources(fs: NodeFs, cwd: string): string[] {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '__tests__') continue
      const full = `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name === 'lyrics' || entry.name === 'player') walk(full)
      } else if (entry.isFile() && /lyrics.*\.tsx$/i.test(entry.name)) {
        files.push(full)
      }
    }
  }
  walk(`${cwd}/src/components/player`)
  files.push(`${cwd}/src/views/LyricsView.tsx`)
  return Array.from(new Set(files)).map((path) => path.replace(`${cwd}/`, ''))
}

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

async function readSources(collect: (fs: NodeFs, cwd: string) => string[]): Promise<SourceFile[]> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，目录巡检只用 readdir，文件读取统一走 readSource
  const fs = (await import(/* @vite-ignore */ 'node:fs')) as NodeFs
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  const paths = collect(fs, cwd)
  return Promise.all(
    paths.map(async (path) => ({
      path,
      content: await readSource(path),
    }))
  )
}

function findTokenViolations(sources: SourceFile[], tokens: readonly ForbiddenToken[]): string[] {
  const violations: string[] = []
  for (const { path, content } of sources) {
    for (const [token, hint] of tokens) {
      const pattern = new RegExp(`(?<![\\w-])${token.replace('-', '\\-')}(?![\\w-])`)
      if (pattern.test(content)) violations.push(`${path}: ${token}（${hint}）`)
    }
  }
  return violations
}

function findOpacityViolations(sources: SourceFile[]): string[] {
  const violations: string[] = []
  for (const { path, content } of sources) {
    const tokenPattern =
      /(?<![\w-])((?:[a-z0-9-]+:)*(?:text|bg|border|ring|from|via|to|fill|stroke|shadow|divide|outline|decoration|placeholder|accent|caret)-(?:white|black|current|transparent|[a-z]+(?:-\d+)?)\/(\d+))(?![\w.-])/g
    for (const match of content.matchAll(tokenPattern)) {
      const token = match[1]
      const opacity = Number(match[2])
      if (!V3_OPACITY_SCALE.has(opacity)) violations.push(`${path}: ${token}`)
    }
  }
  return violations
}

/**
 * Tailwind CSS v3 → v4 迁移后，歌词与 D1 视图/组件需保持既有尺度与描边语义：
 * - v4 尺度/语义已变化的 utility 与改名别名不得回流源码；
 * - 歌词领域另需防止 v3 静默丢弃、v4 才生效的非标准透明度修饰类（Mini 专用域由各自契约覆盖）。
 */
describe('Tailwind v3 → v4 视觉兼容契约', () => {
  it('扫描范围覆盖歌词与 D1 视图/组件，并排除测试与 Mini 专用域', async () => {
    const lyrics = await readSources(collectLyricsSources)
    const d1 = await readSources(collectD1Sources)
    const lyricsPaths = lyrics.map((source) => source.path)
    const d1Paths = d1.map((source) => source.path)

    expect(lyricsPaths).toContain('src/views/LyricsView.tsx')
    expect(lyricsPaths).toContain('src/components/player/LyricsNormalLayout.tsx')
    expect(lyricsPaths).toContain('src/components/player/lyrics/LyricsDockControls.tsx')
    expect(lyricsPaths.some((path) => path.includes('/__tests__/'))).toBe(false)

    expect(d1Paths).toContain('src/views/AlbumsView.tsx')
    expect(d1Paths).toContain('src/components/Sidebar.tsx')
    expect(d1Paths.some((path) => path.includes('/__tests__/'))).toBe(false)
    expect(d1Paths.some((path) => path.startsWith('src/components/player/'))).toBe(false)
    expect(d1Paths.some((path) => path.startsWith('src/components/miniPopup/'))).toBe(false)
    expect(d1Paths).not.toContain('src/views/LyricsView.tsx')
    expect(d1Paths).not.toContain('src/views/MiniPlayerView.tsx')
  })

  it('歌词与 D1 视图/组件不使用 v4 中尺度或语义已变化的 utility', async () => {
    const sources = [
      ...(await readSources(collectLyricsSources)),
      ...(await readSources(collectD1Sources)),
    ]
    expect(findTokenViolations(sources, FORBIDDEN_V4_UTILITIES)).toEqual([])
  })

  it('歌词组件不使用 Tailwind v3 静默丢弃、v4 才生效的非标准透明度修饰类', async () => {
    const lyrics = await readSources(collectLyricsSources)
    expect(findOpacityViolations(lyrics)).toEqual([])
  })

  it('歌词与 D1 视图/组件不使用 v4 已改名的旧工具别名', async () => {
    const sources = [
      ...(await readSources(collectLyricsSources)),
      ...(await readSources(collectD1Sources)),
    ]
    expect(findTokenViolations(sources, RENAMED_V4_ALIASES)).toEqual([])
  })
})
