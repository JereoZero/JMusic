import { useState } from 'react'
import { ChevronDown, RefreshCw, SlidersHorizontal, Volume2 } from 'lucide-react'
import * as api from '../../api/modules'
import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'
import Tooltip from '../Tooltip'
import {
  SettingsCardHeader,
  SettingsInfoRow,
  SettingsPanel,
  SettingsRows,
} from './SettingsContent'
import { s1ButtonSecondaryClass, s1SegmentButtonClass, s1SegmentedClass } from './settingsContentClasses'

interface SettingsPlaybackCardProps {
  primaryColor: string
  playbackBusy: boolean
  replayGainMode: 'off' | 'track' | 'album'
  outputDevice: string
  outputDevices: api.OutputDeviceInfo[]
  handleChangeReplayGain: (mode: 'off' | 'track' | 'album') => void
  handleChangeOutputDevice: (value: string) => void
  handleRefreshOutputDevices: () => void
}

export default function SettingsPlaybackCard({
  primaryColor,
  playbackBusy,
  replayGainMode,
  outputDevice,
  outputDevices,
  handleChangeReplayGain,
  handleChangeOutputDevice,
  handleRefreshOutputDevices,
}: SettingsPlaybackCardProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false)

  return (
    <SettingsPanel>
      <SettingsCardHeader
        icon={Volume2}
        title="播放设置"
        hint="音质与输出"
      />
      <SettingsRows>
        <SettingsInfoRow
          title="音频输出设备"
          description="切换后当前歌曲继续播放"
        >
          <div className="flex items-center gap-2.5">
            <select
              aria-label="音频输出设备"
              value={outputDevice}
              disabled={playbackBusy}
              onChange={(e) => void handleChangeOutputDevice(e.target.value)}
              className="h-10 max-w-[260px] rounded-full border border-white/[0.095] bg-white/[0.055] px-4 text-[13px] text-white outline-hidden transition-colors duration-200 hover:border-white/25 focus:border-white/30 disabled:opacity-50"
            >
              <option value="">系统默认</option>
              {outputDevices.map((device) => (
                <option key={device.id} value={device.id}>
                  {device.name}
                  {device.is_default ? '（默认）' : ''}
                </option>
              ))}
            </select>
            <Tooltip label="刷新输出设备列表" side="top" align="right">
              <button
                type="button"
                onClick={() => void handleRefreshOutputDevices()}
                disabled={playbackBusy}
                aria-label="刷新输出设备列表"
                className={cn(s1ButtonSecondaryClass, 'w-10 px-0')}
              >
                <RefreshCw size={15} />
              </button>
            </Tooltip>
          </div>
        </SettingsInfoRow>

        <div className="py-4 last:pb-0">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((open) => !open)}
            className="m3-state gravity-press-soft flex w-full items-center justify-between gap-3 py-0.5 text-left"
          >
            <span className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
              <SlidersHorizontal size={15} className="text-zinc-400" />
              高级
            </span>
            <ChevronDown
              size={17}
              className={cn(
                'shrink-0 text-zinc-500 transition-transform duration-200',
                advancedOpen && 'rotate-180'
              )}
            />
          </button>
          {advancedOpen && (
            <div
              data-testid="settings-playback-advanced"
              className="mt-3.5 border-t border-white/[0.07] pt-4"
            >
              <SettingsInfoRow
                title="ReplayGain 响度对齐"
                description="按标签自动平衡音量"
              >
                <div className={s1SegmentedClass}>
                  {(['off', 'track', 'album'] as const).map((mode) => {
                    const active = replayGainMode === mode
                    const label = mode === 'off' ? '关闭' : mode === 'track' ? '按曲目' : '按专辑'
                    return (
                      <button
                        key={mode}
                        type="button"
                        disabled={playbackBusy}
                        aria-pressed={active}
                        onClick={() => handleChangeReplayGain(mode)}
                        className={cn(
                          s1SegmentButtonClass,
                          active
                            ? 'font-semibold shadow'
                            : 'text-zinc-400 hover:text-white'
                        )}
                        style={
                          active
                            ? {
                                backgroundColor: primaryColor,
                                color: getOnPrimary(primaryColor),
                              }
                            : undefined
                        }
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              </SettingsInfoRow>
            </div>
          )}
        </div>
      </SettingsRows>
    </SettingsPanel>
  )
}
