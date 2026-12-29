import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { useFileDropImport } from '../useFileDropImport'
import { InvokeTimeoutError } from '../../api/modules/types'

const mocks = vi.hoisted(() => ({
  onDragDropEvent: vi.fn(),
  importDroppedPaths: vi.fn(),
  fetchSongsAfterScan: vi.fn(),
}))

vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: (...args: unknown[]) => mocks.onDragDropEvent(...args),
  }),
}))

vi.mock('../../api/modules', () => ({
  importDroppedPaths: (...args: unknown[]) => mocks.importDroppedPaths(...args),
}))

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}))

type DragPayload = {
  type: 'enter' | 'over' | 'leave' | 'drop'
  paths: string[]
}

const okResult = {
  added_secondary_folders: [],
  ignored_paths: [],
  summary: {
    normal: 0,
    encrypted: 0,
    skipped: 0,
    metadata_errors: 0,
    saved: 0,
    save_failed: 0,
    covers: 0,
    lyrics: 0,
    artist_avatars_changed: false,
    changed_cover_paths: [],
  },
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function setupHook() {
  const unlisten = vi.fn()
  mocks.onDragDropEvent.mockResolvedValue(unlisten)
  const hook = renderHook(() =>
    useFileDropImport({ fetchSongsAfterScan: mocks.fetchSongsAfterScan })
  )
  await waitFor(() => expect(mocks.onDragDropEvent).toHaveBeenCalled())
  const handler = mocks.onDragDropEvent.mock.calls[0][0] as (event: {
    payload: DragPayload
  }) => void
  return { hook, handler, unlisten }
}

function emit(handler: (event: { payload: DragPayload }) => void, payload: DragPayload) {
  act(() => {
    handler({ payload })
  })
}

describe('useFileDropImport', () => {
  beforeEach(() => {
    mocks.fetchSongsAfterScan.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('enter / over 置为悬停态，leave 退出悬停态', async () => {
    const { hook, handler } = await setupHook()

    emit(handler, { type: 'enter', paths: [] })
    expect(hook.result.current.osDragActive).toBe(true)

    emit(handler, { type: 'over', paths: [] })
    expect(hook.result.current.osDragActive).toBe(true)

    emit(handler, { type: 'leave', paths: [] })
    expect(hook.result.current.osDragActive).toBe(false)
  })

  it('drop 时退出悬停态；路径为空不触发导入', async () => {
    const { hook, handler } = await setupHook()

    emit(handler, { type: 'enter', paths: [] })
    expect(hook.result.current.osDragActive).toBe(true)

    emit(handler, { type: 'drop', paths: [] })
    expect(hook.result.current.osDragActive).toBe(false)
    expect(mocks.importDroppedPaths).not.toHaveBeenCalled()
  })

  it('drop 后导入路径、刷新曲库并弹出成功 toast（含副文件夹 / 忽略 / 元数据失败 details）', async () => {
    mocks.importDroppedPaths.mockResolvedValue({
      added_secondary_folders: ['/Music/extra'],
      ignored_paths: ['/x.txt'],
      summary: { ...okResult.summary, metadata_errors: 2 },
    })

    const { handler } = await setupHook()
    emit(handler, { type: 'drop', paths: ['/a.mp3', '/b.mp3'] })

    await waitFor(() => expect(mocks.importDroppedPaths).toHaveBeenCalledTimes(1))
    expect(mocks.importDroppedPaths).toHaveBeenCalledWith(['/a.mp3', '/b.mp3'])
    await waitFor(() => expect(mocks.fetchSongsAfterScan).toHaveBeenCalledTimes(1))
    expect(toast.success).toHaveBeenCalledWith('已导入拖入的内容并刷新曲库', {
      description: '已自动添加 1 个副文件夹；已忽略 1 项；2 首元数据读取失败',
    })
  })

  it('全部路径被忽略时提示「没有可导入的音频文件」并列出忽略项', async () => {
    mocks.importDroppedPaths.mockResolvedValue({
      added_secondary_folders: [],
      ignored_paths: ['/x.txt', '/y.txt'],
      summary: okResult.summary,
    })

    const { handler } = await setupHook()
    emit(handler, { type: 'drop', paths: ['/x.txt', '/y.txt'] })

    await waitFor(() => expect(mocks.importDroppedPaths).toHaveBeenCalledTimes(1))
    expect(toast).toHaveBeenCalledWith('没有可导入的音频文件', { description: '已忽略 2 项' })
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('连续两次 drop：运行期间第二次入队，首轮结束后串行消费第二批', async () => {
    const firstBatch = deferred<typeof okResult>()
    mocks.importDroppedPaths
      .mockImplementationOnce(() => firstBatch.promise)
      .mockResolvedValue(okResult)

    const { handler } = await setupHook()

    emit(handler, { type: 'drop', paths: ['/a.mp3'] })
    await waitFor(() => expect(mocks.importDroppedPaths).toHaveBeenCalledTimes(1))

    // 首轮仍在 in-flight：第二批只入队，不重入 flush
    emit(handler, { type: 'drop', paths: ['/b.mp3'] })
    expect(mocks.importDroppedPaths).toHaveBeenCalledTimes(1)

    act(() => {
      firstBatch.resolve(okResult)
    })
    await waitFor(() => expect(mocks.importDroppedPaths).toHaveBeenCalledTimes(2))
    expect(mocks.importDroppedPaths).toHaveBeenLastCalledWith(['/b.mp3'])
    await waitFor(() => expect(mocks.fetchSongsAfterScan).toHaveBeenCalledTimes(2))
  })

  it('卸载时注销监听并重置悬停态，卸载后迟到事件不再触发导入', async () => {
    const { hook, handler, unlisten } = await setupHook()

    emit(handler, { type: 'enter', paths: [] })
    expect(hook.result.current.osDragActive).toBe(true)

    act(() => {
      hook.unmount()
    })
    expect(unlisten).toHaveBeenCalledTimes(1)

    // 卸载后回调已被 cancelled 标记短路：不应再发导入请求或抛错
    emit(handler, { type: 'drop', paths: ['/late.mp3'] })
    expect(mocks.importDroppedPaths).not.toHaveBeenCalled()
  })

  it('监听注册失败时打印错误日志，不抛出未捕获异常', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.onDragDropEvent.mockRejectedValue(new Error('register failed'))

    renderHook(() => useFileDropImport({ fetchSongsAfterScan: mocks.fetchSongsAfterScan }))
    await waitFor(() => expect(consoleSpy).toHaveBeenCalled())
    expect(consoleSpy).toHaveBeenCalledWith('注册文件拖入监听失败:', expect.any(Error))
    consoleSpy.mockRestore()
  })

  it('导入写命令超时结果未知：刷新曲库并提示未确认，不再报确定失败（S5-10）', async () => {
    mocks.importDroppedPaths.mockRejectedValue(
      new InvokeTimeoutError('import_dropped_paths', 1_800_000, 'write')
    )
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { handler } = await setupHook()
    emit(handler, { type: 'drop', paths: ['/a.mp3'] })

    await waitFor(() => expect(mocks.importDroppedPaths).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(mocks.fetchSongsAfterScan).toHaveBeenCalledTimes(1))
    expect(toast.warning).toHaveBeenCalledWith('导入拖入的歌曲结果未确认', {
      description: '操作可能已生效，已刷新最新数据，请核对。',
      duration: 7000,
    })
    expect(errorSpy).not.toHaveBeenCalled()
  })
})
