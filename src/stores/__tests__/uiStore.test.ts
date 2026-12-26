import { describe, expect, it } from 'vitest'
import { UI_SCALE_CONFIG, UI_SCALE_ORDER, resolveValidatedUiScale, useUiStore } from '../uiStore'

describe('uiStore 界面缩放档位', () => {
  it('缩放范围限制在 0.7–1.3，且顺序递增', () => {
    const zooms = UI_SCALE_ORDER.map((id) => UI_SCALE_CONFIG[id].zoom)
    expect(zooms[0]).toBe(0.7)
    expect(zooms[zooms.length - 1]).toBe(1.3)
    expect(zooms).toEqual([...zooms].sort((a, b) => a - b))
    expect(zooms).toEqual([0.7, 0.775, 0.85, 0.925, 1, 1.075, 1.15, 1.225, 1.3])
    expect(UI_SCALE_ORDER).toHaveLength(9)
  })

  it('当前格式档位校验：合法 9 档保留，非法值回退标准', () => {
    expect(resolveValidatedUiScale('xxsmall')).toBe('xxsmall')
    expect(resolveValidatedUiScale('xsmall')).toBe('xsmall')
    expect(resolveValidatedUiScale('xlarge')).toBe('xlarge')
    expect(resolveValidatedUiScale('small')).toBe('small')
    expect(resolveValidatedUiScale('large')).toBe('large')
    expect(resolveValidatedUiScale('bogus')).toBe('medium')
  })

  it('默认档位保持 1.0×', () => {
    expect(UI_SCALE_CONFIG.medium.zoom).toBe(1)
  })
})

describe('uiStore 侧栏收起状态', () => {
  it('首次使用（无持久化记录）默认收起侧栏', () => {
    expect(useUiStore.getInitialState().sidebarCollapsed).toBe(true)
  })

  it('可切换为仅图标圆球侧栏并恢复', () => {
    useUiStore.setState({ sidebarCollapsed: false })
    expect(useUiStore.getState().sidebarCollapsed).toBe(false)
    useUiStore.getState().toggleSidebarCollapsed()
    expect(useUiStore.getState().sidebarCollapsed).toBe(true)
    useUiStore.getState().toggleSidebarCollapsed()
    expect(useUiStore.getState().sidebarCollapsed).toBe(false)
    useUiStore.getState().setSidebarCollapsed(true)
    expect(useUiStore.getState().sidebarCollapsed).toBe(true)
    useUiStore.setState({ sidebarCollapsed: false })
  })
})

describe('uiStore 主界面运行时状态', () => {
  it('播放队列面板与静音状态可切换，且不进入持久化数据', () => {
    useUiStore.setState({
      queuePanelOpen: false,
      volumeMuted: false,
      preMuteVolume: 0.5,
    })
    useUiStore.getState().toggleQueuePanelOpen()
    expect(useUiStore.getState().queuePanelOpen).toBe(true)
    useUiStore.getState().setQueuePanelOpen(false)
    expect(useUiStore.getState().queuePanelOpen).toBe(false)

    useUiStore.getState().setPreMuteVolume(0.8)
    useUiStore.getState().setVolumeMuted(true)
    expect(useUiStore.getState().volumeMuted).toBe(true)
    expect(useUiStore.getState().preMuteVolume).toBe(0.8)
    useUiStore.getState().setPreMuteVolume(2)
    expect(useUiStore.getState().preMuteVolume).toBe(1)
    useUiStore.getState().setVolumeMuted(false)
    useUiStore.getState().setPreMuteVolume(0.5)

    const partialize = useUiStore.persist.getOptions().partialize as unknown as (
      state: ReturnType<typeof useUiStore.getState>
    ) => Record<string, unknown>
    const persisted = partialize(useUiStore.getState())
    expect(persisted).toEqual({
      scale: 'medium',
      sidebarCollapsed: false,
      developerMode: false,
      advancedSwitch: true,
    })
    expect(persisted).not.toHaveProperty('queuePanelOpen')
    expect(persisted).not.toHaveProperty('volumeMuted')
  })

  it('开发者模式默认关闭，可切换并持久化', () => {
    useUiStore.setState({ developerMode: false })
    expect(useUiStore.getState().developerMode).toBe(false)
    useUiStore.getState().setDeveloperMode(true)
    expect(useUiStore.getState().developerMode).toBe(true)
    useUiStore.setState({ developerMode: false })
  })

  it('高级开关默认开启（解锁），可切换持久化；缺失字段回退当前默认值', () => {
    expect(useUiStore.getInitialState().advancedSwitch).toBe(true)
    useUiStore.getState().setAdvancedSwitch(false)
    expect(useUiStore.getState().advancedSwitch).toBe(false)
    const partialize = useUiStore.persist.getOptions().partialize as unknown as (
      state: ReturnType<typeof useUiStore.getState>
    ) => Record<string, unknown>
    expect(partialize(useUiStore.getState()).advancedSwitch).toBe(false)

    const options = useUiStore.persist.getOptions()
    expect(options.migrate).toBeUndefined()
    const merge = options.merge
    expect(merge).toBeTruthy()
    const current = useUiStore.getState()
    const merged = merge!(
      { scale: 'large', sidebarCollapsed: false, developerMode: true },
      current
    ) as ReturnType<typeof useUiStore.getState>
    expect(merged.scale).toBe('large')
    expect(merged.sidebarCollapsed).toBe(false)
    expect(merged.developerMode).toBe(true)
    expect(merged.advancedSwitch).toBe(current.advancedSwitch)
    const keptLocked = merge!({ scale: 'medium', advancedSwitch: false }, current) as ReturnType<
      typeof useUiStore.getState
    >
    expect(keptLocked.advancedSwitch).toBe(false)
    useUiStore.setState({ advancedSwitch: true })
  })
})
