import { describe, expect, it } from 'vitest'
import {
  MINI_GLASS_BUTTON_SIZES,
  MINI_GLASS_COPY_PADDING,
  syncMiniGlassCopies,
} from '../miniGlassRefraction'

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
}

describe('miniGlassRefraction 玻璃圆键副本对齐', () => {
  it('固定 36/38/46 圆键尺寸与 16px 采样余量', () => {
    expect(MINI_GLASS_BUTTON_SIZES).toEqual({ return: 36, mode: 38, pause: 46, like: 38 })
    expect(MINI_GLASS_COPY_PADDING).toBe(16)
  })

  it('按专辑框尺寸与相对位置写入副本背景，使副本与背后封面逐像素对齐', () => {
    const root = document.createElement('div')
    const frame = document.createElement('div')
    const pauseCopy = document.createElement('span')
    const pauseRimCopy = document.createElement('span')
    const returnCopy = document.createElement('span')
    pauseCopy.setAttribute('data-mini-glass-copy', '46')
    pauseRimCopy.setAttribute('data-mini-glass-copy', '46')
    pauseRimCopy.className = 'mini-glass-copy mini-glass-copy-46 mini-glass-copy-rim'
    returnCopy.setAttribute('data-mini-glass-copy', '36')
    root.append(frame, pauseCopy, pauseRimCopy, returnCopy)

    frame.getBoundingClientRect = () => makeRect(12.5, 8, 240, 240)
    // 副本尺寸 = 按钮直径 + 32：暂停 78、返回 68
    pauseCopy.getBoundingClientRect = () => makeRect(81.5, 162, 78, 78)
    pauseRimCopy.getBoundingClientRect = () => makeRect(81.5, 162, 78, 78)
    returnCopy.getBoundingClientRect = () => makeRect(193.5, 6, 68, 68)

    const coverUrl = 'data:image/jpeg;base64,Y292ZXI='
    expect(syncMiniGlassCopies(root, frame, coverUrl)).toBe(3)

    expect(pauseCopy.style.backgroundImage).toBe(`url("${coverUrl}")`)
    expect(pauseCopy.style.backgroundSize).toBe('240px 240px')
    expect(pauseCopy.style.backgroundRepeat).toBe('no-repeat')
    expect(pauseCopy.style.backgroundPosition).toBe('-69px -154px')
    // 外圈清晰折射环与磨砂内芯共用同一组背景/位置参数，避免两层错位
    expect(pauseRimCopy.style.backgroundImage).toBe(`url("${coverUrl}")`)
    expect(pauseRimCopy.style.backgroundSize).toBe('240px 240px')
    expect(pauseRimCopy.style.backgroundPosition).toBe('-69px -154px')

    expect(returnCopy.style.backgroundPosition).toBe('-181px 2px')
  })

  it('无封面或宽高为 0 的隐藏副本不写入背景', () => {
    const root = document.createElement('div')
    const frame = document.createElement('div')
    const hiddenCopy = document.createElement('span')
    hiddenCopy.setAttribute('data-mini-glass-copy', '38')
    root.append(frame, hiddenCopy)

    frame.getBoundingClientRect = () => makeRect(0, 0, 240, 240)
    hiddenCopy.getBoundingClientRect = () => makeRect(0, 0, 0, 0)

    expect(syncMiniGlassCopies(root, frame, null)).toBe(0)
    expect(hiddenCopy.style.backgroundImage).toBe('')
    expect(syncMiniGlassCopies(root, frame, 'data:image/jpeg;base64,YQ==')).toBe(0)
    expect(hiddenCopy.style.backgroundImage).toBe('')
  })
})
