/**
 * 当前可见视图搜索框的统一标记。
 *
 * Activity 常驻后，隐藏视图的输入框仍保留在 DOM 中，不能继续使用重复的 id="search-input"。
 * 各搜索框只在所属视图激活时输出 `data-search-input="true"`，全局热键据此定位当前可见搜索框。
 */
export const ACTIVE_SEARCH_INPUT_SELECTOR = 'input[data-search-input="true"]'

export function getActiveSearchInput(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>(ACTIVE_SEARCH_INPUT_SELECTOR)
}
