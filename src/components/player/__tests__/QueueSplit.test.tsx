import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '../../../test/utils'
import QueueEmptyGuide from '../QueueEmptyGuide'
import QueueNoMatchState from '../QueueNoMatchState'
import QueueFilterBar from '../QueueFilterBar'
import QueueClearButton from '../QueueClearButton'

describe('QueuePanel 拆分子组件', () => {
  it('QueueEmptyGuide 渲染空队列引导文案', () => {
    render(<QueueEmptyGuide />)
    expect(screen.getByText('队列为空')).toBeInTheDocument()
    expect(screen.getByText('右键歌曲选择「加入播放队列」或「下一首播放」')).toBeInTheDocument()
    expect(screen.getByText('也可以在歌曲列表使用「加入队列」批量添加')).toBeInTheDocument()
  })

  it('QueueNoMatchState 展示关键词并支持清空筛选', () => {
    const onClearFilter = vi.fn()
    render(<QueueNoMatchState filterQuery="  Song 3  " onClearFilter={onClearFilter} />)

    expect(screen.getByText('没有匹配的队列歌曲')).toBeInTheDocument()
    expect(screen.getByText('未找到包含「Song 3」的歌曲')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '清空筛选' }))
    expect(onClearFilter).toHaveBeenCalledTimes(1)
  })

  it('QueueFilterBar 输入回调 onChange，空值时不显示清空按钮', () => {
    const onChange = vi.fn()
    const onClear = vi.fn()
    render(<QueueFilterBar value="" onChange={onChange} onClear={onClear} />)

    const input = screen.getByRole('textbox', { name: '筛选播放队列' })
    expect(input).toHaveValue('')
    expect(screen.queryByRole('button', { name: '清空队列筛选' })).toBeNull()

    fireEvent.change(input, { target: { value: 'Song' } })
    expect(onChange).toHaveBeenCalledWith('Song')
  })

  it('QueueFilterBar 有内容时显示清空按钮，点击回调 onClear', () => {
    const onChange = vi.fn()
    const onClear = vi.fn()
    render(<QueueFilterBar value="Song" onChange={onChange} onClear={onClear} />)

    const clearBtn = screen.getByRole('button', { name: '清空队列筛选' })
    fireEvent.click(clearBtn)
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('QueueClearButton 点击触发 onClear', () => {
    const onClear = vi.fn()
    render(<QueueClearButton onClear={onClear} />)
    fireEvent.click(screen.getByRole('button', { name: '清空队列' }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })
})
