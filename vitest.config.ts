import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const edition =
    env.VITE_APP_EDITION === 'pro' ? 'pro' : env.VITE_APP_EDITION === 'aura' ? 'aura' : 'standard'

  return {
    plugins: [react()],
    define: {
      __APP_EDITION__: JSON.stringify(edition),
    },
    resolve: {
      alias: {
        '@edition-profile': path.resolve(import.meta.dirname, `src/editions/${edition}/profile.ts`),
        '@edition-mini-menu': path.resolve(
          import.meta.dirname,
          `src/editions/${edition}/miniMenu.ts`
        ),
        '@lyrics-wild': path.resolve(import.meta.dirname, `src/editions/${edition}/lyricsWild.tsx`),
        '@lyrics-apple': path.resolve(
          import.meta.dirname,
          `src/editions/${edition}/lyricsApple.tsx`
        ),
        '@agent-settings': path.resolve(
          import.meta.dirname,
          `src/editions/${edition}/agentSettings.tsx`
        ),
        '@agent-bridge': path.resolve(
          import.meta.dirname,
          `src/editions/${edition}/agentBridge.ts`
        ),
        '@automix-settings': path.resolve(
          import.meta.dirname,
          `src/editions/${edition}/automixSettings.tsx`
        ),
        '@automix-runtime': path.resolve(
          import.meta.dirname,
          `src/editions/${edition}/automixRuntime.ts`
        ),
        '@automix-translations': path.resolve(
          import.meta.dirname,
          `src/editions/${edition}/automixTranslations.ts`
        ),
      },
    },
    test: {
      environment: 'jsdom',
      pool: 'vmForks',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.{test,spec}.{ts,tsx}'], // 只扫描 src 目录
      exclude: ['node_modules/**', 'e2e/**', 'dist/**', '.idea/**', '.git/**', '.cache/**'],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'json', 'html'],
        include: ['src/**'],
        exclude: ['node_modules/', 'src/test/', '**/*.d.ts', '**/*.config.*'],
      },
    },
  }
})
