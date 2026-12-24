// 批量操作栏按钮：M3 Expressive 胶囊 chip + 状态层
export const BATCH_BTN_CLASS =
  'm3-state gravity-press-soft flex h-6 items-center gap-1 px-2.5 rounded-full text-[11px] text-zinc-200 hover:text-white'

// 两行操作列里的紧凑按钮：图标在上、短标签在下，宽度与表头 40px 操作列一致
export const BATCH_GRID_BTN_CLASS =
  'm3-state gravity-press-soft flex h-6 w-full min-w-0 flex-col items-center justify-center gap-[1px] rounded-[8px] px-0 text-[9px] leading-none tracking-[-0.04em] text-zinc-200 hover:text-white whitespace-nowrap'

export function getSortIcon(sort?: string) {
  if (!sort) return null
  if (sort.includes('-asc')) return '↑'
  if (sort.includes('-desc')) return '↓'
  return null
}
