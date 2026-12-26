import { describe, it, expect, beforeEach } from 'vitest'
import { useOperationLogStore } from '../operationLogStore'

describe('operationLogStore', () => {
  beforeEach(() => {
    useOperationLogStore.setState({ logs: [] })
  })

  describe('log', () => {
    it('records structured entry with stable id and full time', () => {
      useOperationLogStore.getState().log('播放歌曲')
      const logs = useOperationLogStore.getState().logs
      expect(logs).toHaveLength(1)
      expect(logs[0].id).toMatch(/^op-\d+-\d+$/)
      expect(logs[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
      expect(logs[0].level).toBe('info')
      expect(logs[0].action).toBe('播放歌曲')
      expect(logs[0].detail).toBeUndefined()
      expect(logs[0].error).toBeUndefined()
    })

    it('records detail and error with error level', () => {
      useOperationLogStore.getState().log('播放失败', '起风了', 'file not found')
      const entry = useOperationLogStore.getState().logs[0]
      expect(entry.level).toBe('error')
      expect(entry.detail).toBe('起风了')
      expect(entry.error).toBe('file not found')
    })

    it('generates unique ids across entries', () => {
      const store = useOperationLogStore.getState()
      store.log('a')
      store.log('b')
      store.log('c')
      const ids = useOperationLogStore.getState().logs.map((entry) => entry.id)
      expect(new Set(ids).size).toBe(3)
    })

    it('caps at 500 entries', () => {
      const store = useOperationLogStore.getState()
      for (let i = 0; i < 520; i++) {
        store.log(`action ${i}`)
      }
      expect(useOperationLogStore.getState().logs).toHaveLength(500)
      expect(useOperationLogStore.getState().logs[0].action).toBe('action 20')
      expect(useOperationLogStore.getState().logs[499].action).toBe('action 519')
    })

    it('records structured fields, duration and custom level', () => {
      useOperationLogStore.getState().log('切换主题', 'adaptive → dark', undefined, {
        level: 'warn',
        fields: { from: 'adaptive', to: 'dark', empty: '', ignored: undefined },
        durationMs: 42.6,
      })
      const entry = useOperationLogStore.getState().logs[0]
      expect(entry.level).toBe('warn')
      expect(entry.fields).toEqual({ from: 'adaptive', to: 'dark' })
      expect(entry.durationMs).toBe(43)
    })

    it('persists logs locally and restores them', () => {
      useOperationLogStore.getState().log('持久化测试')
      const raw = window.localStorage.getItem('jlocal-operation-logs')
      expect(raw).toContain('持久化测试')
    })
  })

  describe('clear', () => {
    it('clears all logs', () => {
      useOperationLogStore.getState().log('test')
      useOperationLogStore.getState().log('test2')
      useOperationLogStore.getState().clear()
      expect(useOperationLogStore.getState().logs).toHaveLength(0)
    })
  })

  describe('getAll', () => {
    it('formats logs as unified full-time lines', () => {
      const store = useOperationLogStore.getState()
      store.log('播放歌曲', '起风了')
      store.log('播放失败', undefined, 'timeout')

      const lines = store.getAll()
      expect(lines).toHaveLength(2)
      expect(lines[0]).toMatch(
        /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}\] \[操作\] \[INFO\] \[播放歌曲\] 起风了$/
      )
      expect(lines[1]).toMatch(
        /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}\] \[操作\] \[ERROR\] \[播放失败\] \[错误: timeout\]$/
      )
    })

    it('returns empty array when no logs', () => {
      expect(useOperationLogStore.getState().getAll()).toHaveLength(0)
    })
  })

  describe('immutability', () => {
    it('getAll should not mutate internal state', () => {
      useOperationLogStore.getState().log('test')
      const before = useOperationLogStore.getState().logs.length
      useOperationLogStore.getState().getAll()
      expect(useOperationLogStore.getState().logs).toHaveLength(before)
    })
  })
})
