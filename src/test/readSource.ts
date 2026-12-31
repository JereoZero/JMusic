/**
 * 共享测试源码读取 helper（只读）。
 *
 * 仅用于保留的静态契约测试：路径必须相对仓库根目录、不能是绝对路径、
 * 不能通过 `..` 或符号链接逃出仓库；禁止借助本 helper 写文件。
 */

interface NodeFs {
  readFileSync(path: string, encoding: 'utf8'): string
  realpathSync(path: string): string
}

interface NodePath {
  resolve(...parts: string[]): string
  relative(from: string, to: string): string
  isAbsolute(path: string): boolean
}

interface NodeModules {
  fs: NodeFs
  path: NodePath
}

async function loadNodeModules(): Promise<NodeModules> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const fs = (await import(/* @vite-ignore */ 'node:fs')) as NodeFs
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const path = (await import(/* @vite-ignore */ 'node:path')) as NodePath
  return { fs, path }
}

function projectRoot(): string {
  return (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
}

function isInsideRoot(root: string, candidate: string, path: NodePath): boolean {
  const relative = path.relative(root, candidate)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

/** 校验并返回仓库内绝对路径；绝对路径、空路径、`..` 越界路径会直接抛错。 */
export async function resolveProjectPath(relativePath: string): Promise<string> {
  const { path } = await loadNodeModules()
  if (typeof relativePath !== 'string' || relativePath.trim() === '') {
    throw new Error('readSource: 路径不能为空')
  }
  if (relativePath.includes('\0')) {
    throw new Error('readSource: 路径包含非法空字符')
  }
  // 同时拦截 POSIX 与 Windows 风格绝对路径，避免跨平台运行/字符串拼路径时绕过检查。
  if (path.isAbsolute(relativePath) || /^(?:[a-zA-Z]:[\\/]|[\\/])/.test(relativePath)) {
    throw new Error(`readSource: 只接受仓库相对路径，收到绝对路径: ${relativePath}`)
  }
  const root = projectRoot()
  const fullPath = path.resolve(root, relativePath)
  if (!isInsideRoot(root, fullPath, path)) {
    throw new Error(`readSource: 路径越出仓库根目录: ${relativePath}`)
  }
  return fullPath
}

/** 只读读取仓库内 UTF-8 文本；符号链接解析后若逃出仓库同样拒绝。 */
export async function readSource(relativePath: string): Promise<string> {
  const { fs, path } = await loadNodeModules()
  const fullPath = await resolveProjectPath(relativePath)
  const root = projectRoot()
  const realRoot = fs.realpathSync(root)
  const realFile = fs.realpathSync(fullPath)
  if (!isInsideRoot(realRoot, realFile, path)) {
    throw new Error(`readSource: 解析符号链接后路径越出仓库根目录: ${relativePath}`)
  }
  return fs.readFileSync(realFile, 'utf8')
}
