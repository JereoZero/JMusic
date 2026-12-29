import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { usePressFlash } from '../usePressFlash'

async function readProjectFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做样式契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('usePressFlash 按控件参数隔离（S4-13）', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('默认保持 480ms 既有行为，且不输出内联 CSS 变量', () => {
    const { result } = renderHook(() => usePressFlash())
    expect(result.current.flashStyle).toBeUndefined()

    act(() => {
      result.current.trigger('play')
    })
    expect(result.current.flashClass('play')).toMatch(/^is-flash-[ab]$/)
    expect(result.current.flashClass('prev')).toBeUndefined()

    act(() => {
      vi.advanceTimersByTime(479)
    })
    expect(result.current.flashClass('play')).toMatch(/^is-flash-[ab]$/)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current.flashClass('play')).toBeUndefined()
  })

  it('自定义时长/环径只输出到当前 hook 的内联变量，并按自定义时长清理', () => {
    const { result } = renderHook(() => usePressFlash({ durationMs: 720, ringSizePx: 26 }))
    expect(result.current.flashStyle).toEqual({
      '--press-flash-duration': '720ms',
      '--press-flash-ring-size': '26px',
    })

    act(() => {
      result.current.trigger('play')
    })
    expect(result.current.flashClass('play')).toMatch(/^is-flash-[ab]$/)
    act(() => {
      vi.advanceTimersByTime(480)
    })
    expect(result.current.flashClass('play')).toMatch(/^is-flash-[ab]$/)
    act(() => {
      vi.advanceTimersByTime(240)
    })
    expect(result.current.flashClass('play')).toBeUndefined()
  })

  it('非法参数回退默认值，且只传单项时只输出对应变量', () => {
    const { result } = renderHook(() => ({
      custom: usePressFlash({ durationMs: 600, ringSizePx: 24 }),
      fallback: usePressFlash({ durationMs: 0, ringSizePx: -5 }),
      durationOnly: usePressFlash({ durationMs: 640 }),
      ringOnly: usePressFlash({ ringSizePx: 22 }),
    }))

    expect(result.current.fallback.flashStyle).toBeUndefined()
    expect(result.current.durationOnly.flashStyle).toEqual({
      '--press-flash-duration': '640ms',
    })
    expect(result.current.ringOnly.flashStyle).toEqual({
      '--press-flash-ring-size': '22px',
    })
    expect(result.current.custom.flashStyle).toEqual({
      '--press-flash-duration': '600ms',
      '--press-flash-ring-size': '24px',
    })

    act(() => {
      result.current.custom.trigger('custom')
      result.current.fallback.trigger('fallback')
    })
    expect(result.current.custom.flashClass('custom')).toMatch(/^is-flash-[ab]$/)
    expect(result.current.fallback.flashClass('fallback')).toMatch(/^is-flash-[ab]$/)

    // 默认实例 480ms 已清理，自定义 600ms 实例仍保持，两者互不影响
    act(() => {
      vi.advanceTimersByTime(480)
    })
    expect(result.current.fallback.flashClass('fallback')).toBeUndefined()
    expect(result.current.custom.flashClass('custom')).toMatch(/^is-flash-[ab]$/)

    act(() => {
      vi.advanceTimersByTime(120)
    })
    expect(result.current.custom.flashClass('custom')).toBeUndefined()
  })

  it('utilities.css 不再为任何控件挂载扩散脉冲环，保留关键帧作为历史降级契约', async () => {
    const css = await readProjectFile('src/styles/base/utilities.css')
    // 底栏按钮、播放全部与详情大封面均已移除点击扩散脉冲环
    expect(css.match(/var\(--press-flash-duration, 480ms\)/g) ?? []).toHaveLength(0)
    expect(css).toMatch(
      /\.pb-btn\.is-flash-a::after,[\s\S]*?\.pb-btn\.is-flash-b::after\s*\{[^}]*animation:\s*none/
    )
    expect(css).not.toMatch(/animation:\s*pb-ring-[ab]\s+/)
    expect(css).not.toMatch(/\.play-all-pill\.is-flash-[ab]::after\s*\{[^}]*animation/s)
    expect(css).not.toMatch(/box-shadow:\s*0 0 0 18px/)
    expect(css).toMatch(
      /@keyframes pb-ring-a[\s\S]*?100%\s*\{[^}]*box-shadow:\s*0 0 0 var\(--press-flash-ring-size, 18px\)/
    )
    expect(css).toMatch(
      /@keyframes pb-ring-b[\s\S]*?100%\s*\{[^}]*box-shadow:\s*0 0 0 var\(--press-flash-ring-size, 18px\)/
    )
  })

  it('现有调用点均接入 flashStyle，参数可落到各自控件；详情大封面改用无环反馈', async () => {
    const callers = [
      'src/components/PlayerBar.tsx',
      'src/components/player/PlaybackControls.tsx',
      'src/components/player/VolumeControl.tsx',
      'src/components/PlayAllButton.tsx',
    ]
    for (const file of callers) {
      const source = await readProjectFile(file)
      expect(source, file).toContain('flashStyle')
    }
    const coverPlayButton = await readProjectFile('src/components/player/CoverPlayButton.tsx')
    expect(coverPlayButton).not.toContain('flashStyle')
    expect(coverPlayButton).not.toContain('usePressFlash')
  })
})
