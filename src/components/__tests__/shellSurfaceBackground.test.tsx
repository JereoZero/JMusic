import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '../../test/utils'
import Sidebar from '../Sidebar'
import PlayerBar from '../PlayerBar'
import { usePlayerStore } from '../../stores/playerStore'
import { usePlayQueueStore } from '../../stores/playQueueStore'
import { useUiStore } from '../../stores/uiStore'
import { useSongMenuStore } from '../../stores/songMenuStore'
import { useLibraryStore } from '../../stores/libraryStore'

vi.mock('../../hooks/useCurrentLyricLine', () => ({
  useCurrentLyricLine: () => '',
}))

describe('侧栏与底栏专辑底色过渡', () => {
  beforeEach(() => {
    usePlayerStore.setState({ currentSong: null, isPlaying: false, duration: 0 })
    usePlayQueueStore.setState({ queue: [], currentIndex: -1 })
    useUiStore.setState({ sidebarCollapsed: false, queuePanelOpen: false })
    useSongMenuStore.setState({ menu: null })
    useLibraryStore.setState({ likedPaths: new Set() })
  })

  it('侧栏背景色使用 320ms 通道节奏，宽度收起过渡统一由 sidebar.css 管理', () => {
    const { container } = render(
      <Sidebar
        currentView="local"
        onViewChange={vi.fn()}
        onToggleSettings={vi.fn()}
        backgroundColor="#123456"
      />
    )
    const root = container.querySelector('.sidebar-shell') as HTMLElement
    expect(root.style.backgroundColor).not.toBe('')
    expect(root.style.transition).toBe('')
  })

  it('底栏背景色使用 320ms 通道节奏，同时保留左侧内边距 300ms 过渡', () => {
    const { container } = render(<PlayerBar backgroundColor="#123456" />)
    const bar = container.querySelector('[data-player-bar]') as HTMLElement
    expect(bar.style.backgroundColor).not.toBe('')
    expect(bar.style.transition).toContain('padding-left 300ms cubic-bezier(0.22, 1, 0.36, 1)')
    expect(bar.style.transition).toContain('background-color 320ms cubic-bezier(0.33, 0, 0.67, 1)')
  })
})
