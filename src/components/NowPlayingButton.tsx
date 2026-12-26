import { useEffect, useMemo, useRef } from 'react'
import { PRIMARY_COLOR_CSS_VAR } from '../config/themes'
import { LocateFixed } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { usePlayQueueStore, usePlayerSettingsStore } from '../stores/playQueueStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlaylistStore } from '../stores/playlistStore'
import { cn } from '../utils/cn'
import Tooltip from './Tooltip'
import { usePlayerBarSurface } from '../hooks/usePlayerBarSurface'
import { useBackgroundStore } from '../stores/backgroundStore'
import { getMainBackgroundKind } from '../utils/mainBackground'
import { formatPlaybackSourceTooltip, jumpToPlaybackSource } from '../utils/playbackSource'

interface NowPlayingButtonProps {
  /** 点击后定位到当前播放的歌曲 / 专辑 / 歌手 */
  onClick: () => void
  /** @deprecated 悬停提示现由播放来源与播放模式自动生成，仅为兼容旧调用保留 */
  tooltip?: string
  /** 紧凑图标按钮（用于详情页顶部栏） */
  compact?: boolean
  className?: string
}

/**
 * 「正在播放」快捷定位按钮：统一放在各视图标题栏里。
 * 没有正在播放歌曲时禁用，但仍保留 Tooltip 反馈。
 */
export default function NowPlayingButton({
  onClick,
  compact = false,
  className,
}: NowPlayingButtonProps) {
  const currentSong = usePlayerStore((s) => s.currentSong)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const queueSource = usePlayQueueStore((s) => s.queueSource)
  const queueSourceKey = usePlayQueueStore((s) => s.queueSourceKey)
  const playMode = usePlayerSettingsStore((s) => s.settings.playMode)
  const songs = useLibraryStore((s) => s.songs)
  const playlists = usePlaylistStore((s) => s.playlists)
  const fetchPlaylists = usePlaylistStore((s) => s.fetchPlaylists)
  const attemptedPlaylistFetchRef = useRef<string | null>(null)
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  // 平面 1 / 2（且未开玻璃）沿用底边栏同源专辑色；渐变 / 模糊 / 玻璃主题交给主题表面 + 毛玻璃
  const playerBarSurface = usePlayerBarSurface()
  const backgroundMode = useBackgroundStore((s) => s.mode)
  const glassEnabled = useBackgroundStore((s) => s.glass)
  const useFlatSurface = getMainBackgroundKind(backgroundMode) === 'plane' && !glassEnabled
  const disabled = !currentSong

  // 恢复旧队列 / 直接进入其他视图时歌单列表可能尚未加载：按需拉一次以显示歌单名
  useEffect(() => {
    if (queueSource !== 'playlist' || !queueSourceKey) return
    if (playlists.some((playlist) => playlist.id === queueSourceKey)) return
    if (attemptedPlaylistFetchRef.current === queueSourceKey) return
    attemptedPlaylistFetchRef.current = queueSourceKey
    void fetchPlaylists()
  }, [queueSource, queueSourceKey, playlists, fetchPlaylists])

  const sourceTooltip = useMemo(
    () =>
      formatPlaybackSourceTooltip(
        queueSource,
        queueSourceKey,
        currentSong,
        songs,
        playlists,
        playMode
      ),
    [queueSource, queueSourceKey, currentSong, songs, playlists, playMode]
  )

  const handleContextMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    if (!currentSong) return
    jumpToPlaybackSource(queueSource, queueSourceKey)
  }

  return (
    <Tooltip
      label={disabled ? '当前没有正在播放的歌曲' : sourceTooltip}
      description={disabled ? undefined : '右键跳转'}
      side="bottom"
      align="right"
    >
      <button
        type="button"
        onClick={onClick}
        onContextMenu={handleContextMenu}
        disabled={disabled}
        aria-label="正在播放"
        data-testid="now-playing-locate"
        style={useFlatSurface ? { backgroundColor: playerBarSurface } : undefined}
        className={cn(
          'now-playing-button m3-state gravity-press-soft inline-flex items-center justify-center gap-1.5 rounded-full',
          'border border-[color:var(--hairline)] text-zinc-300',
          'hover:text-white hover:border-white/20 transition-[color,border-color] duration-200',
          'disabled:opacity-40 disabled:cursor-default disabled:hover:text-zinc-300 disabled:hover:border-[color:var(--hairline)]',
          compact ? 'w-9 h-9' : 'h-10 px-3.5 text-[12px] font-medium',
          className
        )}
      >
        <span
          aria-hidden="true"
          data-now-playing-icon="true"
          className="inline-flex h-[15px] w-[15px] flex-shrink-0 items-center justify-center"
        >
          {isPlaying && !disabled ? (
            <span className="flex h-3 items-end gap-[2px]">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className={cn('eq-bar', i === 1 && 'eq-bar-delay-1', i === 2 && 'eq-bar-delay-2')}
                  style={{ backgroundColor: primaryColor }}
                />
              ))}
            </span>
          ) : (
            <LocateFixed size={15} />
          )}
        </span>
        {!compact && <span className="whitespace-nowrap">正在播放</span>}
      </button>
    </Tooltip>
  )
}
