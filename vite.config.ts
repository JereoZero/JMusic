import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { rewriteHtmlEntryForAura } from './src/aura/htmlEntry.ts'

function auraHtmlEntryPlugin(enabled: boolean): Plugin {
  return {
    name: 'jlocal-aura-html-entry',
    enforce: 'pre',
    // Vite 8 构建时先由 vite:build-html 的 transform 解析入口脚本，预阶段改写原始 HTML 才能让
    // Rollup 直接以 Aura 入口建图（否则标准 App 仍会被打进产物）
    transform(code, id) {
      if (!enabled || !id.endsWith('.html')) return null
      return { code: rewriteHtmlEntryForAura(code), map: null }
    },
    transformIndexHtml(html) {
      return enabled ? rewriteHtmlEntryForAura(html) : html
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const edition =
    env.VITE_APP_EDITION === 'pro' ? 'pro' : env.VITE_APP_EDITION === 'aura' ? 'aura' : 'standard'

  return {
    plugins: [react(), auraHtmlEntryPlugin(edition === 'aura')],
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
    clearScreen: false,
    server: {
      port: 5173,
      strictPort: true,
      watch: {
        ignored: ['**/src-tauri/**'],
      },
    },
    envPrefix: ['VITE_', 'TAURI_'],
    build: {
      // 标准版、Pro 与 Aura 的前端产物分开，避免交替构建时互相覆盖
      outDir: edition === 'pro' ? 'dist-pro' : edition === 'aura' ? 'dist-aura' : 'dist',
      emptyOutDir: true,
      minify: !process.env.TAURI_DEBUG,
      sourcemap: !!process.env.TAURI_DEBUG,
      rollupOptions: {
        input: {
          main: path.resolve(import.meta.dirname, 'index.html'),
          startupMini: path.resolve(import.meta.dirname, 'startup-mini.html'),
        },
        output: {
          // 用函数形态而非对象形态：对象形态会把 React 本体错分进 vendor chunk
          // （React 19 实测被拆进 icons-vendor，react-vendor 只剩 3.9 kB）。
          // 按 node_modules 路径精确匹配，保证 react/react-dom 独立成 chunk。
          // 注意不要手动把 framer-motion 归入固定 chunk：Rolldown 会把入口同样依赖的
          // react/jsx-runtime 一起并进去，导致入口静态引用整块 vendor 进入首屏 modulepreload；
          // 9 个 framer-motion 消费方均为懒加载，交给自动分包即可保持按需加载。
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react-vendor'
            if (id.includes('lucide-react')) return 'icons-vendor'
          },
        },
      },
    },
  }
})
