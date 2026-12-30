import { describe, it, expect } from 'vitest'

interface NodeFs {
  readFileSync(path: string, encoding: string): string
}

interface TsConfig {
  extends?: string
  include?: string[]
  exclude?: string[]
  compilerOptions?: {
    paths?: Record<string, string[]>
  }
}

interface TauriConfig {
  build?: {
    frontendDist?: string
  }
}

interface PackageJson {
  scripts?: Record<string, string>
}

const COMMON_PATHS: Record<string, string[]> = {
  '@/*': ['./src/*'],
  '@components/*': ['./src/components/*'],
  '@stores/*': ['./src/stores/*'],
  '@hooks/*': ['./src/hooks/*'],
  '@utils/*': ['./src/utils/*'],
  '@types/*': ['./src/types/*'],
}

const EDITION_ALIASES = [
  { alias: '@edition-profile', sourceFile: 'profile.ts' },
  { alias: '@edition-mini-menu', sourceFile: 'miniMenu.ts' },
  { alias: '@lyrics-wild', sourceFile: 'lyricsWild.tsx' },
  { alias: '@lyrics-apple', sourceFile: 'lyricsApple.tsx' },
  { alias: '@agent-settings', sourceFile: 'agentSettings.tsx' },
  { alias: '@agent-bridge', sourceFile: 'agentBridge.ts' },
  { alias: '@automix-settings', sourceFile: 'automixSettings.tsx' },
  { alias: '@automix-runtime', sourceFile: 'automixRuntime.ts' },
  { alias: '@automix-translations', sourceFile: 'automixTranslations.ts' },
] as const

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取配置做静态契约断言
  const fs = (await import(/* @vite-ignore */ 'node:fs')) as NodeFs
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8')
}

describe('双版本 TypeScript 别名与门禁配置契约', () => {
  it('standard / pro tsconfig 共享基础选项，且路径只按档位切换 edition 别名', async () => {
    const base = JSON.parse(await readProjectFile('tsconfig.base.json')) as TsConfig
    const standard = JSON.parse(await readProjectFile('tsconfig.json')) as TsConfig
    const pro = JSON.parse(await readProjectFile('tsconfig.pro.json')) as TsConfig

    expect(base.compilerOptions?.paths).toBeUndefined()
    expect(standard.extends).toBe('./tsconfig.base.json')
    expect(pro.extends).toBe('./tsconfig.base.json')
    expect(standard.compilerOptions?.paths).toEqual({
      ...COMMON_PATHS,
      '@edition-profile': ['./src/editions/standard/profile'],
      '@edition-mini-menu': ['./src/editions/standard/miniMenu.ts'],
      '@lyrics-wild': ['./src/editions/standard/lyricsWild'],
      '@lyrics-apple': ['./src/editions/standard/lyricsApple'],
      '@agent-settings': ['./src/editions/standard/agentSettings'],
      '@agent-bridge': ['./src/editions/standard/agentBridge'],
      '@automix-settings': ['./src/editions/standard/automixSettings'],
      '@automix-runtime': ['./src/editions/standard/automixRuntime'],
      '@automix-translations': ['./src/editions/standard/automixTranslations'],
    })
    expect(pro.compilerOptions?.paths).toEqual({
      ...COMMON_PATHS,
      '@edition-profile': ['./src/editions/pro/profile'],
      '@edition-mini-menu': ['./src/editions/pro/miniMenu.ts'],
      '@lyrics-wild': ['./src/editions/pro/lyricsWild'],
      '@lyrics-apple': ['./src/editions/pro/lyricsApple'],
      '@agent-settings': ['./src/editions/pro/agentSettings'],
      '@agent-bridge': ['./src/editions/pro/agentBridge'],
      '@automix-settings': ['./src/editions/pro/automixSettings'],
      '@automix-runtime': ['./src/editions/pro/automixRuntime'],
      '@automix-translations': ['./src/editions/pro/automixTranslations'],
    })
    expect(standard.exclude).toEqual(['src/aura', 'src/editions/aura'])
    expect(pro.exclude).toEqual(['src/aura', 'src/editions/aura'])
  })

  it('Vite 与 Vitest 的 edition 别名解析保持同源', async () => {
    for (const configFile of ['vite.config.ts', 'vitest.config.ts']) {
      const config = await readProjectFile(configFile)
      expect(config).toContain("env.VITE_APP_EDITION === 'pro'")
      expect(config).toContain("env.VITE_APP_EDITION === 'aura'")
      expect(config).toContain(": 'standard'")
      for (const { alias, sourceFile } of EDITION_ALIASES) {
        expect(config).toContain(`'${alias}'`)
        expect(config).toContain(`src/editions/\${edition}/${sourceFile}`)
      }
    }
  })

  it('Aura Beta tsconfig 与脚本使用独立 edition 别名并保持既有双版门禁', async () => {
    const aura = JSON.parse(await readProjectFile('tsconfig.aura.json')) as TsConfig
    expect(aura.extends).toBe('./tsconfig.base.json')
    expect(aura.compilerOptions?.paths).toEqual({
      ...COMMON_PATHS,
      '@edition-profile': ['./src/editions/aura/profile'],
      '@edition-mini-menu': ['./src/editions/aura/miniMenu.ts'],
      '@lyrics-wild': ['./src/editions/aura/lyricsWild'],
      '@lyrics-apple': ['./src/editions/aura/lyricsApple'],
      '@agent-settings': ['./src/editions/aura/agentSettings'],
      '@agent-bridge': ['./src/editions/aura/agentBridge'],
      '@automix-settings': ['./src/editions/aura/automixSettings'],
      '@automix-runtime': ['./src/editions/aura/automixRuntime'],
      '@automix-translations': ['./src/editions/aura/automixTranslations'],
    })
    expect(aura.include).toEqual([
      'src/aura',
      'src/editions/aura',
      'src/test/setup.ts',
      'src/vite-env.d.ts',
    ])
    // Aura 只从自身入口建图，不再把标准/Pro 与它们的测试一起类型检查
    expect(aura.include).not.toContain('src')

    const { scripts = {} } = JSON.parse(await readProjectFile('package.json')) as PackageJson
    expect(scripts['dev:aura']).toBe('vite --mode aura')
    expect(scripts['typecheck:aura']).toBe('tsc -p tsconfig.aura.json --noEmit')
    expect(scripts['build:aura']).toContain('tsc -p tsconfig.aura.json')
    expect(scripts['build:aura']).toContain('vite build --mode aura')
    expect(scripts['check:aura']).toBe('npm run typecheck:aura && npm run test:aura')
  })

  it('Pro 类型检查接入构建与双版门禁，并保持静态检查去重', async () => {
    const { scripts = {} } = JSON.parse(await readProjectFile('package.json')) as PackageJson

    expect(scripts.typecheck).toBe('tsc --noEmit')
    expect(scripts['typecheck:pro']).toBe('tsc -p tsconfig.pro.json --noEmit')
    expect(scripts['build:pro']).toContain('tsc -p tsconfig.pro.json')
    expect(scripts['build:pro']).toContain('vite build --mode pro')
    expect(scripts.check).toBe(
      'npm run typecheck && npm run lint && npm run format:check && npm test'
    )
    expect(scripts['check:pro']).toBe('npm run typecheck:pro && npm run test:pro')
    expect(scripts['check:both']).toBe('npm run check && npm run check:pro')
  })

it('Aura 产物目录与标准版/Pro 分开，且与 Tauri Aura 配置一致', async () => {
    const viteConfig = await readProjectFile('vite.config.ts')
    expect(viteConfig).toContain(
      "outDir: edition === 'pro' ? 'dist-pro' : edition === 'aura' ? 'dist-aura' : 'dist'"
    )
    const auraTauri = JSON.parse(
      await readProjectFile('src-tauri/tauri.aura.conf.json')
    ) as TauriConfig
    expect(auraTauri.build?.frontendDist).toBe('../dist-aura')
  })

  it('Pro 开发脚本与前端产物目录独立，避免与标准版互相覆盖', async () => {
    const { scripts = {} } = JSON.parse(await readProjectFile('package.json')) as PackageJson

    expect(scripts['dev:pro']).toBe('vite --mode pro')
    expect(scripts['tauri:dev:pro']).toBe(
      'tauri dev --config src-tauri/tauri.pro.conf.json --features pro-formats'
    )
    expect(scripts['tauri:build:win-fast:pro']).toContain('windows-fast-build.ps1 -Edition pro')

    const proConfig = JSON.parse(await readProjectFile('src-tauri/tauri.pro.conf.json')) as {
      build?: {
        beforeDevCommand?: string
        beforeBuildCommand?: string
        frontendDist?: string
      }
    }
    expect(proConfig.build?.beforeDevCommand).toBe('npm run dev:pro')
    expect(proConfig.build?.beforeBuildCommand).toBe('npm run gen:types && npm run build:pro')
    expect(proConfig.build?.frontendDist).toBe('../dist-pro')

    const viteConfig = await readProjectFile('vite.config.ts')
    expect(viteConfig).toContain(
      "outDir: edition === 'pro' ? 'dist-pro' : edition === 'aura' ? 'dist-aura' : 'dist'"
    )

    const fastBuild = await readProjectFile('scripts/windows-fast-build.ps1')
    expect(fastBuild).toContain("[ValidateSet('standard', 'pro')]")
    expect(fastBuild).toContain("'tauri:build:pro'")
    expect(fastBuild).toContain("'JlocalMusic Pro'")
  })
})
