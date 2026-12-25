import { CheckSquare, Eye, Heart, ListChecks, Plus, X } from 'lucide-react'
import type {
  TitleSortType,
  ArtistSortType,
  AlbumSortType,
  PlayCountSortType,
  DurationSortType,
} from '../../hooks'
import { cn } from '../../utils/cn'
import { getSongListGridColumns, type SongListColumnConfig } from '../songListColumns'
import { getSortIcon } from './songListShared'
import { ClockIcon, SortButton } from './SongListParts'
import Tooltip from '../Tooltip'

interface SongListHeaderProps {
  columnConfig: SongListColumnConfig
  selectionMode: boolean
  onToggleSelectionMode: () => void
  scrollbarWidth: number
  titleSort: TitleSortType
  artistSort: ArtistSortType
  albumSort: AlbumSortType
  playCountSort: PlayCountSortType
  durationSort: DurationSortType
  onTitleSort?: () => void
  onArtistSort?: () => void
  onAlbumSort?: () => void
  onPlayCountSort?: () => void
  onDurationSort?: () => void
}

/** 表头：多选切换 + 标题/歌手/专辑/播放次数/时长排序按钮，列宽与行内网格一致。 */
export function SongListHeader({
  columnConfig,
  selectionMode,
  onToggleSelectionMode,
  scrollbarWidth,
  titleSort,
  artistSort,
  albumSort,
  playCountSort,
  durationSort,
  onTitleSort,
  onArtistSort,
  onAlbumSort,
  onPlayCountSort,
  onDurationSort,
}: SongListHeaderProps) {
  return (
    <div
      className="grid items-center h-10 px-6 eyebrow border-b border-[color:var(--hairline)] select-none flex-shrink-0"
      style={{
        gridTemplateColumns: getSongListGridColumns(columnConfig),
        gap: '16px',
        // 右内边距 = 原 px-6（1.5rem）+ 滚动条占宽，让列宽与列表行一致
        paddingRight: `calc(1.5rem + ${scrollbarWidth}px)`,
      }}
    >
      <div className="flex justify-center items-center">
        <Tooltip label={selectionMode ? '退出多选模式' : '批量选择歌曲'} side="bottom" align="left">
          <button
            type="button"
            onClick={onToggleSelectionMode}
            aria-label={selectionMode ? '退出多选模式' : '批量选择歌曲'}
            aria-pressed={selectionMode}
            className={cn(
              'm3-state gravity-press-soft flex items-center gap-1 rounded-full px-1.5 py-1 text-[10px] font-medium transition-colors',
              selectionMode ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
            )}
            style={selectionMode ? { backgroundColor: 'var(--primary-container)' } : undefined}
          >
            {selectionMode ? <CheckSquare size={12} /> : <ListChecks size={12} />}
            <span>{selectionMode ? '完成' : '多选'}</span>
          </button>
        </Tooltip>
      </div>

      <div className="flex items-center gap-4 min-w-0">
        <SortButton onClick={onTitleSort} disabled={!onTitleSort}>
          <span>标题</span>
          {getSortIcon(titleSort) && (
            <span className="text-zinc-500">{getSortIcon(titleSort)}</span>
          )}
        </SortButton>

        <SortButton onClick={onArtistSort} disabled={!onArtistSort}>
          <span>歌手名</span>
          {getSortIcon(artistSort) && (
            <span className="text-zinc-500">{getSortIcon(artistSort)}</span>
          )}
        </SortButton>
      </div>

      <SortButton onClick={onAlbumSort} disabled={!onAlbumSort} className="hidden md:flex">
        <span>专辑</span>
        {getSortIcon(albumSort) && <span className="text-zinc-500">{getSortIcon(albumSort)}</span>}
      </SortButton>

      {columnConfig.showPlayCount && (
        <div className="hidden md:flex justify-center">
          <SortButton onClick={onPlayCountSort} disabled={!onPlayCountSort}>
            <span className="whitespace-nowrap">播放次数</span>
            {getSortIcon(playCountSort) && (
              <span className="text-zinc-500">{getSortIcon(playCountSort)}</span>
            )}
          </SortButton>
        </div>
      )}

      {columnConfig.showAddToPlaylist && (
        <div className="flex justify-center">
          <Tooltip label="添加到歌单" side="bottom">
            <span className="inline-flex items-center justify-center" aria-label="添加到歌单">
              <Plus size={14} />
            </span>
          </Tooltip>
        </div>
      )}

      {columnConfig.showLike && (
        <div className="flex justify-center">
          <Tooltip label="我喜欢" side="bottom">
            <span className="inline-flex items-center justify-center" aria-label="我喜欢">
              <Heart size={14} />
            </span>
          </Tooltip>
        </div>
      )}

      {columnConfig.showHide && (
        <div className="flex justify-center">
          <Tooltip label="隐藏歌曲" side="bottom">
            <span className="inline-flex items-center justify-center" aria-label="隐藏歌曲">
              <Eye size={14} />
            </span>
          </Tooltip>
        </div>
      )}

      {columnConfig.showRemove && (
        <div className="flex justify-center">
          <Tooltip label="从歌单移除" side="bottom">
            <span className="inline-flex items-center justify-center" aria-label="从歌单移除">
              <X size={14} />
            </span>
          </Tooltip>
        </div>
      )}

      <div className="flex justify-center items-center">
        <Tooltip label="歌曲时长 · 点击排序" side="bottom">
          <SortButton
            onClick={onDurationSort}
            disabled={!onDurationSort}
            ariaLabel="按歌曲时长排序"
          >
            <ClockIcon size={14} />
            {getSortIcon(durationSort) && (
              <span className="text-zinc-500">{getSortIcon(durationSort)}</span>
            )}
          </SortButton>
        </Tooltip>
      </div>
    </div>
  )
}
