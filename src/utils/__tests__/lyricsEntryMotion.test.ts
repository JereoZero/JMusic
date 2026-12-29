import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  captureLyricsEntryOrigin,
  clearLyricsEntryOrigin,
  consumeLyricsEntryOrigin,
  LYRICS_PLAYERBAR_COVER_SELECTOR,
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
