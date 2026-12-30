import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import PlayModeMenu from '../PlayModeMenu'
import { IS_PRO_EDITION } from '../../../config/edition'

function renderMenu(overrides: Partial<Parameters<typeof PlayModeMenu>[0]> = {}) {
  const props = {
    point: { x: 120, y: 420 },
    playMode: 'hot' as const,
    producerMode: false,
    onClose: vi.fn(),
    onSelectMode: vi.fn(),
    onToggleProducerMode: vi.fn(),
    ...overrides,
  }
  render(<PlayModeMenu {...props} />)
  return props
}

describe('PlayModeMenu', () => {
  it('point 为 null 时不渲染菜单', () => {
    render(
      <PlayModeMenu
        point={null}
        playMode="list"
        producerMode={false}
        onClose={vi.fn()}
        onSelectMode={vi.fn()}
        onToggleProducerMode={vi.fn()}
      />
    )
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('列出四个现有播放模式并标记当前项，点击后回调切换', () => {
    const props = renderMenu({ playMode: 'shuffle' })
    expect(screen.getByRole('menu', { name: '播放模式' })).toBeInTheDocument()
    const options = screen.getAllByRole('menuitemradio')
    expect(options).toHaveLength(4)
    const active = screen.getByRole('menuitemradio', { name: '随机播放' })
    expect(active).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('menuitemradio', { name: '随机热播' })).toHaveAttribute(
      'aria-checked',
      'false'
    )

    fireEvent.click(screen.getByRole('menuitemradio', { name: '顺序播放' }))
    expect(props.onSelectMode).toHaveBeenCalledWith('list')
  })

  it('Pro 版显示制作人模式入口并可切换；标准版不泄露 Pro 入口', () => {
    const props = renderMenu({ playMode: 'hot', producerMode: false })
    const item = screen.queryByRole('menuitemcheckbox', { name: /制作人模式/ })
    if (!IS_PRO_EDITION) {
      expect(item).toBeNull()
      return
    }
    expect(item).not.toBeNull()
    expect(item).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText('随机热播：按 BPM 与和声选下一首')).toBeInTheDocument()
    expect(screen.queryByText('当前不是随机热播，切到随机热播后生效')).toBeNull()
    fireEvent.click(item!)
    expect(props.onToggleProducerMode).toHaveBeenCalledTimes(1)
  })

  it('Pro 版已开启制作人模式但当前不是随机热播时显示生效提示', () => {
    renderMenu({ playMode: 'list', producerMode: true })
    if (!IS_PRO_EDITION) return
    expect(screen.getByRole('menuitemcheckbox', { name: /制作人模式/ })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    expect(screen.getByText('当前不是随机热播，切到随机热播后生效')).toBeInTheDocument()
  })

  it('当前为随机热播且制作人模式已开启时不显示多余提示', () => {
    renderMenu({ playMode: 'hot', producerMode: true })
    if (!IS_PRO_EDITION) return
    expect(screen.queryByText('当前不是随机热播，切到随机热播后生效')).toBeNull()
  })
})
