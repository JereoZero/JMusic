import { cn } from '../../utils/cn'

export const settingsSectionTitleClass =
  'text-[16px] font-semibold text-white mb-4 flex items-center gap-2 tracking-[-0.01em]'

// M3 Expressive 按钮：全圆角胶囊 + 状态层
export const settingsButtonPrimaryClass = cn(
  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex items-center gap-2 px-5 h-10 rounded-full text-[13px] font-semibold'
)

export const settingsButtonSecondaryClass = cn(
  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex flex-shrink-0 items-center gap-2 whitespace-nowrap px-4 h-10 rounded-full text-[13px] font-medium',
  'bg-white/[0.06] text-zinc-200 hover:text-white'
)

export const settingsButtonDangerClass = cn(
  // 与次要按钮同一套盒模型：横向 flex + 不换行 + 不收缩，避免窄容器里图标和文字上下堆叠
  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex flex-shrink-0 items-center justify-center gap-2 whitespace-nowrap px-4 h-10 rounded-full text-[13px] font-medium bg-red-500/10 text-red-400'
)
