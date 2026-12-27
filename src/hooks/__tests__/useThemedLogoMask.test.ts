import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useThemedLogoMask } from '../useThemedLogoMask'

describe('useThemedLogoMask', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('关闭跟随主题色时不生成遮罩', () => {
    const { result } = renderHook(() => useThemedLogoMask(false))
    expect(result.current).toBeNull()
  })

  it('从原 Logo 提取白色 J 形遮罩，底色交由 var(--primary-color) 与全局主色通道同步过渡', async () => {
    const putImageData = vi.fn()
    const pixels = new Uint8ClampedArray([
      43,
      123,
      255,
      255, // 原蓝色底 → 遮罩中透明
      255,
      255,
      255,
      255, // 白色图形 → 保留
      255,
      255,
      255,
      0, // 完全透明像素 → 保持透明
    ])
    const ctx = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({ data: pixels })),
      putImageData,
    } as unknown as CanvasRenderingContext2D
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,MOCK_LOGO_MASK'
    )

    class MockImage {
      naturalWidth = 256
      naturalHeight = 256
      width = 256
      height = 256
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
      get src() {
        return ''
      }
    }
    vi.stubGlobal('Image', MockImage)

    const { result } = renderHook(() => useThemedLogoMask(true))
    await waitFor(() => expect(result.current).toBe('data:image/png;base64,MOCK_LOGO_MASK'))

    const output = (putImageData.mock.calls[0][0] as { data: Uint8ClampedArray }).data
    expect(Array.from(output.slice(0, 4))).toEqual([255, 255, 255, 0])
    expect(Array.from(output.slice(4, 8))).toEqual([255, 255, 255, 255])
    expect(Array.from(output.slice(8, 12))).toEqual([255, 255, 255, 0])

    // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
    const fs = await import(/* @vite-ignore */ 'node:fs')
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    const sidebar = fs.readFileSync(`${cwd}/src/components/Sidebar.tsx`, 'utf8') as string
    expect(sidebar).toContain('useThemedLogoMask(logoFollowTheme)')
    expect(sidebar).toContain("backgroundColor: 'var(--primary-color)'")
    expect(sidebar).not.toContain('useThemedLogoSrc')
  })
})
