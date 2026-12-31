import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { editionAliasEntries, resolveAppEdition } from './src/config/editionAliases.ts'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const edition = resolveAppEdition(env.VITE_APP_EDITION)

  return {
    plugins: [react()],
    define: {
      __APP_EDITION__: JSON.stringify(edition),
    },
    resolve: {
      alias: Object.fromEntries(
        editionAliasEntries(edition).map(([alias, relativePath]) => [
          alias,
          path.resolve(import.meta.dirname, relativePath),
        ])
      ),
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
