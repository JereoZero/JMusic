/**
 * 底边栏无专辑色时的默认表面色（与 --surface-1 / theme-surface-1 的默认值一致）。
 *
 * 单独放在叶子模块：`albumSurfaceChannel` 需要把它作为全局驱动的回退色，
 * 而 `usePlayerBarSurface` 又依赖 `albumSurfaceChannel`；若常量定义在
 * `usePlayerBarSurface.ts` 会形成循环依赖，Rollup 生产包会在模块初始化时
 * 触发 TDZ（Cannot access '...' before initialization）导致启动黑屏。
 */
export const DEFAULT_PLAYER_BAR_SURFACE = '#111114'
