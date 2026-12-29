import { describe, expect, it } from 'vitest'
import type { LyricLine } from '../../../../utils/lyricsParser'
import {
  APPLE_BROWSE_RESUME_MS,
  APPLE_CSS_FOCUS_RATIO,
  APPLE_CSS_TILT_DEPTH_PROFILE,
  APPLE_CSS_TILT_DEPTH_PROFILE_FINAL,
  APPLE_CSS_TILT_PLANE_PROFILE,
  APPLE_SWEEP_FEATHER_EM,
  APPLE_SWEEP_FEATHER_MAX_RATIO,
  APPLE_TOKEN_MOTION_PROFILE,
  appleEdgeWaveScaleDelta,
  appleSweepMaskPercent,
  appleTokenTransform,
  appleUprightSettle,
  clampAppleBrowseTarget,
  computeAppleLineProgress,
  computeAppleRowDepth,
  computeAppleGlyphSweepFractions,
  computeAppleRowSweeps,
  computeAppleTiltMotion,
  computeAppleTokenMotion,
  createApplePlaybackClock,
  estimateAppleSingingMs,
  estimateAppleSweepDurationMs,
  getAppleLineBeads,
  getAppleLineGlyphs,
  getAppleSpringParams,
  groupAppleVisualRowWidths,
  appleCriticallyDamped,
  appleWaveGlowEnvelope,
  appleWaveProgress,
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

  it('扫光沿行扫光窗口线性连续推进：字词边界不减速停顿，避免蜗牛式一顿一顿', () => {
    const current = line(0, '一二')
    // 无下一句时按字数估算 1100ms；进度随时长线性增长，不在字边界用 smoothstep 收速
    expect(computeAppleLineProgress(current, undefined, 0.1, 0)).toBeCloseTo(100 / 1100, 5)
    expect(computeAppleLineProgress(current, undefined, 0.55, 0)).toBeCloseTo(0.5, 5)
    expect(computeAppleLineProgress(current, undefined, 0.65, 0)).toBeCloseTo(650 / 1100, 5)
    expect(computeAppleLineProgress(current, undefined, 1.0, 0)).toBeCloseTo(1000 / 1100, 5)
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
    // 行距 2000ms -> 扫光窗口 1800ms；词边界按真实时间比例落入线性扫光进度
    const wordBoundarySec = (1000 + (300 / 700) * 1800) / 1000
    expect(computeAppleLineProgress(current, next, wordBoundarySec, 0)).toBeCloseTo(300 / 700, 3)
    const midSecondWord = computeAppleLineProgress(current, next, 2.0, 0)
    expect(midSecondWord).toBeGreaterThan(300 / 700)
    expect(midSecondWord).toBeLessThan(0.6)
  })

  it('折行多视觉行按阅读顺序接力推进：上一行未扫完，下一行进度始终为 0', () => {
    // 一行半：第一视觉行宽 300，第二视觉行宽 150
    expect(computeAppleRowSweeps([300, 150], 0)).toEqual([0, 0])
    const early = computeAppleRowSweeps([300, 150], 0.3)
    expect(early[0]).toBeCloseTo(135 / 300, 4)
    expect(early[1]).toBe(0)
    // 第一行扫完的临界点：第二行才刚起步
    expect(computeAppleRowSweeps([300, 150], 300 / 450)[0]).toBeCloseTo(1, 4)
    expect(computeAppleRowSweeps([300, 150], 300 / 450)[1]).toBeCloseTo(0, 4)
    const late = computeAppleRowSweeps([300, 150], 0.8)
    expect(late[0]).toBe(1)
    expect(late[1]).toBeCloseTo((360 - 300) / 150, 4)
    expect(computeAppleRowSweeps([300, 150], 1)).toEqual([1, 1])
    // 单视觉行保持原样
    expect(computeAppleRowSweeps([300], 0.42)).toEqual([0.42])
  })

  it('token 布局盒子按视觉行分组并累计每行宽度，忽略逐字 transform', () => {
    const boxes = [
      { top: 0, left: 0, width: 60 },
      { top: 0, left: 60, width: 60 },
      { top: 0, left: 120, width: 60 },
      { top: 56, left: 0, width: 60 },
      { top: 56, left: 60, width: 30 },
    ]
    expect(groupAppleVisualRowWidths(boxes, 12)).toEqual([180, 90])
    expect(groupAppleVisualRowWidths([], 12)).toEqual([1])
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

  it('当前句切分成字/词节拍，文本不丢失，句末字不再强制作为重点字', () => {
    const current = line(0, '一二三四')
    const next = line(4000, '下一句')
    const beads = getAppleLineBeads(current, next)
    expect(beads.map((bead) => bead.text).join('')).toBe(current.text)
    expect(beads).toHaveLength(4)
    expect(beads.some((bead) => bead.emphasis)).toBe(false)
  })

  it('增强 LRC 中明显更长的词成为重点字，句末字不再强制重音', () => {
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
    expect(beads[3].emphasis).toBe(false)
  })

  it('中文标点按轻量过渡处理，不参与重点字强调，也不会放大发光', () => {
    const current = line(0, '你好，世界')
    const next = line(4000, '下一句')
    const beads = getAppleLineBeads(current, next)
    expect(beads.map((bead) => bead.text).join('')).toBe(current.text)
    const comma = beads.find((bead) => bead.text === '，')
    expect(comma).toBeDefined()
    expect(comma?.emphasis).toBe(false)
    // 分句标点前的「好」作为句中重音，句末「界」不再强制加重点
    expect(beads.find((bead) => bead.text === '好')?.emphasis).toBe(true)
    expect(beads[beads.length - 1].emphasis).toBe(false)

    const at = (comma?.endMs ?? 0) + 40
    const glyphs = getAppleLineGlyphs(current, next)
    const states = computeAppleTokenMotion(glyphs, at, APPLE_TOKEN_MOTION_PROFILE)
    const commaState = states[glyphs.findIndex((glyph) => glyph.text === '，')]
    expect(commaState.scale).toBe(1)
    expect(commaState.glow).toBe(0)
    expect(commaState.liftEm).toBeGreaterThan(0)
  })

  it('句末标点与句末实字都不再强制重点，避免收尾突然跳一下', () => {
    const current = line(0, '你好世界。')
    const next = line(4000, '下一句')
    const beads = getAppleLineBeads(current, next)
    expect(beads[beads.length - 1].text).toBe('。')
    expect(beads[beads.length - 1].emphasis).toBe(false)
    expect(beads[beads.length - 2].emphasis).toBe(false)
  })

  it('大波长行波：光越过一个字宽只完成约四成，随后仍沿同一波坡连续上升约 4 个字宽', () => {
    const profile = APPLE_TOKEN_MOTION_PROFILE
    expect(appleCriticallyDamped(0)).toBe(0)
    expect(appleCriticallyDamped(-1)).toBe(0)
    expect(appleCriticallyDamped(1)).toBeCloseTo(1 - 2 * Math.exp(-1), 6)
    expect(appleWaveProgress(0, profile)).toBe(0)
    expect(appleWaveProgress(-0.2, profile)).toBe(0)
    expect(appleWaveProgress(0.05, profile)).toBeGreaterThan(0)
    // 光到字中心 20%，离开右缘（1em）按 0.20 + 0.24 × 0.5 = 0.32 继续上升
    expect(appleWaveProgress(0.5, profile)).toBeCloseTo(profile.waveFrontProgress, 5)
    expect(appleWaveProgress(1, profile)).toBeCloseTo(
      profile.waveFrontProgress + profile.waveSlopePerEm * 0.5,
      5
    )

    const glyph = { text: '光', startMs: 1000, endMs: 1300, emphasis: false, beadIndex: 0 }
    const at = (elapsed: number) => computeAppleTokenMotion([glyph], 1000 + elapsed, profile)[0]
    const expectedWave = appleWaveProgress(1, profile)
    // 光离开右缘（elapsed=300ms）时只完成约 32%，仍保持后续约 3.5 个字宽的连续上升
    const atLightLeave = at(300)
    expect(atLightLeave.liftEm / profile.normalLiftEm).toBeCloseTo(expectedWave, 5)
    expect(expectedWave).toBeGreaterThan(0.25)
    expect(expectedWave).toBeLessThan(0.45)
    expect((atLightLeave.scaleY! - 1) / profile.normalScaleY).toBeCloseTo(expectedWave, 5)
    const oneGlyphLater = at(600)
    expect(oneGlyphLater.liftEm / profile.normalLiftEm).toBeCloseTo(
      appleWaveProgress(2, profile),
      5
    )
    expect(oneGlyphLater.liftEm).toBeGreaterThan(atLightLeave.liftEm)
    expect(oneGlyphLater.liftEm / profile.normalLiftEm).toBeLessThan(0.7)

    // 全程位移单调上升、纵向伸长单调上升、横向收窄单调加深，没有任何下落/回弹
    let last = { lift: 0, scaleY: 1, scale: 1 }
    for (const elapsed of [0, 20, 50, 100, 150, 200, 300, 450, 600, 900, 1200, 1800, 2400, 3600]) {
      const state = at(elapsed)
      expect(state.liftEm).toBeGreaterThanOrEqual(last.lift - 1e-9)
      expect(state.scaleY!).toBeGreaterThanOrEqual(last.scaleY - 1e-9)
      expect(state.scale).toBeLessThanOrEqual(last.scale + 1e-9)
      last = { lift: state.liftEm, scaleY: state.scaleY!, scale: state.scale }
    }
    const held = at(6000)
    const later = at(10_000)
    expect(held.liftEm).toBeCloseTo(profile.normalLiftEm, 5)
    expect(held.scale).toBeCloseTo(1 + profile.normalScale, 5)
    expect(held.scaleY).toBeCloseTo(1 + profile.normalScaleY, 5)
    expect(later.liftEm).toBeCloseTo(held.liftEm, 6)
    expect(later.scale).toBeCloseTo(held.scale, 6)
    expect(later.scaleY).toBeCloseTo(held.scaleY!, 6)
    expect(appleTokenTransform(held, '光')).toBe(
      'translate3d(0, -0.0680em, 0) scale(0.9850, 1.1550)'
    )

    // 柔光与扫光/波坡同相位：字左缘为 0，字中心约 68%，光离开右缘达峰，之后沿波坡拖尾衰减
    expect(at(0).glow).toBe(0)
    expect(at(1).glow).toBeLessThan(0.001)
    expect(at(150).glow / profile.normalGlowAlpha).toBeGreaterThan(0.6)
    const glowAtExit = at(300).glow / profile.normalGlowAlpha
    const glowOneLater = at(600).glow / profile.normalGlowAlpha
    expect(glowAtExit).toBeCloseTo(appleWaveGlowEnvelope(1, profile.glowPeakEm), 5)
    expect(glowOneLater).toBeLessThan(glowAtExit)
    expect(at(6000).glow).toBeLessThan(0.001)
  })

  it('大波长邻字耦合：同一时刻紧跟光后的 4 个邻字均匀处在波坡不同高度，首字起唱无预抬', () => {
    const profile = APPLE_TOKEN_MOTION_PROFILE
    const current = line(0, '把每一个字都轻轻拉长')
    const next = line(8000, '下一句')
    const glyphs = getAppleLineGlyphs(current, next)
    const durationMs = estimateAppleSweepDurationMs(current.text, next.time - current.time)
    const sliceMs = durationMs / glyphs.length

    // 起唱瞬间所有字形严格从 0 开始，不会因为大波长预备抬升而突然跳起
    const atStart = computeAppleTokenMotion(glyphs, 0, profile)
    for (const state of atStart) {
      expect(state).toEqual({ liftEm: 0, scale: 1, scaleY: 1, glow: 0 })
    }

    // 光刚好离开第 5 个字右缘时：该字约 32%，前 4 个字沿同一波坡依次更高且都在上升
    const target = glyphs[4]
    const time = target.endMs
    const states = computeAppleTokenMotion(glyphs, time, profile)
    const ratio = (index: number) => states[index].liftEm / profile.normalLiftEm
    expect(ratio(4)).toBeCloseTo(appleWaveProgress(1, profile), 2)
    expect(ratio(3)).toBeCloseTo(appleWaveProgress(2, profile), 2)
    expect(ratio(2)).toBeCloseTo(appleWaveProgress(3, profile), 2)
    expect(ratio(4)).toBeLessThan(0.4)
    expect(ratio(3)).toBeGreaterThan(ratio(4))
    expect(ratio(2)).toBeGreaterThan(ratio(3))
    expect(ratio(1)).toBeGreaterThan(ratio(2))
    for (const index of [2, 3, 4]) {
      expect(ratio(index)).toBeLessThan(0.97)
      const before = computeAppleTokenMotion(glyphs, time, profile)[index]
      const after = computeAppleTokenMotion(glyphs, time + 30, profile)[index]
      expect(after.liftEm).toBeGreaterThan(before.liftEm)
      expect(after.scaleY!).toBeGreaterThan(before.scaleY!)
    }
    // 同一时刻至少 3 个相邻字位于 (5%, 95%) 的活跃变形区间，而不是只有一个字在动
    const active = states.slice(0, 5).filter((state) => {
      const r = state.liftEm / profile.normalLiftEm
      return r > 0.05 && r < 0.95
    })
    expect(active.length).toBeGreaterThanOrEqual(3)
    // 波坡每跨一个相邻字的高度差保持接近均匀（约 20–25% 单字总升幅），没有孤立单字跳起后拖一小截
    expect(ratio(2) - ratio(3)).toBeGreaterThan(0.15)
    expect(ratio(3) - ratio(4)).toBeGreaterThan(0.15)
    expect(ratio(1) - ratio(2)).toBeGreaterThan(0.05)
    // 每个字的字顶（位移 + 纵向拉长）在字序上形成连续递减波坡
    const topEm = (index: number) => states[index].liftEm + 1.18 * ((states[index].scaleY ?? 1) - 1)
    expect(topEm(1)).toBeGreaterThan(topEm(2))
    expect(topEm(2)).toBeGreaterThan(topEm(3))
    expect(topEm(3)).toBeGreaterThan(topEm(4))
    expect(topEm(4)).toBeGreaterThan(0)
    expect(sliceMs).toBeGreaterThan(150)
  })

  it('光和字共用同一扫光坐标：逐字起止按字宽比例，不受原始词时长漂移影响', () => {
    const enhanced: LyricLine = {
      time: 0,
      text: '把每一个字都轻轻拉长',
      words: [
        { time: 0, endTime: 300, text: '把' },
        { time: 300, endTime: 6000, text: '每一个字都轻轻拉长' },
      ],
    }
    const next = line(8000, '下一句')
    const glyphs = getAppleLineGlyphs(enhanced, next)
    const durationMs = estimateAppleSweepDurationMs(enhanced.text, next.time - enhanced.time)
    expect(glyphs[0].startMs).toBeCloseTo(0, 5)
    expect(glyphs[glyphs.length - 1].endMs).toBeCloseTo(durationMs, 5)
    // 全为同宽汉字：每个字的过光窗口相等，不受原始「把 300ms、其余 5700ms」影响
    const slice = glyphs[0].endMs - glyphs[0].startMs
    for (let i = 0; i < glyphs.length; i += 1) {
      expect(glyphs[i].endMs - glyphs[i].startMs).toBeCloseTo(slice, 5)
      if (i > 0) expect(glyphs[i].startMs).toBeCloseTo(glyphs[i - 1].endMs, 5)
    }

    const target = glyphs[4]
    const before = computeAppleTokenMotion(
      glyphs,
      target.startMs - 1,
      APPLE_TOKEN_MOTION_PROFILE
    )[4]
    const after = computeAppleTokenMotion(glyphs, target.startMs + 1, APPLE_TOKEN_MOTION_PROFILE)[4]
    expect(before.liftEm).toBe(0)
    expect(after.liftEm).toBeGreaterThan(0)

    // 光走到该字中间时，该字正在被拉长，前一个字也还在继续收尾 —— 连续重叠而不是一字一跳
    const mid = computeAppleTokenMotion(
      glyphs,
      (target.startMs + target.endMs) / 2,
      APPLE_TOKEN_MOTION_PROFILE
    )
    expect(mid[4].liftEm).toBeGreaterThan(0)
    expect(mid[4].scaleY!).toBeLessThan(1 + APPLE_TOKEN_MOTION_PROFILE.normalScaleY)
    expect(mid[3].liftEm).toBeGreaterThan(0)
    expect(mid[3].liftEm).toBeLessThan(APPLE_TOKEN_MOTION_PROFILE.normalLiftEm)
    expect(mid[3].scaleY!).toBeLessThan(1 + APPLE_TOKEN_MOTION_PROFILE.normalScaleY)
    expect(mid[3].liftEm).toBeGreaterThan(mid[4].liftEm)
    // 前一个字仍在上升（速度为正），不是已经停稳后下一个字才启动
    const prevA = computeAppleTokenMotion(glyphs, target.startMs, APPLE_TOKEN_MOTION_PROFILE)[3]
    const prevB = computeAppleTokenMotion(
      glyphs,
      target.startMs + 20,
      APPLE_TOKEN_MOTION_PROFILE
    )[3]
    expect(prevB.liftEm).toBeGreaterThan(prevA.liftEm)
  })

  it('DOM 实测字形盒子映射到与分行 mask 同一套 0–1 扫光分数', () => {
    const boxes = [
      { top: 100, left: 0, width: 100 },
      { top: 100, left: 100, width: 100 },
      { top: 150, left: 0, width: 100 },
    ]
    expect(groupAppleVisualRowWidths(boxes, 10)).toEqual([200, 100])
    const fractions = computeAppleGlyphSweepFractions(boxes, 10)
    expect(fractions).not.toBeNull()
    expect(fractions![0]).toEqual({ startFraction: 0, endFraction: 1 / 3 })
    expect(fractions![1].startFraction).toBeCloseTo(1 / 3, 6)
    expect(fractions![1].endFraction).toBeCloseTo(2 / 3, 6)
    expect(fractions![2].startFraction).toBeCloseTo(2 / 3, 6)
    expect(fractions![2].endFraction).toBeCloseTo(1, 6)
    // progress=0.5 时 mask 第一视觉行走到 75%（150px），正落在第二个字的中点
    const sweeps = computeAppleRowSweeps([200, 100], 0.5)
    expect(sweeps[0]).toBeCloseTo(0.75, 6)
    expect(sweeps[1]).toBe(0)
    const second = fractions![1]
    const midFraction = (second.startFraction + second.endFraction) / 2
    expect(midFraction).toBeCloseTo(0.5, 6)
    // 无布局（jsdom 全 0 宽）或空输入时回退
    expect(computeAppleGlyphSweepFractions([{ top: 0, left: 0, width: 0 }])).toBeNull()
    expect(computeAppleGlyphSweepFractions([])).toBeNull()
  })

  it('增强 LRC 多字词按字形宽度依次过光：相邻字共享光前沿且尾巴重叠', () => {
    const enhanced: LyricLine = {
      time: 0,
      text: '窗台夜色',
      words: [
        { time: 0, endTime: 500, text: '窗台' },
        { time: 500, endTime: 2500, text: '夜色' },
      ],
    }
    const next = line(4000, '下一句')
    const glyphs = getAppleLineGlyphs(enhanced, next)
    expect(glyphs.map((glyph) => glyph.text).join('')).toBe(enhanced.text)
    expect(glyphs[0].text).toBe('窗')
    expect(glyphs[1].text).toBe('台')
    expect(glyphs[0].startMs).toBeLessThan(glyphs[1].startMs)
    expect(glyphs[1].startMs).toBeCloseTo(glyphs[0].endMs, 5)
    expect(glyphs[1].endMs).toBeCloseTo(glyphs[2].startMs, 5)
    expect(glyphs[0].beadIndex).toBe(0)
    expect(glyphs[2].beadIndex).toBe(1)
    // 原始词时长差异极大（500 vs 2000ms），但四字等宽应分到相等的过光窗口
    const slice = glyphs[0].endMs - glyphs[0].startMs
    expect(glyphs[2].endMs - glyphs[2].startMs).toBeCloseTo(slice, 5)

    const firstQuarter = glyphs[0].startMs + slice * 0.25
    const states = computeAppleTokenMotion(glyphs, firstQuarter, APPLE_TOKEN_MOTION_PROFILE)
    expect(states[0].liftEm).toBeGreaterThan(0)
    expect(states[1].liftEm).toBe(0)
    const secondEarly = glyphs[1].startMs + slice * 0.1
    const leading = computeAppleTokenMotion(glyphs, secondEarly, APPLE_TOKEN_MOTION_PROFILE)
    expect(leading[0].scaleY!).toBeGreaterThan(leading[1].scaleY!)
    expect(leading[0].liftEm).toBeGreaterThan(leading[1].liftEm)
    expect(leading[0].liftEm).toBeLessThan(APPLE_TOKEN_MOTION_PROFILE.normalLiftEm)
  })

  it('逐字动效：起唱前静止，柔光与扫光同相位，普通字带随行柔光，句末不突然跳一下', () => {
    // 「你好，世界」：逗号前的「好」是句中重音，句末「界」只做普通上浮
    const current = line(0, '你好，世界')
    const next = line(4000, '下一句')
    const glyphs = getAppleLineGlyphs(current, next)
    const profile = APPLE_TOKEN_MOTION_PROFILE

    const before = computeAppleTokenMotion(glyphs, -1, profile)
    for (const state of before) {
      expect(state).toEqual({ liftEm: 0, scale: 1, scaleY: 1, glow: 0 })
    }

    const emphasisIndex = glyphs.findIndex((glyph) => glyph.emphasis)
    expect(emphasisIndex).toBeGreaterThanOrEqual(0)
    expect(emphasisIndex).toBeLessThan(glyphs.length - 1)
    const emphasis = glyphs[emphasisIndex]
    const sweepMs = emphasis.endMs - emphasis.startMs
    const at = (elapsed: number) =>
      computeAppleTokenMotion(glyphs, emphasis.startMs + elapsed, profile)[emphasisIndex]
    // 光触到字左缘开始起柔光，光离开右缘附近达峰（与扫光/波坡最快处同一相位），之后沿波坡拖尾衰减
    expect(at(0).glow).toBe(0)
    expect(at(sweepMs / 2).glow).toBeGreaterThan(profile.emphasisGlowAlpha * 0.6)
    expect(at(sweepMs / 2).glow).toBeLessThan(profile.emphasisGlowAlpha)
    const glowAtExit = at(sweepMs).glow
    expect(glowAtExit).toBeCloseTo(profile.emphasisGlowAlpha, 2)
    expect(glowAtExit).toBeGreaterThan(at(sweepMs / 2).glow)
    expect(at(sweepMs * 2).glow).toBeLessThan(glowAtExit * 0.6)
    expect(at(sweepMs * 4).glow).toBeLessThan(glowAtExit * 0.1)
    expect(at(10_000).glow).toBeLessThan(0.001)
    // 普通字也有随行柔光，峰值小于重音字
    const normalIndex = glyphs.findIndex((glyph) => !glyph.emphasis && /[\p{L}]/u.test(glyph.text))
    const normalGlyph = glyphs[normalIndex]
    const normalCenter = computeAppleTokenMotion(
      glyphs,
      (normalGlyph.startMs + normalGlyph.endMs) / 2,
      profile
    )[normalIndex]
    expect(normalCenter.glow).toBeGreaterThan(profile.normalGlowAlpha * 0.6)
    expect(normalCenter.glow).toBeLessThan(profile.emphasisGlowAlpha)

    // 标点只保留上浮，不缩放、不发光；普通字稳定在普通档；句末字与普通字完全一致
    const settled = computeAppleTokenMotion(glyphs, 30_000, profile)
    const commaIndex = glyphs.findIndex((glyph) => glyph.text === '，')
    expect(settled[commaIndex].scale).toBe(1)
    expect(settled[commaIndex].scaleY).toBe(1)
    expect(settled[commaIndex].glow).toBe(0)
    expect(settled[commaIndex].liftEm).toBeCloseTo(profile.normalLiftEm, 4)
    expect(settled[emphasisIndex].liftEm).toBeCloseTo(profile.emphasisLiftEm, 4)
    expect(settled[emphasisIndex].scale).toBeCloseTo(1 + profile.emphasisScale, 4)
    expect(settled[emphasisIndex].scaleY).toBeCloseTo(1 + profile.emphasisScaleY, 4)
    expect(settled[0].liftEm).toBeCloseTo(profile.normalLiftEm, 4)
    expect(settled[0].scale).toBeCloseTo(1 + profile.normalScale, 4)
    expect(settled[0].scaleY).toBeCloseTo(1 + profile.normalScaleY, 4)
    expect(settled[0].glow).toBeLessThan(0.001)
    const last = glyphs[glyphs.length - 1]
    expect(last.emphasis).toBe(false)
    expect(settled[glyphs.length - 1].liftEm).toBeCloseTo(profile.normalLiftEm, 4)
    expect(settled[glyphs.length - 1].scaleY).toBeCloseTo(1 + profile.normalScaleY, 4)
  })
})

describe('Apple 播放时间平滑时钟', () => {
  it('进度事件带到达抖动时，帧间时间保持单调平滑推进，不出现每 200ms 一跳', () => {
    const clock = createApplePlaybackClock()
    let last = clock.sample(0, 0, true)
    let maxStep = 0
    let minStep = Number.POSITIVE_INFINITY
    let eventIndex = 0
    let nextEventAt = 198 // 事件到达间隔在 200ms 附近 ±6ms 抖动
    let raw = 0
    for (let ms = 1000 / 60; ms <= 3200; ms += 1000 / 60) {
      if (ms >= nextEventAt) {
        eventIndex += 1
        // 音频真实位置比事件到达略早（模拟 4~8ms 的测量 / IPC 延迟）
        const latency = 4 + (eventIndex % 3) * 2
        raw = Math.max(0, (nextEventAt - latency) / 1000)
        nextEventAt += 200 + (eventIndex % 2 === 0 ? 3 : -4)
      }
      const now = clock.sample(ms, raw, true)
      const step = now - last
      expect(step).toBeGreaterThan(0)
      maxStep = Math.max(maxStep, step)
      minStep = Math.min(minStep, step)
      last = now
    }
    expect(maxStep - minStep).toBeLessThan(0.01)
    expect(Math.abs(last - raw)).toBeLessThan(0.03)
  })

  it('暂停对齐真实进度，明显前跳 / 回跳（seek）直接对齐，不把跳变当抖动慢慢吸收', () => {
    const clock = createApplePlaybackClock()
    expect(clock.sample(0, 10, true)).toBe(10)
    const playing = clock.sample(16, 10.016, true)
    expect(playing).toBeCloseTo(10.016, 5)

    expect(clock.sample(300, 12, true)).toBe(12)
    expect(clock.sample(316, 12.016, true)).toBeCloseTo(12.016, 5)

    expect(clock.sample(400, 5, true)).toBe(5)
    expect(clock.sample(500, 7.5, false)).toBe(7.5)
    // 从暂停恢复：首帧对齐后继续平滑推进
    expect(clock.sample(600, 7.5, true)).toBe(7.5)
    expect(clock.sample(616, 7.516, true)).toBeCloseTo(7.516, 4)
  })
})

describe('6-1-1 / 6-1-2 倾斜扶正动效', () => {
  it('回正响应从 1 出发，过零后轻微反向过冲并最终严格归零', () => {
    expect(appleUprightSettle(0, 420, 0.5)).toBe(1)
    expect(appleUprightSettle(-10, 420, 0.5)).toBe(1)
    // 约 0.58 × settleMs 第一次过零，随后反向过冲回摆
    expect(appleUprightSettle(420 * 0.58, 420, 0.5)).toBeCloseTo(0, 4)
    const samples = Array.from({ length: 120 }, (_, i) => appleUprightSettle(i * 10, 420, 0.5))
    expect(Math.min(...samples)).toBeLessThan(-0.12)
    expect(Math.min(...samples)).toBeGreaterThan(-0.2)
    expect(Math.max(...samples)).toBeLessThanOrEqual(1)
    expect(appleUprightSettle(420 * 2.6, 420, 0.5)).toBe(0)
    expect(appleUprightSettle(5000, 420, 0.5)).toBe(0)
  })

  it('平面档逐字降低倾斜→扶正→过冲归零，全程无上浮与纵向拉伸', () => {
    const current = line(1000, '一二三四')
    const next = line(6000, '下一句')
    const glyphs = getAppleLineGlyphs(current, next)
    expect(glyphs.length).toBe(4)
    const before = computeAppleTiltMotion(glyphs, 900, APPLE_CSS_TILT_PLANE_PROFILE)
    expect(before[0].skewDeg).toBeCloseTo(
      APPLE_CSS_TILT_PLANE_PROFILE.backgroundSkewDeg * APPLE_CSS_TILT_PLANE_PROFILE.activeTiltRatio,
      3
    )
    expect(before[0].liftEm).toBe(0)
    expect(before[0].scaleY).toBe(1)

    // 光扫过首字后：首字已开始回正，尚未被光照到的末字保持降低后的起始倾斜
    const start0 = glyphs[0].startMs
    const during = computeAppleTiltMotion(
      glyphs,
      start0 + APPLE_CSS_TILT_PLANE_PROFILE.settleMs * 0.5,
      APPLE_CSS_TILT_PLANE_PROFILE
    )
    expect(Math.abs(during[0].skewDeg ?? 0)).toBeLessThan(Math.abs(before[0].skewDeg ?? 0))
    expect(during[3].skewDeg).toBeCloseTo(before[3].skewDeg ?? 0, 3)

    const settled = computeAppleTiltMotion(
      glyphs,
      glyphs[glyphs.length - 1].startMs + APPLE_CSS_TILT_PLANE_PROFILE.settleMs * 3,
      APPLE_CSS_TILT_PLANE_PROFILE
    )
    for (const state of settled) {
      expect(state.skewDeg).toBe(0)
      expect(state.liftEm).toBe(0)
      expect(state.scale).toBe(1)
      expect(state.scaleY).toBe(1)
    }
    expect(appleTokenTransform(settled[0], glyphs[0].text)).toBe('')
  })

  it('3D 档使用 rotateX 后仰扶正，平面档与 3D 档 transform 各自只含对应轴', () => {
    const current = line(1000, '一二三四')
    const next = line(6000, '下一句')
    const glyphs = getAppleLineGlyphs(current, next)
    const plane = computeAppleTiltMotion(glyphs, 800, APPLE_CSS_TILT_PLANE_PROFILE)[0]
    const planeTransform = appleTokenTransform(plane, glyphs[0].text)
    expect(planeTransform).toContain('skewX(')
    expect(planeTransform).not.toContain('rotateX(')

    const depth = computeAppleTiltMotion(glyphs, 800, APPLE_CSS_TILT_DEPTH_PROFILE)[0]
    const depthTransform = appleTokenTransform(depth, glyphs[0].text)
    expect(depthTransform).toContain('perspective(900px) rotateX(')
    expect(depthTransform).not.toContain('skewX(')
    expect(depth.rotateXDeg).not.toBe(0)
    expect(depth.skewDeg).toBe(0)
  })

  it('样式 6 定稿（62B6）参数固定：6.8° 后仰、0.8% 字顶微涌、114° 斜扫、3 字小黏带', () => {
    const profile = APPLE_CSS_TILT_DEPTH_PROFILE_FINAL
    expect(profile.kind).toBe('depth')
    expect(profile.backgroundRotateXDeg).toBe(6.8)
    expect(profile.activeTiltRatio).toBe(1)
    expect(profile.bandChars).toBe(3.0)
    expect(profile.edgeWave).toEqual({
      sweepAngleDeg: 114,
      heightEm: 1.18,
      amplitude: 0.008,
      release: 1.2,
    })
    // 字顶微涌是 0→峰→指数回落 的单向脉冲，不越界、不回弹
    expect(appleEdgeWaveScaleDelta(-1.2, profile.edgeWave!)).toBe(0)
    expect(appleEdgeWaveScaleDelta(-1, profile.edgeWave!)).toBe(0)
    expect(appleEdgeWaveScaleDelta(0, profile.edgeWave!)).toBeCloseTo(0.008, 6)
    expect(appleEdgeWaveScaleDelta(0.5, profile.edgeWave!)).toBeLessThan(0.008)
    expect(appleEdgeWaveScaleDelta(0.5, profile.edgeWave!)).toBeGreaterThan(0)
    expect(appleEdgeWaveScaleDelta(3.2, profile.edgeWave!)).toBe(0)
    let prev = 0
    for (let i = -20; i <= 0; i += 1) {
      const delta = appleEdgeWaveScaleDelta(i / 20, profile.edgeWave!)
      expect(delta).toBeGreaterThanOrEqual(prev - 1e-9)
      prev = delta
    }
    expect(prev).toBeCloseTo(0.008, 6)
  })

  it('样式 6 定稿（62B6）连续变形：左字先停稳、右侧 3 字小黏带渐变，只有字顶微涌与后仰角变化', () => {
    const profile = APPLE_CSS_TILT_DEPTH_PROFILE_FINAL
    const current = line(0, '一二三四五六')
    const next = line(9000, '下一句')
    const glyphs = getAppleLineGlyphs(current, next)
    expect(glyphs).toHaveLength(6)

    // 起唱前：整行保持与背景一致的 6.8° 后仰，无任何缩放
    const durationMs = estimateAppleSweepDurationMs(current.text, next.time - current.time)
    const before = computeAppleTiltMotion(glyphs, -durationMs, profile)
    for (const state of before) {
      expect(state.rotateXDeg).toBeCloseTo(6.8, 5)
      expect(state.scaleY).toBe(1)
      expect(state.liftEm).toBe(0)
      expect(state.scale).toBe(1)
      expect(state.skewDeg).toBeUndefined()
    }

    // 扫描中段：已扫过的左字已扶正，右边未到的字仍保持 6.8°，带内约 3 个字处于过渡
    const mid = computeAppleTiltMotion(glyphs, durationMs * 0.5, profile)
    const uprightRatio = (index: number) => 1 - (mid[index].rotateXDeg ?? 0) / 6.8
    expect(uprightRatio(0)).toBeCloseTo(1, 3)
    expect(uprightRatio(5)).toBeCloseTo(0, 3)
    const inBand = mid.filter((state) => {
      const ratio = 1 - (state.rotateXDeg ?? 0) / 6.8
      return ratio > 0.05 && ratio < 0.95
    })
    expect(inBand.length).toBeGreaterThanOrEqual(2)
    expect(inBand.length).toBeLessThanOrEqual(3)
    // 无横向位移/缩放/skew：字形变换只可能包含 rotateX 与纵向 scaleY
    for (const state of mid) {
      expect(state.liftEm).toBe(0)
      expect(state.scale).toBe(1)
      expect(state.skewDeg).toBeUndefined()
      expect(state.scaleY ?? 1).toBeGreaterThanOrEqual(1)
      expect(state.scaleY ?? 1).toBeLessThanOrEqual(1.008001)
      const transform = appleTokenTransform(state, '字')
      expect(transform).not.toContain('skewX(')
      expect(transform).not.toContain('translate')
      expect(transform).not.toContain('scaleX')
    }

    // 每个字过光时字顶微涌峰值不超过 0.8%，且峰值随时间从左侧字依次推进到右侧字
    const peakAt = (index: number) => {
      let peak = 0
      for (let t = 0; t <= durationMs * 1.2; t += durationMs / 120) {
        const state = computeAppleTiltMotion(glyphs, t, profile)[index]
        peak = Math.max(peak, (state.scaleY ?? 1) - 1)
      }
      return peak
    }
    const peaks = glyphs.map((_, index) => peakAt(index))
    for (const peak of peaks) {
      expect(peak).toBeGreaterThan(0.002)
      expect(peak).toBeLessThanOrEqual(0.008001)
    }
    const timeOfPeak = (index: number) => {
      let bestT = 0
      let best = 0
      for (let t = 0; t <= durationMs * 1.2; t += durationMs / 240) {
        const state = computeAppleTiltMotion(glyphs, t, profile)[index]
        const value = state.scaleY ?? 1
        if (value > best) {
          best = value
          bestT = t
        }
      }
      return bestT
    }
    const peakTimes = glyphs.map((_, index) => timeOfPeak(index))
    for (let i = 1; i < peakTimes.length; i += 1) {
      expect(peakTimes[i]).toBeGreaterThan(peakTimes[i - 1])
    }
  })

  it('CSS 背景行倾斜、纯白扫光档取消逐字形变与减少动态效果降级规则存在', async () => {
    // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做样式契约断言
    const fs = await import(/* @vite-ignore */ 'node:fs')
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    const css = fs.readFileSync(`${cwd}/src/styles/lyrics/apple-css.css`, 'utf8') as string
    expect(css).toContain("data-apple-css-variant='6-1-1'")
    expect(css).toContain('skewX(-8.5deg)')
    expect(css).toContain("data-apple-css-variant='6-1-2'")
    expect(css).toContain('perspective(900px) rotateX(24deg)')
    expect(css).toContain("data-apple-css-variant='6-2-clean'")
    expect(css).toContain("data-apple-css-variant='6-1-2b6'")
    expect(css).toContain('rotateX(6.8deg)')
    expect(css).toContain('--apple-sweep-angle: 114deg')
    expect(css).toContain('--apple-mask-feather: min(3.5%, 0.34em)')
    expect(css).toContain('calc(var(--apple-mask-row0, 1) * 0.86)')
    const tokenCss = fs.readFileSync(`${cwd}/src/styles/lyrics/apple-token.css`, 'utf8') as string
    expect(tokenCss).toContain('.lyrics-apple-token-line-71-sweep')
    expect(tokenCss).toContain('--apple-token-sweep')
    expect(tokenCss).toContain('.lyrics-apple-token-line-72')
    expect(tokenCss).toContain('var(--apple-token-progress, 0)')
  })
})
