import { memo, useCallback, useMemo } from 'react'
import { coverDataUrl } from '../utils/coverImage'
import { PRIMARY_COLOR_CSS_VAR } from '../config/themes'
import { Heart, Eye, EyeOff, AlertCircle, Play, Check, X, Plus } from 'lucide-react'
import type { Song } from '../types'
import { formatDuration } from '../utils/format'
import { useSongCover } from '../hooks/useSongCover'
import { useEntityNavStore } from '../stores/entityNavStore'
import { APP_CONFIG } from '../config'
import { AUDIO_FORMATS } from '../constants'
import { cn } from '../utils/cn'
import Tooltip from './Tooltip'
import { albumKeyOfSong } from '../utils/albums'
import { artistKeyOfName, parseArtists } from '../utils/artists'
import HighlightText from './HighlightText'
import { getSongListGridColumns, type SongListColumnConfig } from './songListColumns'

/** 行内「歌手 / 专辑」跳转链接的通用样式：平时与次要文字一致，hover 才显出可点性 */
const ENTITY_LINK_CLASS =
  'text-left truncate transition-colors hover:text-white hover:underline underline-offset-2 decoration-white/40'

const UNSUPPORTED = new Set<string>(AUDIO_FORMATS.unsupported)
// 加密格式也视为可播放：NCM 由后端内置解密，其余加密格式由底层工具处理。
const SUPPORTED_FORMATS: Set<string> = new Set([
  ...AUDIO_FORMATS.normal.filter((f) => !UNSUPPORTED.has(f)),
  ...AUDIO_FORMATS.encrypted,
])

function isSupportedFormat(path: string): boolean {
  const ext = path.toLowerCase().split('.').pop()
  return ext ? SUPPORTED_FORMATS.has(ext) : false
}

export interface SongItemProps {
  song: Song
  /** 当前搜索词：高亮歌名 / 歌手 / 专辑命中片段 */
  searchQuery?: string
  index: number
  isCurrent: boolean
  isLiked: boolean
  isHidden: boolean
  isSelected?: boolean
  /** 刚通过「正在播放」定位到这一行：短暂脉冲高亮 */
  isLocateTarget?: boolean
  /** 高亮动画变体：连续定位同一行时在 A/B 动画间切换以重启脉冲 */
  locatePulseAlt?: boolean
  /** 播放次数（仅本地音乐列表传入并显示；未传时不渲染这一列） */
  playCount?: number
  /** 多选模式：整行点击 = 勾选/取消勾选，行首显示复选框 */
  selectionMode?: boolean
  /** 勾选 / 取消勾选这一首（行首复选框与多选模式下的整行点击共用） */
  onToggleSelect?: (song: Song, index: number, e: React.MouseEvent) => void
  columnConfig: SongListColumnConfig
  onToggleLike: (path: string) => void
  onToggleHidden: (path: string) => void
  /** 把这一首加入歌单（打开歌单选择浮层，锚定在触发按钮上） */
  onAddToPlaylist?: (path: string, anchorEl: HTMLElement) => void
  /** 右键菜单（由 SongList 决定作用于单首还是整个多选选区） */
  onContextMenu?: (song: Song, e: React.MouseEvent) => void
  /** 歌单详情：从当前歌单移除该曲目 */
  onRemoveFromPlaylist?: (path: string) => void
  onItemClick?: (song: Song, index: number, e: React.MouseEvent) => void
  /** 键盘导航的当前活动行 */
  isActive?: boolean
}

const SongItem = memo(function SongItem({
  song,
  searchQuery,
  index,
  isCurrent,
  isLiked,
  isHidden,
  isSelected = false,
  isLocateTarget = false,
  locatePulseAlt = false,
  playCount,
  selectionMode = false,
  onToggleSelect,
  columnConfig,
  onToggleLike,
  onToggleHidden,
  onAddToPlaylist,
  onContextMenu,
  onRemoveFromPlaylist,
  onItemClick,
  isActive = false,
}: SongItemProps) {
  const { cover } = useSongCover(song.path)
  const isPlayable = isSupportedFormat(song.path)
  const primaryColor = PRIMARY_COLOR_CSS_VAR
  const navigate = useEntityNavStore((s) => s.navigate)

  // 合唱歌曲拆成多位歌手，行内每段各自可点，跳到对应歌手的歌曲列表
  const artistNames = useMemo(() => parseArtists(song.artist), [song.artist])
  const albumName = song.album?.trim() ?? ''

  const handleOpenArtist = useCallback(
    (name: string) => (e: React.MouseEvent) => {
      e.stopPropagation()
      navigate({ type: 'artist', key: artistKeyOfName(name) })
    },
    [navigate]
  )

  const handleOpenAlbum = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      navigate({ type: 'album', key: albumKeyOfSong(song) })
    },
    [navigate, song]
  )

  const handleToggleLike = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      onToggleLike(song.path)
    },
    [onToggleLike, song.path]
  )

  const handleToggleHidden = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      onToggleHidden(song.path)
    },
    [onToggleHidden, song.path]
  )

  const handleRemoveFromPlaylist = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      onRemoveFromPlaylist?.(song.path)
    },
    [onRemoveFromPlaylist, song.path]
  )

  const handleAddToPlaylist = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      onAddToPlaylist?.(song.path, e.currentTarget as HTMLElement)
    },
    [onAddToPlaylist, song.path]
  )

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (!onContextMenu) return
      e.preventDefault()
      onContextMenu(song, e)
    },
    [onContextMenu, song]
  )

  // 单击交由 SongList 处理：普通点击播放；Cmd/Ctrl/Shift 或多选模式下点击勾选
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (!isPlayable && !selectionMode) return
      if (onItemClick) onItemClick(song, index, e)
    },
    [isPlayable, selectionMode, onItemClick, song, index]
  )

  return (
    <div
      className={cn(
        'song-item m3-state group grid items-center mx-2 rounded-[16px]',
        'cursor-pointer',
        isCurrent && 'bg-white/[0.06]',
        isLocateTarget && cn('song-locate-pulse', locatePulseAlt && 'song-locate-pulse-alt'),
        isActive && !isSelected && 'ring-1 ring-inset ring-white/15',
        !isPlayable && 'opacity-50'
      )}
      style={{
        height: '100%',
        gridTemplateColumns: getSongListGridColumns(columnConfig),
        gap: '16px',
        // 选中 / 正在播放：只用 tonal container 底色区分（不加左侧指示条 ——
        // 圆角行上的 inset 竖条会被渲染成一段弧线，看起来像半个括号）
        ...(isSelected
          ? { backgroundColor: `color-mix(in srgb, ${primaryColor} 16%, transparent)` }
          : isCurrent
            ? { backgroundColor: `color-mix(in srgb, ${primaryColor} 12%, transparent)` }
            : undefined),
      }}
      data-song-item
      data-context-hint={onContextMenu ? 'true' : undefined}
      data-song-index={index}
      data-active={isActive || undefined}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
    >
      <div className="flex justify-center items-center text-[13px] tabular-nums">
        {onToggleSelect ? (
          <button
            type="button"
            role="checkbox"
            aria-checked={isSelected}
            aria-label={isSelected ? `取消选择「${song.title}」` : `选择「${song.title}」`}
            onClick={(e) => {
              e.stopPropagation()
              onToggleSelect(song, index, e)
            }}
            className="hit-expand [--hit-expand:10px] relative flex h-5 w-5 items-center justify-center rounded-[6px] cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/40"
          >
            {isSelected ? (
              <span
                className="w-4 h-4 rounded flex items-center justify-center"
                style={{ backgroundColor: primaryColor }}
              >
                <Check size={12} className="text-white" />
              </span>
            ) : selectionMode ? (
              <span className="w-4 h-4 rounded border border-white/40 bg-white/[0.04]" />
            ) : (
              <>
                {isCurrent ? (
                  <div className="flex items-center justify-end gap-0.5 transition-opacity group-hover:opacity-0">
                    {/* H3 修复：CSS keyframes 替代 motion.div，避免每行注册独立 RAF 订阅 */}
                    <div className="eq-bar" style={{ backgroundColor: primaryColor }} />
                    <div
                      className="eq-bar eq-bar-delay-1"
                      style={{ backgroundColor: primaryColor }}
                    />
                    <div
                      className="eq-bar eq-bar-delay-2"
                      style={{ backgroundColor: primaryColor }}
                    />
                  </div>
                ) : (
                  <span className="text-zinc-600 group-hover:text-zinc-400 transition-opacity group-hover:opacity-0">
                    {index + 1}
                  </span>
                )}
                <span
                  aria-hidden
                  className="absolute w-4 h-4 rounded border border-white/35 bg-white/[0.04] opacity-0 group-hover:opacity-100 transition-opacity"
                />
              </>
            )}
          </button>
        ) : isSelected ? (
          <div
            className="w-4 h-4 rounded flex items-center justify-center"
            style={{ backgroundColor: primaryColor }}
          >
            <Check size={12} className="text-white" />
          </div>
        ) : isCurrent ? (
          <div className="flex items-center justify-end gap-0.5">
            <div className="eq-bar" style={{ backgroundColor: primaryColor }} />
            <div className="eq-bar eq-bar-delay-1" style={{ backgroundColor: primaryColor }} />
            <div className="eq-bar eq-bar-delay-2" style={{ backgroundColor: primaryColor }} />
          </div>
        ) : (
          <span className="text-zinc-600 group-hover:text-zinc-400 transition-colors">
            {index + 1}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3 min-w-0 overflow-hidden">
        <div className="relative w-10 h-10 rounded-[12px] flex-shrink-0 overflow-hidden bg-white/5 border border-white/10 transition-colors duration-150 group-hover:border-white/25">
          {cover ? (
            <img
              src={coverDataUrl(cover) ?? ''}
              alt={song.title}
              decoding="async"
              className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.06]"
              draggable={false}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <svg className="w-5 h-5 text-zinc-600" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
              </svg>
            </div>
          )}
          <div className="absolute inset-0 bg-[var(--scrim)] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
            <Play size={16} className="text-white ml-0.5" fill="currentColor" />
          </div>
        </div>
        <div className="min-w-0 flex-1 overflow-hidden">
          <div className="text-[13px] font-medium truncate flex items-center gap-2 leading-tight">
            <span className="truncate" style={{ color: isCurrent ? primaryColor : undefined }}>
              <HighlightText text={song.title} query={searchQuery} />
            </span>
            {!isPlayable && (
              <span className="flex items-center gap-1 text-[10px] font-medium text-red-400 bg-red-400/10 px-1.5 py-0.5 rounded flex-shrink-0">
                <AlertCircle size={11} />
                不支持
              </span>
            )}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5 flex items-center gap-x-1 overflow-hidden whitespace-nowrap group-hover:text-zinc-400 transition-colors">
            {artistNames.map((name, i) => (
              <span key={name} className="inline-flex items-center gap-x-1 min-w-0">
                {i > 0 && <span className="text-zinc-600 flex-shrink-0">、</span>}
                <Tooltip label={`查看歌手 ${name}`} side="top" className="contents">
                  <button
                    type="button"
                    onClick={handleOpenArtist(name)}
                    className={ENTITY_LINK_CLASS}
                    aria-label={`查看歌手 ${name} 的全部歌曲`}
                  >
                    <HighlightText text={name} query={searchQuery} />
                  </button>
                </Tooltip>
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="hidden md:block overflow-hidden">
        {albumName ? (
          <Tooltip label={`查看专辑 ${albumName}`} side="top" className="contents">
            <button
              type="button"
              onClick={handleOpenAlbum}
              className={cn(ENTITY_LINK_CLASS, 'text-[11px] text-zinc-600 block max-w-full')}
              aria-label={`查看专辑 ${albumName}`}
            >
              <HighlightText text={albumName} query={searchQuery} />
            </button>
          </Tooltip>
        ) : (
          <span className="text-[11px] text-zinc-600 truncate block">-</span>
        )}
      </div>

      {playCount !== undefined && (
        <div className="hidden md:flex justify-center">
          <span className="text-[11px] text-zinc-500 tabular-nums" title={`已播放 ${playCount} 次`}>
            {playCount}
          </span>
        </div>
      )}

      {columnConfig.showAddToPlaylist && onAddToPlaylist && (
        <div className="flex justify-center">
          <Tooltip label="加入歌单">
            <button
              onClick={handleAddToPlaylist}
              className="hit-expand [--hit-expand:4px] m3-state gravity-press p-2 rounded-full opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              aria-label={`把「${song.title}」加入歌单`}
            >
              <Plus size={16} className="text-zinc-500" />
            </button>
          </Tooltip>
        </div>
      )}

      {columnConfig.showLike && (
        <div className="flex justify-center">
          <Tooltip label={isLiked ? '取消喜欢' : '添加到喜欢'}>
            <button
              onClick={handleToggleLike}
              className={cn(
                'hit-expand [--hit-expand:4px] m3-state gravity-press p-2 rounded-full',
                'opacity-0 group-hover:opacity-100',
                isLiked && 'opacity-100'
              )}
              aria-label={isLiked ? '取消喜欢' : '添加到喜欢'}
              aria-pressed={isLiked}
            >
              <Heart
                size={16}
                style={{
                  color: isLiked ? primaryColor : APP_CONFIG.theme.iconInactive,
                  fill: isLiked ? primaryColor : 'none',
                }}
              />
            </button>
          </Tooltip>
        </div>
      )}

      {columnConfig.showHide && (
        <div className="flex justify-center">
          <Tooltip label={isHidden ? '取消隐藏' : '隐藏歌曲'}>
            <button
              onClick={handleToggleHidden}
              className={cn(
                'hit-expand [--hit-expand:4px] m3-state gravity-press p-2 rounded-full',
                'opacity-0 group-hover:opacity-100',
                isHidden && 'opacity-100'
              )}
              aria-label={isHidden ? '取消隐藏' : '隐藏歌曲'}
              aria-pressed={isHidden}
            >
              {isHidden ? (
                <EyeOff size={16} className="text-zinc-500" />
              ) : (
                <Eye size={16} className="text-zinc-500" />
              )}
            </button>
          </Tooltip>
        </div>
      )}

      {columnConfig.showRemove && onRemoveFromPlaylist && (
        <div className="flex justify-center">
          <Tooltip label="从歌单移除">
            <button
              onClick={handleRemoveFromPlaylist}
              className="hit-expand [--hit-expand:4px] m3-state gravity-press p-2 rounded-full text-zinc-500 hover:text-red-400"
              aria-label="从歌单移除"
            >
              <X size={16} />
            </button>
          </Tooltip>
        </div>
      )}

      <div className="flex justify-center items-center">
        <span className="text-[12px] text-zinc-600 tabular-nums">
          {formatDuration(song.duration)}
        </span>
      </div>
    </div>
  )
})

export default SongItem
