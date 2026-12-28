import {
  CheckSquare,
  Eye,
  EyeOff,
  Heart,
  HeartOff,
  ListChecks,
  ListPlus,
  Plus,
  X,
} from 'lucide-react'
import type { Song } from '../../types'
import { anchorFromElement, type AnchorRect } from '../../utils/anchor'
import { cn } from '../../utils/cn'
import OneShotEntranceDiv from '../OneShotEntranceDiv'
import { getSongListGridColumns, type SongListColumnConfig } from '../songListColumns'
import { BATCH_BTN_CLASS, BATCH_GRID_BTN_CLASS } from './songListShared'

interface SongListToolbarProps {
  columnConfig: SongListColumnConfig
  selectionMode: boolean
  selectedPaths: Set<string>
  selectedList: string[]
  songs: Song[]
  scrollbarWidth: number
  showLikeButton: boolean
  showHiddenButton: boolean
  onSelectAll: () => void
  onInvert: () => void
  /** 仅清空已选路径，保留多选模式（区别于退出多选） */
  onClearPaths: () => void
  onExitSelection: () => void
  onBatchAddToQueue: () => void
  onBatchAddToPlaylist?: (anchor?: AnchorRect) => void
  onBatchLike?: (liked: boolean) => void
  onBatchHide?: (hidden: boolean) => void
  onBatchRemoveFromPlaylist?: (paths: string[]) => void
}

/** 批量操作工具条：两行布局，右侧操作列与表头图标列上下对齐。 */
export function SongListToolbar({
  columnConfig,
  selectionMode,
  selectedPaths,
  selectedList,
  songs,
  scrollbarWidth,
  showLikeButton,
  showHiddenButton,
  onSelectAll,
  onInvert,
  onClearPaths,
  onExitSelection,
  onBatchAddToQueue,
  onBatchAddToPlaylist,
  onBatchLike,
  onBatchHide,
  onBatchRemoveFromPlaylist,
}: SongListToolbarProps) {
  const leadingColumns = 3 + (columnConfig.showPlayCount ? 1 : 0)
  const totalColumns =
    leadingColumns +
    (columnConfig.showAddToPlaylist ? 1 : 0) +
    (columnConfig.showLike ? 1 : 0) +
    (columnConfig.showHide ? 1 : 0) +
    (columnConfig.showRemove ? 1 : 0) +
    1
  let actionColumn = leadingColumns + 1
  const addToPlaylistColumn = columnConfig.showAddToPlaylist ? actionColumn++ : null
  const likeColumn = columnConfig.showLike ? actionColumn++ : null
  const hideColumn = columnConfig.showHide ? actionColumn++ : null
  const removeColumn = columnConfig.showRemove ? actionColumn : null
  const finishColumn = totalColumns
  const hasSelected = selectedPaths.size > 0
  const allSelected = songs.length > 0 && songs.every((s) => selectedPaths.has(s.path))

  return (
    <OneShotEntranceDiv
      role="toolbar"
      aria-label="批量操作"
      className="grid items-center mx-2 my-1.5 px-4 py-1.5 rounded-[20px] shrink-0"
      style={{
        backgroundColor: 'var(--primary-container)',
        gridTemplateColumns: getSongListGridColumns(columnConfig),
        columnGap: '16px',
        rowGap: '4px',
        paddingRight: `calc(1rem + ${scrollbarWidth}px)`,
      }}
    >
      <div
        className="flex min-w-0 flex-col justify-center gap-1.5"
        style={{ gridColumn: `1 / span ${leadingColumns}`, gridRow: '1 / span 2' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-white tabular-nums text-[13px] shrink-0">
            {hasSelected ? `已选 ${selectedPaths.size} 首` : '多选模式'}
          </span>
          <span className="text-[11px] text-zinc-400 truncate">
            {selectionMode ? '点击歌曲勾选 · Shift 连选 · Esc 取消' : 'Shift+点击多选 · Esc 取消'}
          </span>
        </div>
        <div className="flex items-center gap-1 flex-wrap">
          <button
            onClick={() => {
              if (songs.length === 0) return
              if (allSelected) onClearPaths()
              else onSelectAll()
            }}
            className={BATCH_BTN_CLASS}
            title={allSelected ? '取消全选' : '全选当前列表'}
            disabled={songs.length === 0}
          >
            <CheckSquare size={12} />
            <span>{allSelected ? '取消全选' : '全选'}</span>
          </button>
          <button
            onClick={onInvert}
            className={BATCH_BTN_CLASS}
            title="反选当前列表"
            disabled={songs.length === 0}
          >
            <ListChecks size={12} />
            <span>反选</span>
          </button>
          {hasSelected && (
            <button
              onClick={onClearPaths}
              className={BATCH_BTN_CLASS}
              title="清空选择（保留多选模式）"
            >
              <X size={12} />
              <span>清空选择</span>
            </button>
          )}
        </div>
      </div>

      {addToPlaylistColumn !== null && (
        <div
          className="grid grid-rows-2 gap-1"
          style={{ gridColumn: addToPlaylistColumn, gridRow: '1 / span 2' }}
        >
          {hasSelected && (
            <button
              onClick={onBatchAddToQueue}
              className={BATCH_GRID_BTN_CLASS}
              title="添加到播放队列末尾"
              aria-label="加入队列"
            >
              <ListPlus size={12} />
              <span>加入队列</span>
            </button>
          )}
          {hasSelected && onBatchAddToPlaylist && (
            <button
              onClick={(e) => {
                // 不立即清空多选：浮层取消 / 点外部关闭后，原来的选区还在，
                // 避免「误点加入歌单 → 取消 → 已选全没」的挫败感。
                onBatchAddToPlaylist(anchorFromElement(e.currentTarget))
              }}
              className={BATCH_GRID_BTN_CLASS}
              title="添加到歌单"
              aria-label="加入歌单"
            >
              <Plus size={12} />
              <span>加入歌单</span>
            </button>
          )}
        </div>
      )}

      {likeColumn !== null && (
        <div
          className="grid grid-rows-2 gap-1"
          style={{ gridColumn: likeColumn, gridRow: '1 / span 2' }}
        >
          {hasSelected && onBatchLike && showLikeButton && (
            <>
              <button
                onClick={() => onBatchLike(true)}
                className={BATCH_GRID_BTN_CLASS}
                title="批量添加到喜欢"
                aria-label="喜欢"
              >
                <Heart size={12} fill="currentColor" />
                <span>喜欢</span>
              </button>
              <button
                onClick={() => onBatchLike(false)}
                className={BATCH_GRID_BTN_CLASS}
                title="批量取消喜欢"
                aria-label="取消喜欢"
              >
                <HeartOff size={12} />
                <span>取消喜欢</span>
              </button>
            </>
          )}
        </div>
      )}

      {hideColumn !== null && (
        <div
          className="grid grid-rows-2 gap-1"
          style={{ gridColumn: hideColumn, gridRow: '1 / span 2' }}
        >
          {hasSelected && onBatchHide && showHiddenButton && (
            <>
              <button
                onClick={() => onBatchHide(true)}
                className={BATCH_GRID_BTN_CLASS}
                title="批量隐藏"
                aria-label="隐藏"
              >
                <EyeOff size={12} />
                <span>隐藏</span>
              </button>
              <button
                onClick={() => onBatchHide(false)}
                className={BATCH_GRID_BTN_CLASS}
                title="批量恢复（取消隐藏）"
                aria-label="恢复"
              >
                <Eye size={12} />
                <span>恢复</span>
              </button>
            </>
          )}
        </div>
      )}

      {removeColumn !== null && hasSelected && onBatchRemoveFromPlaylist && (
        <button
          onClick={() => {
            onBatchRemoveFromPlaylist(selectedList)
            onExitSelection()
          }}
          className={cn(BATCH_GRID_BTN_CLASS, 'h-full')}
          style={{ gridColumn: removeColumn, gridRow: '1 / span 2' }}
          title="从当前歌单移除"
          aria-label="移出歌单"
        >
          <X size={12} />
          <span>移出歌单</span>
        </button>
      )}

      <button
        onClick={onExitSelection}
        className={cn(BATCH_GRID_BTN_CLASS, 'h-full')}
        style={{ gridColumn: finishColumn, gridRow: '1 / span 2' }}
        title={selectionMode ? '退出多选模式' : '取消选择'}
        aria-label={selectionMode ? '完成' : '取消'}
      >
        <X size={12} />
        <span>{selectionMode ? '完成' : '取消'}</span>
      </button>
    </OneShotEntranceDiv>
  )
}
