import { describe, expect, it } from 'vitest'
import type { LyricLine } from '../../../../utils/lyricsParser'
import {
  APPLE_BROWSE_RESUME_MS,
  APPLE_CSS_FOCUS_RATIO,
  APPLE_SWEEP_FEATHER_EM,
  APPLE_SWEEP_FEATHER_MAX_RATIO,
  APPLE_TOKEN_MOTION_PROFILE,
  appleSweepMaskPercent,
  appleTokenHorizontalScale,
  appleTokenTransform,
  clampAppleBrowseTarget,
  computeAppleLineProgress,
  computeAppleRowDepth,
  computeAppleTokenMotion,
  estimateAppleSingingMs,
  estimateAppleSweepDurationMs,
  getAppleLineBeads,
  getAppleSpringParams,
  smoothedTokenLiftProgress,
} from '../appleCssMotion'

const line = (time: number, text: string): LyricLine => ({ time, text })

describe('Apple 歌词 CSS 扫光动效参数', () => {
  it('焦点锚点与默认参数处于 Apple 式偏上布局范围', () => {
    expect(APPLE_CSS_FOCUS_RATIO).toBeGreaterThan(0.25)
    expect(APPLE_CSS_FOCUS_RATIO).toBeLessThan(0.36)
    expect(APPLE_SWEEP_FEATHER_EM).toBeGreaterThan(0.35)
    expect(APPLE_SWEEP_FEATHER_EM).toBeLessThan(0.5)
    expect(APPLE_SWEEP_FEATHER_MAX_RATIO).toBeGreaterThan(0.03)
    expect(APPLE_BROWSE_RESUME_MS).toBe(4000)
  })

  it('扫光进度在起唱前为 0、下一句到达前封顶，并按 offset 提前/延后', () => {
    const current = line(10_000, '一二三四五六七八')
    const next = line(16_000, '下一句')
    expect(computeAppleLineProgress(current, next, 9.5, 0)).toBe(0)
    expect(computeAppleLineProgress(current, next, 10, 0)).toBe(0)
    const mid = computeAppleLineProgress(current, next, 11, 0)
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1)
    expect(computeAppleLineProgress(current, next, 15.99, 0)).toBe(1)
    // 正 offset 代表歌词整体延后：同一时刻进度更小
    expect(computeAppleLineProgress(current, next, 11, 500)).toBeLessThan(mid)
  })

  it('扫光时长受行字数与到下一句间隔约束', () => {
    expect(estimateAppleSingingMs('短')).toBeGreaterThanOrEqual(1100)
    expect(estimateAppleSingingMs('这是一句明显更长的中文歌词内容')).toBeGreaterThan(
      estimateAppleSingingMs('短句')
    )
    expect(estimateAppleSingingMs('Hello world')).toBeLessThan(
      estimateAppleSingingMs('你好世界你好世界')
    )
    // 下一句很近时不会把扫光拖到下一句之后
    const current = line(0, '这是一句很长很长的歌词用于测试')
    const next = line(600, '很快的下一句')
    expect(computeAppleLineProgress(current, next, 0.55, 0)).toBe(1)
  })

  it('慢歌行按到下一句的真实间隔扫光，不再按固定字数快速扫完', () => {
    // 10 个字放在 4.12 秒的乐句里：应接近整个句长，而不是 1.65 秒就全白
    const slow = estimateAppleSweepDurationMs('一杯敬朝阳一杯敬月光', 4120)
    expect(slow).toBeGreaterThan(3500)
    expect(slow).toBeLessThan(4120)
    // 长间奏里的短句：扫光被 2.4 倍字数上限收住，不跟随整段伴奏拖长
    const shortWithBreak = estimateAppleSweepDurationMs('嘿', 12_000)
    expect(shortWithBreak).toBeLessThanOrEqual(2640)
    // 没有下一句时退回字数估算
    expect(estimateAppleSweepDurationMs('你好世界', null)).toBe(estimateAppleSingingMs('你好世界'))

    const current = line(52_260, '一杯敬朝阳一杯敬月光')
    const next = line(56_380, '唤醒我的向往温柔了寒窗')
    // 唱到第 2 秒时应仍在扫光中（旧实现此时已接近全白）
    const progressAt2s = computeAppleLineProgress(current, next, 54.26, 0)
    expect(progressAt2s).toBeGreaterThan(0.4)
    expect(progressAt2s).toBeLessThan(0.7)
    // 下一句前约 0.1 秒已经完成扫光
    expect(computeAppleLineProgress(current, next, 56.25, 0)).toBe(1)
  })

  it('普通 LRC 也按字/词台阶推进：字词边界附近收速，形成逐字扫光节奏', () => {
    const current = line(0, '一二')
    // 无下一句时按字数估算 1100ms，两个字各占 550ms
    const early = computeAppleLineProgress(current, undefined, 0.1, 0)
    const linearAtEarly = 100 / 1100
    expect(early).toBeGreaterThan(0)
    expect(early).toBeLessThan(linearAtEarly * 0.7)
    expect(computeAppleLineProgress(current, undefined, 0.55, 0)).toBeCloseTo(0.5, 2)
    // 第二个字刚开始时同样先慢后快，不会像直线进度一样直接冲到 0.59
    const nextCharStart = computeAppleLineProgress(current, undefined, 0.65, 0)
    expect(nextCharStart).toBeGreaterThan(0.5)
    expect(nextCharStart).toBeLessThan(0.65 / 1.1)
  })

  it('增强 LRC 按真实词时间映射到扫光窗口，词边界与相对权重一致', () => {
    const current: LyricLine = {
      time: 1000,
      text: 'I see',
      words: [
        { time: 1000, text: 'I ', endTime: 1300 },
        { time: 1300, text: 'see', endTime: 1700 },
      ],
    }
    const next = line(3000, 'next')
    // 行距 2000ms -> 扫光窗口 1800ms；原词时间 700ms 按比例压缩
    const wordBoundarySec = (1000 + (300 / 700) * 1800) / 1000
    expect(computeAppleLineProgress(current, next, wordBoundarySec, 0)).toBeCloseTo(
      (0.5 + 0.35) / 2.35,
      2
    )
    const midSecondWord = computeAppleLineProgress(current, next, 2.0, 0)
    expect(midSecondWord).toBeGreaterThan((0.5 + 0.35) / 2.35)
    expect(midSecondWord).toBeLessThan(0.6)
  })

  it('景深随距离单调变模糊、变暗、变小；自己与 active 不受影响', () => {
    expect(computeAppleRowDepth(0, 'active')).toEqual({
      blur: 0,
      opacity: 1,
      scale: 1,
      filtered: false,
    })
    let prev = computeAppleRowDepth(1, 'future')
    expect(prev.blur).toBeGreaterThan(0)
    for (let distance = 2; distance <= 5; distance += 1) {
      const next = computeAppleRowDepth(distance, 'future')
      expect(next.blur).toBeGreaterThanOrEqual(prev.blur)
      expect(next.opacity).toBeLessThanOrEqual(prev.opacity)
      expect(next.scale).toBeLessThanOrEqual(prev.scale)
      prev = next
    }
    expect(computeAppleRowDepth(1, 'future').opacity).toBeGreaterThan(
      computeAppleRowDepth(1, 'past').opacity
    )
  })

  it('远处 / 底部歌词始终保留景深模糊，不会因距离超过 5 行突然变锐', () => {
    for (const distance of [4, 5, 6, 9, 14]) {
      const future = computeAppleRowDepth(distance, 'future')
      const past = computeAppleRowDepth(distance, 'past')
      expect(future.filtered).toBe(true)
      expect(past.filtered).toBe(true)
      expect(future.blur).toBeCloseTo(5.4, 5)
      expect(past.blur).toBeCloseTo(4.8, 5)
    }
    expect(computeAppleRowDepth(0, 'active').filtered).toBe(false)
  })

  it('CSS mask 百分位两端留余量：0 完全透明，1 完全实心，中点对齐行中央', () => {
    expect(appleSweepMaskPercent(0)).toBeCloseTo(-4.5, 5)
    expect(appleSweepMaskPercent(0.5)).toBeCloseTo(50, 5)
    expect(appleSweepMaskPercent(1)).toBeCloseTo(104.5, 5)
    expect(appleSweepMaskPercent(-2)).toBe(appleSweepMaskPercent(0))
    expect(appleSweepMaskPercent(2)).toBe(appleSweepMaskPercent(1))
  })

  it('弹簧参数随下一句间隔缩短而更快收敛，且都保持欠阻尼可回弹', () => {
    const fast = getAppleSpringParams(400)
    const medium = getAppleSpringParams(900)
    const slow = getAppleSpringParams(6000)
    const fallback = getAppleSpringParams(null)
    expect(fast.stiffness).toBeGreaterThan(medium.stiffness)
    expect(medium.stiffness).toBeGreaterThan(slow.stiffness)
    expect(fallback.stiffness).toBeGreaterThan(slow.stiffness)
    for (const params of [fast, medium, slow, fallback]) {
      const ratio = params.damping / (2 * Math.sqrt(params.stiffness * params.mass))
      expect(ratio).toBeGreaterThanOrEqual(0.45)
      expect(ratio).toBeLessThan(1)
    }
  })

  it('浏览目标滚动量被夹在合法范围内', () => {
    expect(clampAppleBrowseTarget(-30, 0, 120)).toBe(0)
    expect(clampAppleBrowseTarget(48, 0, 120)).toBe(48)
    expect(clampAppleBrowseTarget(300, 0, 120)).toBe(120)
  })

  it('当前句切分成字/词节拍，文本不丢失，句末字天然作为重点字', () => {
    const current = line(0, '一二三四')
    const next = line(4000, '下一句')
    const beads = getAppleLineBeads(current, next)
    expect(beads.map((bead) => bead.text).join('')).toBe(current.text)
    expect(beads).toHaveLength(4)
    expect(beads[3].emphasis).toBe(true)
    expect(beads.slice(0, 3).some((bead) => bead.emphasis)).toBe(false)
  })

  it('增强 LRC 中明显更长的词与句末字一起成为重点字', () => {
    const current: LyricLine = {
      time: 0,
      text: '我爱你吗',
      words: [
        { time: 0, text: '我', endTime: 2000 },
        { time: 2000, text: '爱', endTime: 2200 },
        { time: 2200, text: '你', endTime: 2400 },
        { time: 2400, text: '吗', endTime: 2600 },
      ],
    }
    const next = line(4000, '下一句')
    const beads = getAppleLineBeads(current, next)
    expect(beads.map((bead) => bead.text).join('')).toBe(current.text)
    expect(beads[0].emphasis).toBe(true)
    expect(beads[3].emphasis).toBe(true)
  })

  it('中文标点按轻量过渡处理，不参与重点字强调，也不会放大发光', () => {
    const current = line(0, '你好，世界')
    const next = line(4000, '下一句')
    const beads = getAppleLineBeads(current, next)
    expect(beads.map((bead) => bead.text).join('')).toBe(current.text)
    const comma = beads.find((bead) => bead.text === '，')
    expect(comma).toBeDefined()
    expect(comma?.emphasis).toBe(false)
    // 分句标点前的「好」与句末「界」构成两个重音
    expect(beads.find((bead) => bead.text === '好')?.emphasis).toBe(true)
    expect(beads[beads.length - 1].emphasis).toBe(true)

    const at = (comma?.endMs ?? 0) + 40
    const states = computeAppleTokenMotion(beads, at, APPLE_TOKEN_MOTION_PROFILE)
    const commaState = states[beads.findIndex((bead) => bead.text === '，')]
    expect(commaState.scale).toBe(1)
    expect(commaState.glow).toBe(0)
    expect(commaState.liftEm).toBeGreaterThan(0)
  })

  it('句末标点不抢走重点字，重点字仍落在最后一个实字上', () => {
    const current = line(0, '你好世界。')
    const next = line(4000, '下一句')
    const beads = getAppleLineBeads(current, next)
    expect(beads[beads.length - 1].text).toBe('。')
    expect(beads[beads.length - 1].emphasis).toBe(false)
    expect(beads[beads.length - 2].emphasis).toBe(true)
  })

  it('累计上浮经过低通平滑：起步不瞬跳，随时间逐渐托起并收敛到目标高度', () => {
    expect(smoothedTokenLiftProgress(0, 400, 240)).toBe(0)
    const early = smoothedTokenLiftProgress(40, 400, 240)
    const mid = smoothedTokenLiftProgress(200, 400, 240)
    const nearEnd = smoothedTokenLiftProgress(400, 400, 240)
    expect(early).toBeGreaterThan(0)
    expect(early).toBeLessThan(0.02)
    expect(mid).toBeGreaterThan(early)
    expect(nearEnd).toBeGreaterThan(mid)
    expect(nearEnd).toBeLessThan(1)
    expect(smoothedTokenLiftProgress(4000, 400, 240)).toBeCloseTo(1, 2)

    const current = line(0, '一二三四')
    const next = line(4000, '下一句')
    const beads = getAppleLineBeads(current, next)
    const first = beads[0]
    const justAfterStart = computeAppleTokenMotion(beads, 40, APPLE_TOKEN_MOTION_PROFILE)[0]
    const midToken = computeAppleTokenMotion(
      beads,
      first.startMs + (first.endMs - first.startMs) * 0.5,
      APPLE_TOKEN_MOTION_PROFILE
    )[0]
    const afterToken = computeAppleTokenMotion(
      beads,
      first.endMs + 800,
      APPLE_TOKEN_MOTION_PROFILE
    )[0]
    expect(justAfterStart.liftEm).toBeLessThan(APPLE_TOKEN_MOTION_PROFILE.normalLiftEm * 0.12)
    expect(midToken.liftEm).toBeGreaterThan(justAfterStart.liftEm)
    expect(afterToken.liftEm).toBeGreaterThan(midToken.liftEm)
  })

  it('长英文单词放大时横向增量受控，避免吞掉相邻空格；中文单字接近等比放大', () => {
    const longWordScale = appleTokenHorizontalScale(1.07, 'believing')
    expect(longWordScale).toBeGreaterThan(1)
    // 4.5em 宽的英文词，横向增量上限约 0.07 / 4.5
    expect(longWordScale - 1).toBeLessThanOrEqual(0.07 / 4.5 + 1e-6)
    expect(appleTokenHorizontalScale(1.05, '星')).toBeCloseTo(1.05, 5)
    expect(appleTokenHorizontalScale(1.1, '星')).toBeCloseTo(1.07, 5)
    expect(appleTokenHorizontalScale(1, 'believing')).toBe(1)

    const transform = appleTokenTransform({ liftEm: 0.03, scale: 1.07, glow: 0 }, 'believing')
    expect(transform).toContain('translate3d(0, -0.0300em, 0)')
    expect(transform).toMatch(/scale\(1\.01\d+, 1\.0700\)/)
  })

  it('逐字动效：起唱前静止，被扫到的字平滑上浮，重点字放大带柔光，结束后回落保持', () => {
    const current = line(0, '一二三四')
    const next = line(4000, '下一句')
    const beads = getAppleLineBeads(current, next)

    const before = computeAppleTokenMotion(beads, -1, APPLE_TOKEN_MOTION_PROFILE)
    for (const state of before) {
      expect(state).toEqual({ liftEm: 0, scale: 1, glow: 0 })
    }

    const last = beads[beads.length - 1]
    const peakAt =
      last.startMs +
      APPLE_TOKEN_MOTION_PROFILE.emphasisPopMs * APPLE_TOKEN_MOTION_PROFILE.attackRatio
    const peakState = computeAppleTokenMotion(beads, peakAt, APPLE_TOKEN_MOTION_PROFILE)[
      beads.length - 1
    ]
    expect(peakState.scale).toBeGreaterThan(1.06)
    expect(peakState.glow).toBeGreaterThan(0.15)
    expect(peakState.liftEm).toBeGreaterThan(0.015)

    const settled = computeAppleTokenMotion(beads, 30_000, APPLE_TOKEN_MOTION_PROFILE)
    expect(settled[0].liftEm).toBeCloseTo(APPLE_TOKEN_MOTION_PROFILE.normalLiftEm, 3)
    expect(settled[0].scale).toBe(1)
    expect(settled[0].glow).toBe(0)
    expect(settled[beads.length - 1].liftEm).toBeCloseTo(
      APPLE_TOKEN_MOTION_PROFILE.emphasisLiftEm,
      3
    )
    expect(settled[beads.length - 1].scale).toBeGreaterThan(1)
    expect(settled[beads.length - 1].glow).toBe(0)
  })
})
