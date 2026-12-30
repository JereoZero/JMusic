import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '../../../test/utils'
import PlaybackControls from '../PlaybackControls'
import {
  HOVER_HINT_SHOW_DELAY_MS,
  HOVER_HINT_DESCRIPTION_DELAY_MS,
} from '../../../components/Tooltip'

const baseProps = {
  isPlaying: false,
  onTogglePlay: vi.fn(),
  onPlayPrev: vi.fn(),
  onPlayNext: vi.fn(),
  onCycleMode: vi.fn(),
}

describe('PlaybackControls 随机热播', () => {
  it('hot 模式只显示火苗图标与「随机热播」标签（不叠加随机箭头）', () => {
    render(<PlaybackControls {...baseProps} playMode="hot" />)
    const btn = screen.getByRole('button', { name: '随机热播' })
    const icon = btn.querySelector('[data-mode-icon="hot"]')
    expect(icon).not.toBeNull()
    expect(icon?.classList.contains('lucide-flame')).toBe(true)
    expect(btn.querySelectorAll('svg')).toHaveLength(1)
    expect(btn.style.color).not.toBe('')
    fireEvent.click(btn)
    expect(baseProps.onCycleMode).toHaveBeenCalledTimes(1)
  })

  it('上一首/下一首使用实心三角与更粗描边，响应悬停放大而非空心细线', () => {
    render(<PlaybackControls {...baseProps} playMode="list" />)
    for (const name of ['上一首', '下一首']) {
      const btn = screen.getByRole('button', { name })
      const svg = btn.querySelector('svg')
      expect(svg).not.toBeNull()
      expect(svg?.getAttribute('fill')).toBe('currentColor')
      expect(svg?.getAttribute('stroke-width')).toBe('2.2')
      expect(svg?.getAttribute('width')).toBe('17')
    }
  })

  it('播放模式按钮激活态只换图标强调色、不铺常驻圆底，悬停/按压圆底与相邻按钮一致', async () => {
    const modes = [
      ['list', '顺序播放'],
      ['loop', '单曲循环'],
      ['shuffle', '随机播放'],
      ['hot', '随机热播'],
    ] as const
    for (const [playMode, label] of modes) {
      const { unmount } = render(<PlaybackControls {...baseProps} playMode={playMode} />)
      const btn = screen.getByRole('button', { name: label })
      expect(btn.className).toContain('pb-btn')
      expect(btn.className).not.toContain('play-mode-btn')
      expect(btn.style.backgroundColor).toBe('')
      unmount()
    }

    // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取 CSS 做静态契约断言
    const fs = await import(/* @vite-ignore */ 'node:fs')
    const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
    const css = fs.readFileSync(`${cwd}/src/styles/base/utilities.css`, 'utf8') as string
    // 不能屏蔽 .pb-btn::before 的悬停/按压圆底
    expect(css).not.toContain('.play-mode-btn.pb-btn::before')
    expect(css).not.toContain('.mini-mode-btn.m3-state::before')
    expect(css).toMatch(
      /\.pb-btn:hover::before\s*\{[^}]*opacity:\s*0\.12;[^}]*transform:\s*scale\(1\.16\);/
    )
    expect(css).toMatch(
      /\.pb-btn:active::before\s*\{[^}]*opacity:\s*0\.22;[^}]*transform:\s*scale\(1\.06\);/
    )
  })

  it('主播放键外阴影由共享 token 提供，不在内联 style 写旧单侧阴影', () => {
    render(<PlaybackControls {...baseProps} playMode="hot" />)
    const play = screen.getByRole('button', { name: '播放' })
    expect(play.className).toContain('pb-btn-play')
    expect(play.style.boxShadow).toBe('')
    expect(play.style.backgroundColor).toBe('var(--primary-color)')
  })

  it('播放模式按钮右键触发 onModeContextMenu 回调', () => {
    const onModeContextMenu = vi.fn()
    render(<PlaybackControls {...baseProps} playMode="hot" onModeContextMenu={onModeContextMenu} />)
    fireEvent.contextMenu(screen.getByRole('button', { name: '随机热播' }))
    expect(onModeContextMenu).toHaveBeenCalledTimes(1)
  })

  it('悬停 350ms 显示标签，再停留 600ms 追加权重解释', () => {
    vi.useFakeTimers()
    try {
      render(<PlaybackControls {...baseProps} playMode="hot" />)
      const btn = screen.getByRole('button', { name: '随机热播' })
      fireEvent.mouseEnter(btn)
      // 控件组里有多个 Tooltip，第一个是播放模式按钮
      const tip = screen.getAllByRole('tooltip')[0]
      act(() => {
        vi.advanceTimersByTime(HOVER_HINT_SHOW_DELAY_MS)
      })
      expect(tip.textContent).toBe('随机热播')
      act(() => {
        vi.advanceTimersByTime(HOVER_HINT_DESCRIPTION_DELAY_MS)
      })
      expect(tip.textContent).toBe('随机热播增加高播放次数歌曲的权重')
    } finally {
      vi.useRealTimers()
    }
  })
})
