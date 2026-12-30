import { cn } from '../../utils/cn'

export const s1ButtonSecondaryClass = cn(
  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]',
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full',
  'border border-white/[0.1] bg-white/[0.06] px-4 h-10 text-[13px] font-medium text-zinc-200 hover:text-white disabled:opacity-50'
)

export const s1ButtonPrimaryClass = cn(
  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]',
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full',
  'px-5 h-10 text-[13px] font-semibold disabled:opacity-50'
)

export const s1ButtonDangerClass = cn(
  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]',
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full',
  'px-4 h-10 text-[13px] font-medium bg-red-500/10 text-red-400 hover:bg-red-500/15 disabled:opacity-50'
)

export const s1SegmentedClass =
  'flex flex-wrap items-center gap-1 rounded-full border border-white/[0.09] bg-white/[0.05] p-1'

export const s1SegmentButtonClass = cn(
  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]',
  'inline-flex h-8 items-center justify-center rounded-full px-4 text-[12.5px] font-medium whitespace-nowrap disabled:opacity-50'
)
