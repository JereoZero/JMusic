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

const V3_OPACITY_SCALE = new Set([0, 5, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90, 95, 100])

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
  return Array.from(new Set(files))
}

async function readLyricsSources() {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const fs = (await import(/* @vite-ignore */ 'node:fs')) as NodeFs
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return collectLyricsSources(fs, cwd).map((path) => ({
    path: path.replace(`${cwd}/`, ''),
    content: fs.readFileSync(path, 'utf8'),
  }))
}

/**
 * Tailwind CSS v3 → v4 迁移后，歌词领域必须保持 v1.8.2 的渲染结果：
 * - v3 不支持的 /NN 透明度修饰类在 v4 会突然生效（v3 静默无 CSS），需从歌词源码移除；
 * - v4 改名的尺度/描边工具需改用 v4 等价类，避免圆角、模糊和 focus outline 语义漂移。
 */
describe('歌词组件 Tailwind v3 视觉兼容契约', () => {
  it('不使用 v4 中尺度或语义已变化的 utility', async () => {
    const sources = await readLyricsSources()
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

  it('不使用 Tailwind v3 静默丢弃、v4 才生效的非标准透明度修饰类', async () => {
    const sources = await readLyricsSources()
    const tokenPattern =
      /(?<![\w-])((?:[a-z0-9-]+:)*(?:text|bg|border|ring|from|via|to|fill|stroke|shadow|divide|outline|decoration|placeholder|accent|caret)-(?:white|black|current|transparent|[a-z]+(?:-\d+)?)\/(\d+))(?![\w.-])/g
    const violations: string[] = []
    for (const { path, content } of sources) {
      for (const match of content.matchAll(tokenPattern)) {
        const token = match[1]
        const opacity = Number(match[2])
        if (!V3_OPACITY_SCALE.has(opacity)) violations.push(`${path}: ${token}`)
      }
    }
    expect(violations).toEqual([])
  })
})
