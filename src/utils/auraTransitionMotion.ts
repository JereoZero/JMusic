import type { CSSProperties } from 'react'
import type { MiniExitMotion } from './miniTransitionMotion'

/**
 * Aura Mini ↔ 全屏歌词转场状态：
 *
 * Mini → 歌词：mini-prelude（封面轻压蓄力）→ expanding（窗口还原 + 模糊幕布撑场，
 *              随后袖卡从 Mini 方向锚点滑到歌词页真实封面位置并放大）→ lyrics-reveal
 *              （歌词已在幕布下就绪，袖卡与真实封面重合后一起淡出）→ idle
 * 歌词 → Mini：lyrics-veil（模糊幕布压暗歌词，袖卡先与歌词页真实封面重合浮现）→ shrinking
 *              （窗口缩回 Mini，袖卡随视口收束成整张 Mini 封面）→ mini-reveal（真实 Mini
 *              弹性落位、幕布淡出交接）→ idle
 */
export type AuraTransitionPhase =
  | 'idle'
  | 'mini-prelude'
  | 'expanding'
  | 'lyrics-reveal'
  | 'lyrics-veil'
  | 'shrinking'
  | 'mini-reveal'

/** 真正需要渲染全屏过渡舞台的相位（不含纯 Mini 蓄力与静止态） */
export type AuraStagePhase = Exclude<AuraTransitionPhase, 'idle' | 'mini-prelude'>

export const AURA_MINI_PRELUDE_MS = 70
/** 袖卡从 Mini 方向滑到歌词页封面位置（或中央 hero）的时长 */
export const AURA_ENTER_TRAVEL_MS = 300
/** 歌词已就绪后，幕布与袖卡淡出揭示歌词的时长 */
export const AURA_ENTER_REVEAL_MS = 240
/** 歌词 → Mini 先盖一层模糊幕布，再让窗口缩形的时间 */
export const AURA_EXIT_VEIL_MS = 170
/** 真实 Mini 挂载后弹性落位与幕布淡出的时长 */
export const AURA_EXIT_REVEAL_MS = 180
/** 兜底：窗口几何回调异常时最多等待这么久也要放行袖卡，避免幕布卡住 */
export const AURA_MOTION_FALLBACK_MS = 160

/** 与 useMiniWindow 初始迷你边长一致，用于袖卡起始尺寸 */
export const AURA_MINI_CARD_SIZE = 240
/** 找不到歌词页封面落点时的兜底主视觉边长（小窗口下自动退到 100vmin） */
export const AURA_SLEEVE_HERO_MAX = 420
/** Mini 圆角（与 MiniPlayerView 的封面框圆角一致） */
export const AURA_MINI_CARD_RADIUS = 18

export const AURA_STAGE_PHASES: readonly AuraStagePhase[] = [
  'expanding',
  'lyrics-reveal',
  'lyrics-veil',
  'shrinking',
  'mini-reveal',
]

export function isAuraStagePhase(phase: AuraTransitionPhase): phase is AuraStagePhase {
  return phase !== 'idle' && phase !== 'mini-prelude'
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/**
 * 读取 Mini 相对主窗的方向锚点；首次启动进入歌词没有几何记录时退回居中。
 * 与标准版 Mini → 主界面共用 useMiniWindow 的 computeMiniExitMotion 结果。
 */
export function resolveAuraOrigin(motion: MiniExitMotion | null | undefined): {
  originX: number
  originY: number
} {
  if (!motion || !Number.isFinite(motion.originX) || !Number.isFinite(motion.originY)) {
    return { originX: 0.5, originY: 0.5 }
  }
  return { originX: clamp01(motion.originX), originY: clamp01(motion.originY) }
}

/** 歌词页当前可见封面的屏幕几何与呈现变换（舞台 fixed inset-0，坐标即视口坐标） */
export interface AuraCoverTarget {
  /** 封面中心点（CSS px） */
  cx: number
  cy: number
  /** 封面在屏幕上的实际显示边长（已折算祖先 rotate/scale） */
  width: number
  height: number
  /** 封面可见圆角（已折算缩放） */
  radius: number
  /** 祖先变换叠加后的旋转角度（度；播放暂停倾斜时非 0） */
  rotation: number
}

interface ParsedLinearTransform {
  rotation: number
  scaleX: number
  scaleY: number
}

function parseLinearTransform(transform: string): ParsedLinearTransform | null {
  if (!transform || transform === 'none') return null
  let values: number[] | null = null
  const matrix2d = /^matrix\(([^)]+)\)$/.exec(transform)
  if (matrix2d) {
    values = matrix2d[1].split(',').map((part) => Number(part.trim()))
  } else {
    const matrix3d = /^matrix3d\(([^)]+)\)$/.exec(transform)
    if (matrix3d) {
      const raw = matrix3d[1].split(',').map((part) => Number(part.trim()))
      // 3D 矩阵的 2D 线性部分：m11,m12,m21,m22 对应 a,b,c,d
      values = [raw[0], raw[1], raw[4], raw[5]]
    }
  }
  if (!values || values.length < 4 || values.some((value) => !Number.isFinite(value))) return null
  const [a, b, c, d] = values
  const scaleX = Math.hypot(a, b)
  const scaleY = Math.hypot(c, d)
  if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY) || scaleX <= 0 || scaleY <= 0) {
    return null
  }
  return { rotation: Math.atan2(b, a), scaleX, scaleY }
}

function parseRadiusPx(value: string): number {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

/**
 * 在歌词页 DOM 中定位「当前可见的封面图」作为袖卡落点。
 *
 * 四套沉浸歌词布局与普通歌词页都通过 LyricsCoverArt 输出 `[data-lyrics-cover-art]`，
 * 因此不需要按样式硬编码选择器。取视口内面积最大的可见封面；找不到（未挂载/尺寸为 0）
 * 时返回 null，调用方退回中央 hero 袖卡。
 */
export function measureAuraLyricsCoverTarget(
  doc: Document | null | undefined = typeof document === 'undefined' ? undefined : document
): AuraCoverTarget | null {
  if (!doc) return null
  const scope: ParentNode = doc.querySelector('[data-lyrics-mode="immersive"]') ?? doc
  const nodes = Array.from(scope.querySelectorAll<HTMLElement>('[data-lyrics-cover-art]'))
  let best: { element: HTMLElement; rect: DOMRect } | null = null
  for (const element of nodes) {
    const rect = element.getBoundingClientRect()
    if (rect.width < 48 || rect.height < 48) continue
    const style =
      typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
        ? window.getComputedStyle(element)
        : null
    if (style && (style.display === 'none' || style.visibility === 'hidden')) continue
    if (!best || rect.width * rect.height > best.rect.width * best.rect.height) {
      best = { element, rect }
    }
  }
  if (!best) return null

  const { element, rect } = best
  let rotation = 0
  let scaleX = 1
  let scaleY = 1
  let radius = 0
  // 用未变换的布局尺寸（offsetWidth/Height）叠加上静态 transform 计算实际显示大小，
  // 而不是直接拿 getBoundingClientRect：歌词页封面刚挂载时会播放一次暂停/播放弹性动画
  // （lg-cover-pop-* 只做居中缩放旋转、不改中心点），包围盒在 780ms 内会忽大忽小；
  // 跳过这段动画的 transform、只取按钮自身的暂停倾斜/缩放，袖卡落点就能一次对齐稳定终态。
  let node: HTMLElement | null = element
  for (let depth = 0; node && depth < 7; depth += 1) {
    const style = window.getComputedStyle(node)
    const animatingCoverPop = (style.animationName ?? '').includes('lg-cover-pop')
    if (!animatingCoverPop) {
      const parsed = parseLinearTransform(style.transform)
      if (parsed) {
        rotation += parsed.rotation
        scaleX *= parsed.scaleX
        scaleY *= parsed.scaleY
      }
      if (radius <= 0) {
        const ownRadius = parseRadiusPx(style.borderTopLeftRadius)
        if (ownRadius > 0) radius = ownRadius * ((scaleX + scaleY) / 2)
      }
    }
    if (node.hasAttribute('data-lyrics-mode') || node === doc.body) break
    node = node.parentElement
  }
  // 归一化到 (-π, π]
  while (rotation > Math.PI) rotation -= Math.PI * 2
  while (rotation <= -Math.PI) rotation += Math.PI * 2

  const layoutWidth = element.offsetWidth || rect.width
  const layoutHeight = element.offsetHeight || rect.height
  const width = Math.max(1, Math.round(layoutWidth * scaleX))
  const height = Math.max(1, Math.round(layoutHeight * scaleY))
  const rotationDeg = Number(((rotation * 180) / Math.PI).toFixed(2))
  return {
    cx: Math.round((rect.left + rect.right) / 2),
    cy: Math.round((rect.top + rect.bottom) / 2),
    width,
    height,
    radius: radius > 0 ? Math.round(radius * 10) / 10 : AURA_MINI_CARD_RADIUS,
    rotation: Math.abs(rotationDeg) < 0.011 ? 0 : rotationDeg,
  }
}

export interface AuraSleeveFrameInput {
  phase: AuraStagePhase
  origin: { originX: number; originY: number }
  /** expanding 下袖卡是否已经起跑（双 rAF 后再切到落点） */
  centered: boolean
  /** lyrics-veil 下幕布是否已完成入场（双 rAF 后从 0 → 1） */
  veilShown: boolean
  /** expanding 下是否已经拿到方向锚点并完成窗口还原 */
  canStart: boolean
  /** 歌词页当前可见封面的几何；找到时袖卡直接落到真实封面位置 */
  target?: AuraCoverTarget | null
}

export interface AuraSleeveFrame {
  visible: boolean
  style: CSSProperties
}

interface SleevePlacement {
  left: string
  top: string
  width: string
  height: string
  opacity: number
  radius: number
  rotation?: number
  scale?: number
}

function formatDeg(value: number | undefined): number {
  if (!value || !Number.isFinite(value)) return 0
  return Number(value.toFixed(2))
}

function formatPx(value: number): string {
  return `${Math.round(value * 10) / 10}px`
}

function placeSleeve({
  left,
  top,
  width,
  height,
  opacity,
  radius,
  rotation = 0,
  scale = 1,
}: SleevePlacement): CSSProperties {
  return {
    left,
    top,
    width,
    height,
    opacity,
    borderRadius: formatPx(radius),
    transform: `translate(-50%, -50%) rotate(${formatDeg(rotation)}deg) scale(${scale})`,
  }
}

function targetPlacement(target: AuraCoverTarget, opacity: number, scale = 1): SleevePlacement {
  return {
    left: formatPx(target.cx),
    top: formatPx(target.cy),
    width: formatPx(target.width),
    height: formatPx(target.height),
    opacity,
    radius: target.radius,
    rotation: target.rotation,
    scale,
  }
}

/**
 * 计算袖卡（延续 Mini 专辑封面的方形卡片）在舞台中的位置与显隐。
 * 纯函数便于单测：
 * - 进入：从 Mini 方向锚点 240px 起跑 → 落到歌词页真实封面（找到 target 时）
 *   或中央 min(420px, 100vmin)；揭示阶段淡出，真实封面就在袖卡正下方；
 * - 退出：幕布淡入时袖卡先精确盖在歌词页真实封面上（不闪不跳），窗口缩回 Mini 后
 *   收束成整张封面；落位阶段淡出交接真实 Mini。
 */
export function resolveAuraSleeveFrame({
  phase,
  origin,
  centered,
  veilShown,
  canStart,
  target = null,
}: AuraSleeveFrameInput): AuraSleeveFrame {
  const heroSize = `min(${AURA_SLEEVE_HERO_MAX}px, 100vmin)`
  const heroFill = (opacity: number, scale = 1): CSSProperties =>
    placeSleeve({
      left: '50%',
      top: '50%',
      width: heroSize,
      height: heroSize,
      opacity,
      radius: AURA_MINI_CARD_RADIUS,
      scale,
    })

  if (phase === 'expanding') {
    if (!canStart) {
      return { visible: false, style: heroFill(0) }
    }
    if (!centered) {
      return {
        visible: true,
        style: placeSleeve({
          left: `${origin.originX * 100}%`,
          top: `${origin.originY * 100}%`,
          width: `${AURA_MINI_CARD_SIZE}px`,
          height: `${AURA_MINI_CARD_SIZE}px`,
          opacity: 1,
          radius: AURA_MINI_CARD_RADIUS,
        }),
      }
    }
    if (target) {
      return { visible: true, style: placeSleeve(targetPlacement(target, 1)) }
    }
    return { visible: true, style: heroFill(1) }
  }

  if (phase === 'lyrics-reveal') {
    // 袖卡与歌词页真实封面重合后直接淡出，不再继续放大盖住歌词
    if (target) {
      return { visible: true, style: placeSleeve(targetPlacement(target, 0)) }
    }
    return { visible: true, style: heroFill(0, 1.12) }
  }

  if (phase === 'lyrics-veil') {
    if (target) {
      return { visible: true, style: placeSleeve(targetPlacement(target, veilShown ? 1 : 0)) }
    }
    return { visible: true, style: heroFill(veilShown ? 1 : 0, veilShown ? 1 : 0.94) }
  }

  if (phase === 'shrinking') {
    if (target) {
      // 窗口还没缩回时保持袖卡贴住歌词封面，避免先在主窗中央闪一下大卡；
      // 一旦视口缩成 240 Mini，animations.css 的小窗媒体查询会立刻接管为「铺满整张小窗」
      return { visible: true, style: placeSleeve(targetPlacement(target, 1)) }
    }
    // 没有封面落点可量时仍按 heroSize 收束（100vmin 在 Mini 视口下正好是整张小窗）
    return { visible: true, style: heroFill(1) }
  }

  // mini-reveal：真实 Mini 已挂载并开始弹性落位，袖卡（正好盖满 Mini）轻放大淡出交接
  return { visible: true, style: heroFill(0, 1.025) }
}
