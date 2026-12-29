/** Aura 构建的独立前端入口脚本路径 */
export const AURA_ENTRY_SCRIPT = '/src/aura/entry.tsx'

const STANDARD_ENTRY_SCRIPTS = ['/src/main.tsx', '/src/startupMini.tsx'] as const

/**
 * Aura 模式复用平台窗口既有的 index.html / startup-mini.html 文件名（保持 Tauri 平台配置不变），
 * 但把页面里的标准入口脚本替换为 Aura 独立入口，确保标准主界面/启动 Mini 不进入 Aura 包。
 * 标准/Pro 模式原样返回。
 */
export function rewriteHtmlEntryForEdition(
  html: string,
  edition: 'standard' | 'pro' | 'aura'
): string {
  if (edition !== 'aura') return html
  return STANDARD_ENTRY_SCRIPTS.reduce(
    (nextHtml, script) => nextHtml.split(script).join(AURA_ENTRY_SCRIPT),
    html
  )
}
