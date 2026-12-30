import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  captureLyricsEntryOrigin,
  clearLyricsEntryOrigin,
  consumeLyricsEntryOrigin,
  findLyricsImmersiveCoverStage,
  findLyricsImmersiveCoverTarget,
  LYRICS_IMMERSIVE_COVER_TARGET_SELECTOR,
  LYRICS_IMMERSIVE_ROOT_SELECTOR,
  LYRICS_PLAYERBAR_COVER_SELECTOR,
  measureLyricsCoverVisual,
  planLyricsCoverMorph,
} from '../lyricsEntryMotion'

afterEach(() => {
  clearLyricsEntryOrigin()
  document.body.innerHTML = ''
})

describe('lyricsEntryMotion 打开来源抓取', () => {
  it('抓取底栏封面当前矩形与圆角，消费一次后清空', () => {
    const cover = document.createElement('button')
    cover.setAttribute('data-playerbar-cover', '')
    cover.style.borderRadius = '12px'
    document.body.appendChild(cover)
    vi.spyOn(cover, 'getBoundingClientRect').mockReturnValue({
      left: 20,
      top: 640,
      width: 48,
      height: 48,
      right: 68,
      bottom: 688,
      x: 20,
      y: 640,
      toJSON: () => ({}),
    } as DOMRect)

    expect(document.querySelector(LYRICS_PLAYERBAR_COVER_SELECTOR)).toBe(cover)
    captureLyricsEntryOrigin()
    const origin = consumeLyricsEntryOrigin()
    expect(origin).toEqual({
      rect: { left: 20, top: 640, width: 48, height: 48 },
      borderRadius: '12px',
    })
    expect(consumeLyricsEntryOrigin()).toBeNull()
  })

  it('缺少底栏封面、隐藏或无布局时清空来源，避免使用旧坐标', () => {
    captureLyricsEntryOrigin()
    expect(consumeLyricsEntryOrigin()).toBeNull()

    const cover = document.createElement('button')
    cover.setAttribute('data-playerbar-cover', '')
    cover.style.borderRadius = '12px'
    document.body.appendChild(cover)
    vi.spyOn(cover, 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 10,
      width: 48,
      height: 48,
    } as DOMRect)
    captureLyricsEntryOrigin()
    expect(consumeLyricsEntryOrigin()).not.toBeNull()

    // 再次打开时元素宽度为 0（隐藏）：旧来源必须被清掉
    captureLyricsEntryOrigin()
    cover.getBoundingClientRect = () => ({ left: 0, top: 0, width: 48, height: 48 }) as DOMRect
    captureLyricsEntryOrigin()
    expect(consumeLyricsEntryOrigin()).not.toBeNull()
    vi.spyOn(cover, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 0,
      height: 0,
    } as DOMRect)
    captureLyricsEntryOrigin()
    expect(consumeLyricsEntryOrigin()).toBeNull()
  })
})

describe('planLyricsCoverMorph 共享封面逆放大布局', () => {
  const playerRect = { left: 20, top: 640, width: 48, height: 48 }
  const lyricsRect = { left: 200, top: 120, width: 280, height: 280 }

  it('进入时按目标大尺寸布局，首帧缩小贴合底栏，末帧 1 倍落定', () => {
    const plan = planLyricsCoverMorph({
      direction: 'enter',
      from: playerRect,
      to: lyricsRect,
      fromBorderRadius: '12px',
      toBorderRadius: '24px',
    })
    expect(plan.layout).toEqual(lyricsRect)
    expect(plan.layoutBorderRadius).toBe('24px')
    expect(plan.frames).toEqual([
      {
        transform: 'translate3d(-296px, 404px, 0) scale(0.1714, 0.1714)',
        borderRadius: '70px',
      },
      {
        transform: 'translate3d(0px, 0px, 0) scale(1, 1)',
        borderRadius: '24px',
      },
    ])
  })

  it('退出时按来源大尺寸布局，末帧缩回底栏，与进入帧互为反向', () => {
    const enter = planLyricsCoverMorph({
      direction: 'enter',
      from: playerRect,
      to: lyricsRect,
      fromBorderRadius: '12px',
      toBorderRadius: '24px',
    })
    const leave = planLyricsCoverMorph({
      direction: 'leave',
      from: lyricsRect,
      to: playerRect,
      fromBorderRadius: '24px',
      toBorderRadius: '12px',
    })
    expect(leave.layout).toEqual(lyricsRect)
    expect(leave.layoutBorderRadius).toBe('24px')
    expect(leave.frames[0]).toEqual(enter.frames[1])
    expect(leave.frames[1]).toEqual(enter.frames[0])
  })

  it('暂停态 200px 小目标仍按目标尺寸布局，不把覆盖层放大超过 1 倍', () => {
    const pausedTarget = { left: 240, top: 160, width: 200, height: 200 }
    const plan = planLyricsCoverMorph({
      direction: 'enter',
      from: playerRect,
      to: pausedTarget,
      fromBorderRadius: '12px',
      toBorderRadius: '24px',
    })
    expect(plan.layout).toEqual(pausedTarget)
    expect(plan.frames[0].transform).toContain('scale(0.24, 0.24)')
    expect(plan.frames[0].transform).not.toContain('scale(4')
    expect(plan.frames[0].transform).not.toContain('scale(5')
    expect(plan.frames[1].transform).toContain('scale(1, 1)')
    expect(plan.frames[0].borderRadius).toBe('50px')
  })

  it('起点/终点带暂停倾角时绕中心旋转，终点旋转角逐帧带入', () => {
    const normalRect = { left: 200, top: 120, width: 280, height: 280 }
    const pausedImmersiveRect = { left: 381, top: 181, width: 238, height: 238 }
    const plan = planLyricsCoverMorph({
      direction: 'enter',
      from: normalRect,
      to: pausedImmersiveRect,
      fromBorderRadius: '24px',
      toBorderRadius: '30.6px',
      fromRotation: 0,
      toRotation: -2.2,
    })
    expect(plan.layout).toEqual(normalRect)
    expect(plan.frames[0].transform).toBe('translate3d(0px, 0px, 0) scale(1, 1)')
    // 中心位移：普通封面中心 (340, 260) → 沉浸暂停封面中心 (500, 300)
    expect(plan.frames[1].transform).toContain('translate3d(160px, 40px, 0)')
    expect(plan.frames[1].transform).toContain('rotate(-2.2deg)')
    expect(plan.frames[1].transform).toContain('scale(0.85, 0.85)')
    expect(plan.frames[1].borderRadius).toBe('36px')
  })
})

describe('lyricsEntryMotion 沉浸封面几何抓取', () => {
  it('带暂停旋转的封面按中心还原未旋转视觉框，并返回旋转角与折算后的圆角', () => {
    const cover = document.createElement('button')
    cover.style.borderRadius = '36px'
    document.body.appendChild(cover)
    Object.defineProperty(cover, 'offsetWidth', { configurable: true, value: 280 })
    Object.defineProperty(cover, 'offsetHeight', { configurable: true, value: 280 })
    vi.spyOn(cover, 'getBoundingClientRect').mockReturnValue({
      left: 376.5,
      top: 276.5,
      width: 247,
      height: 247,
      right: 623.5,
      bottom: 523.5,
      x: 376.5,
      y: 276.5,
      toJSON: () => ({}),
    } as DOMRect)
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      transform: 'matrix(0.849374, -0.03263, 0.03263, 0.849374, 0, 0)',
      borderRadius: '36px',
    } as CSSStyleDeclaration)

    const visual = measureLyricsCoverVisual(cover, '32px')
    expect(visual).not.toBeNull()
    expect(visual!.rect.left).toBeCloseTo(381)
    expect(visual!.rect.top).toBeCloseTo(281)
    expect(visual!.rect.width).toBeCloseTo(238)
    expect(visual!.rect.height).toBeCloseTo(238)
    expect(visual!.rotation).toBeCloseTo(-2.2, 2)
    expect(visual!.borderRadius).toBe('30.6px')
  })

  it('沉浸层内外同时存在大封面与底栏缩略图时选面积最大的可见封面，并定位其舞台', () => {
    const root = document.createElement('div')
    root.setAttribute('data-lyrics-mode', 'immersive')
    const stage = document.createElement('div')
    stage.setAttribute('data-lyrics-cover-stage', '')
    const big = document.createElement('button')
    big.setAttribute('data-lyrics-cover-target', '')
    stage.appendChild(big)
    const dock = document.createElement('button')
    dock.setAttribute('data-lyrics-cover-target', '')
    root.append(stage, dock)
    document.body.appendChild(root)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this === big) {
        return { left: 100, top: 100, width: 320, height: 320 } as DOMRect
      }
      if (this === dock) {
        return { left: 20, top: 700, width: 48, height: 48 } as DOMRect
      }
      return { left: 0, top: 0, width: 0, height: 0 } as DOMRect
    })
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      transform: 'none',
      borderRadius: '0px',
      display: 'block',
      visibility: 'visible',
    } as CSSStyleDeclaration)

    expect(
      document.querySelector(
        `${LYRICS_IMMERSIVE_ROOT_SELECTOR} ${LYRICS_IMMERSIVE_COVER_TARGET_SELECTOR}`
      )
    ).toBe(big)
    const target = findLyricsImmersiveCoverTarget()
    expect(target).toBe(big)
    expect(findLyricsImmersiveCoverStage(target!)).toBe(stage)
    expect(findLyricsImmersiveCoverStage(dock)).toBe(dock)
  })
})
