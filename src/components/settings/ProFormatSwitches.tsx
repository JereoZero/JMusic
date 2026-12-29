import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import * as api from '../../api/modules'
import type { ProFormatSwitchesResponse } from '../../api/modules/system'
import { useLibraryStore } from '../../stores/libraryStore'
import { usePlayerStore } from '../../stores/playerStore'
import { HiddenFeatureSwitchRow } from './StandardHiddenFeatureSwitches'
import { PRO_FORMAT_SWITCH_OPTIONS, type ProFormatSwitchOption } from './proFormatSwitchOptions'

function entriesFromResponse(response: ProFormatSwitchesResponse): Record<string, boolean> {
  return Object.fromEntries(response.switches.map((item) => [item.format, item.enabled]))
}

function pathMatchesFormat(path: string, formatId: string): boolean {
  const ext = path.toLowerCase().split('.').pop()
  return ext === formatId
}

/**
 * 设置 → 调试 → 开发者模式 → 「Pro 扩展格式」分组。
 *
 * - 只负责展示与切换 Pro 扩展格式运行时开关；受 advancedSwitch 锁定；
 * - 开关持久化到后端 settings，成功后刷新 supportedFormats、必要时停止当前曲并重扫曲库；
 * - 关闭开发者模式只隐藏本组件，不改变开关状态与生效。
 */
export default function ProFormatSwitches({
  advancedSwitch,
  primaryColor,
}: {
  advancedSwitch: boolean
  primaryColor: string
}) {
  const [switches, setSwitches] = useState<Record<string, boolean> | null>(null)
  const [isProBuild, setIsProBuild] = useState(true)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [pendingFormat, setPendingFormat] = useState<string | null>(null)

  const loadSwitches = useCallback(async () => {
    setLoading(true)
    setLoadError(false)
    try {
      const response = await api.getProFormatSwitches()
      if (!response?.pro_formats) {
        setIsProBuild(false)
        setSwitches({})
        return
      }
      setIsProBuild(true)
      setSwitches(entriesFromResponse(response))
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSwitches()
  }, [loadSwitches])

  const handleToggle = useCallback(
    async (option: ProFormatSwitchOption, currentEnabled: boolean) => {
      if (!advancedSwitch || pendingFormat !== null) return
      const nextEnabled = !currentEnabled
      setPendingFormat(option.id)
      // 乐观更新，失败时回滚到切换前的值
      setSwitches((previous) => (previous ? { ...previous, [option.id]: nextEnabled } : previous))

      let response: ProFormatSwitchesResponse
      try {
        response = await api.setProFormatSwitch(option.id, nextEnabled)
      } catch (error) {
        setSwitches((previous) =>
          previous ? { ...previous, [option.id]: currentEnabled } : previous
        )
        setPendingFormat(null)
        const message = error instanceof Error ? error.message : '未知错误'
        toast.error(`切换 ${option.label} 失败：${message}`)
        return
      }

      setSwitches(entriesFromResponse(response))
      try {
        const libraryStore = useLibraryStore.getState()
        await libraryStore.fetchSupportedFormats()

        if (!nextEnabled) {
          const currentSong = usePlayerStore.getState().currentSong
          if (currentSong && pathMatchesFormat(currentSong.path, option.id)) {
            try {
              await usePlayerStore.getState().stop()
            } catch (error) {
              const message = error instanceof Error ? error.message : '未知错误'
              toast.error(`已关闭 ${option.label}，但停止当前播放失败：${message}`)
            }
          }
        }

        let folder = ''
        try {
          folder = (await api.getPrimaryMusicFolder()).trim()
        } catch (error) {
          const message = error instanceof Error ? error.message : '未知错误'
          toast.error(`扩展格式开关已保存，但读取音乐文件夹失败：${message}`)
          return
        }
        if (!folder) {
          toast.success(`已${nextEnabled ? '开启' : '关闭'} ${option.label}`, {
            description: '尚未设置音乐文件夹，未自动重新扫描曲库。',
          })
          return
        }
        await libraryStore.refreshAll()
      } catch (error) {
        const message = error instanceof Error ? error.message : '未知错误'
        toast.error(`扩展格式开关已保存，但自动重新扫描曲库失败：${message}`)
      } finally {
        setPendingFormat(null)
      }
    },
    [advancedSwitch, pendingFormat]
  )

  if (!isProBuild) return null
  if (loading && switches === null) {
    return (
      <div data-pro-format-switches className="space-y-2">
        <p className="text-[11px] font-medium text-zinc-400">Pro 扩展格式</p>
        <p className="text-[11px] text-zinc-500">正在读取扩展格式开关...</p>
      </div>
    )
  }
  if (loadError && switches === null) {
    return (
      <div data-pro-format-switches className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] font-medium text-zinc-400">Pro 扩展格式</p>
          <button
            type="button"
            onClick={() => void loadSwitches()}
            className="text-[11px] text-zinc-400 underline-offset-2 hover:text-white hover:underline"
          >
            重新读取
          </button>
        </div>
        <p className="text-[11px] text-red-400">读取 Pro 扩展格式开关失败</p>
      </div>
    )
  }

  return (
    <div data-pro-format-switches className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-medium text-zinc-400">Pro 扩展格式</p>
        <p className="text-[10px] text-zinc-500">仅 Pro 版生效；切换后自动刷新曲库与隐藏列表</p>
      </div>
      {PRO_FORMAT_SWITCH_OPTIONS.map((option) => {
        const enabled = switches?.[option.id] ?? false
        const disabled = !advancedSwitch || loading || pendingFormat !== null
        return (
          <HiddenFeatureSwitchRow
            key={option.id}
            featureId={`pro-format-${option.id}`}
            label={option.label}
            description={option.description}
            checked={enabled}
            disabled={disabled}
            badge={pendingFormat === option.id ? '处理中…' : option.badge}
            primaryColor={primaryColor}
            onChange={() => {
              void handleToggle(option, enabled)
            }}
          />
        )
      })}
    </div>
  )
}
