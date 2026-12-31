import { useEffect, useLayoutEffect, useState, type CSSProperties } from 'react'
import { Disc3 } from 'lucide-react'
import { cn } from '../utils/cn'
import type { MiniExitMotion } from '../utils/miniTransitionMotion'
import {
  AURA_MINI_CARD_SIZE,
  measureAuraLyricsCoverTarget,
  resolveAuraOrigin,
  resolveAuraSleeveFrame,
  type AuraCoverTarget,
  type AuraStagePhase,
} from '../utils/auraTransitionMotion'

interface AuraTransitionStageProps {
  phase: AuraStagePhase
  coverSrc: string | null
  motion: MiniExitMotion | null
  /** expanding 下窗口已还原且方向锚点已知，袖卡可以从 Mini 锚点起跑 */
  canStart: boolean
}

/**
 * Aura Mini ↔ 全屏歌词的全屏过渡舞台：
 * - 模糊封面幕布负责撑住系统窗口换形（不露透明桌面、不闪黑）；
 * - 袖卡延续 Mini 的专辑封面（240px 圆角方卡），进入时从 Mini 所在方向滑到歌词页
 *   真实封面的位置与大小（读取 `[data-lyrics-cover-art]` 几何），与真实封面重合后再淡出；
 *   退出时袖卡先精确盖在真实封面上，随窗口缩回 Mini 收束成整张封面，再交给真实 Mini 弹性落位。
 * 全程只动 transform / opacity / 单个袖卡的几何，避免整屏 filter 动画。
 */
export default function AuraTransitionStage({
  phase,
  coverSrc,
  motion,
  canStart,
}: AuraTransitionStageProps) {
  const origin = resolveAuraOrigin(motion)
  const [centered, setCentered] = useState(false)
  const [veilShown, setVeilShown] = useState(false)
  // 退出时舞台随歌词界面新挂载：首帧就量好歌词封面落点，避免先以居中兜底帧触发 transform 过渡
  const [target, setTarget] = useState<AuraCoverTarget | null>(() =>
    phase === 'lyrics-veil' ? measureAuraLyricsCoverTarget() : null
  )

  // 进入时歌词刚挂载：在绘制前量取歌词页真实封面的稳定落点（退回时可刷新落点）
  useLayoutEffect(() => {
    if (phase === 'expanding') {
      if (!canStart) {
        setTarget(null)
        return
      }
      setTarget(measureAuraLyricsCoverTarget())
      return
    }
    if (phase === 'lyrics-veil') {
      setTarget(measureAuraLyricsCoverTarget())
    }
  }, [phase, canStart])

  // 进入阶段：袖卡先以 Mini 尺寸挂在方向锚点，双 rAF 后切到落点，保证首帧可过渡
  useEffect(() => {
    if (phase !== 'expanding' || !canStart) return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setCentered(true))
    })
    return () => {
      cancelAnimationFrame(first)
      if (second) cancelAnimationFrame(second)
    }
  }, [phase, canStart])

  // 退出阶段：幕布先在歌词上淡入，同时袖卡在真实封面上从透明浮现（位置完全重合，不产生跳动）
  useEffect(() => {
    if (phase !== 'lyrics-veil') return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setVeilShown(true))
    })
    return () => {
      cancelAnimationFrame(first)
      if (second) cancelAnimationFrame(second)
    }
  }, [phase])

  const sleeve = resolveAuraSleeveFrame({ phase, origin, centered, veilShown, canStart, target })
  const washOpacity =
    phase === 'expanding' || phase === 'shrinking'
      ? 1
      : phase === 'lyrics-veil'
        ? veilShown
          ? 1
          : 0
        : 0

  const washStyle: CSSProperties = { opacity: washOpacity }

  return (
    <div
      data-aura-transition-stage
      data-aura-stage-phase={phase}
      aria-hidden="true"
      className={cn(
        'fixed inset-0 z-[9999] overflow-hidden',
        phase === 'mini-reveal' ? 'pointer-events-none' : 'pointer-events-auto'
      )}
    >
      <div
        data-aura-stage-wash
        className="pointer-events-none absolute inset-0 bg-[#09090b]"
        style={washStyle}
      >
        {coverSrc ? (
          <img
            data-aura-stage-wash-img
            src={coverSrc}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-80 blur-2xl"
          />
        ) : null}
        <div className="pointer-events-none absolute inset-0 bg-black/35" />
      </div>

      {sleeve.visible ? (
        <div
          data-aura-stage-sleeve
          className="pointer-events-none absolute overflow-hidden bg-[var(--surface-2)] shadow-[0_26px_80px_-28px_rgba(0,0,0,0.82)]"
          style={sleeve.style}
        >
          {coverSrc ? (
            <img
              src={coverSrc}
              alt=""
              draggable={false}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <div
              className="flex h-full w-full items-center justify-center"
              style={{
                background:
                  'linear-gradient(145deg, color-mix(in srgb, var(--primary-color) 42%, transparent), rgb(28, 28, 33))',
              }}
            >
              <Disc3
                className="opacity-60"
                size={Math.max(40, AURA_MINI_CARD_SIZE * 0.21)}
                strokeWidth={1.5}
                style={{ color: 'rgba(255, 255, 255, 0.72)' }}
              />
            </div>
          )}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-white/[0.08] ring-inset"
          />
        </div>
      ) : null}
    </div>
  )
}
