import type { AppEdition } from './edition'

/**
 * 版次别名到各档位源文件的映射（Vite / Vitest / 构建配置测试共用同一份清单）。
 * tsconfig 无法在 JSON 中复用此表，由 editionBuildConfig.test.ts 校验三份 tsconfig 与此表一致。
 */
export const EDITION_ALIAS_FILES = {
  '@edition-profile': 'profile.ts',
  '@edition-mini-menu': 'miniMenu.ts',
  '@lyrics-wild': 'lyricsWild.tsx',
  '@lyrics-apple': 'lyricsApple.tsx',
  '@agent-settings': 'agentSettings.tsx',
  '@agent-bridge': 'agentBridge.ts',
  '@automix-settings': 'automixSettings.tsx',
  '@automix-runtime': 'automixRuntime.ts',
  '@automix-translations': 'automixTranslations.ts',
} as const

export type EditionAlias = keyof typeof EDITION_ALIAS_FILES

export function resolveAppEdition(value: string | undefined): AppEdition {
  return value === 'pro' ? 'pro' : value === 'aura' ? 'aura' : 'standard'
}

export function editionAliasEntries(edition: AppEdition): Array<[EditionAlias, string]> {
  return (Object.entries(EDITION_ALIAS_FILES) as Array<[EditionAlias, string]>).map(
    ([alias, fileName]) => [alias, `src/editions/${edition}/${fileName}`]
  )
}
