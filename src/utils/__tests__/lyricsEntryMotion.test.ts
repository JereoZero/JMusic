import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  captureLyricsEntryOrigin,
  clearLyricsEntryOrigin,
  consumeLyricsEntryOrigin,
  LYRICS_PLAYERBAR_COVER_SELECTOR,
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
        transform: 'translate3d(-180px, 520px, 0) scale(0.1714, 0.1714)',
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
})
