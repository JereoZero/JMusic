import { useUpdateStore } from '../stores/updateStore'

/**
 * 检查应用更新（只检测并提示，不自动下载/安装）。
 *
 * 状态保存在全局 `updateStore`：App 启动时自动检查一次、侧栏显示更新红点、
 * 设置页展示新版本并复制升级提示词三者共享同一份结果，不会重复请求 GitHub API。
 */
export function useUpdateCheck() {
  const updateInfo = useUpdateStore((s) => s.updateInfo)
  const isChecking = useUpdateStore((s) => s.isChecking)
  const error = useUpdateStore((s) => s.error)
  const checkUpdate = useUpdateStore((s) => s.checkUpdate)
  const clearUpdateInfo = useUpdateStore((s) => s.clearUpdateInfo)

  return {
    updateInfo,
    isChecking,
    error,
    checkUpdate,
    clearUpdateInfo,
  }
}
