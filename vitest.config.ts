import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'], // 只扫描 src 目录
    exclude: [
      'node_modules/**',
      'e2e/**',
      'dist/**',
      '.idea/**',
      '.git/**',
      '.cache/**',
      // Agent / CLI 在结构重构期间临时冻结，不参与当前测试
      'src/agent/**',
      'src/config/__tests__/agentSkill.test.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**'],
      exclude: [
        'node_modules/',
        'src/test/',
        '**/*.d.ts',
        '**/*.config.*',
      ],
    },
  },
})
