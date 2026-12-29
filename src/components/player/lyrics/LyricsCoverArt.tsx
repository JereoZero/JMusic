import CrossfadeImage from '../../CrossfadeImage'
import { coverDataUrl } from '../../../utils/coverImage'

interface LyricsCoverArtProps {
  coverSrc: string | null
  /** 有封面时作为图片 alt；无封面时仅装饰（aria-hidden） */
  title: string
  imageClassName?: string
  /** 无封面占位图标尺寸 / 颜色类名 */
  placeholderIconClassName?: string
  /** 封面 src 变化时是否禁用 CrossfadeImage 的淡入（共享转场 / 降级图升高清阶段） */
  disableFade?: boolean
  /** 封面交叉淡入时长，需与对应 CSS 动画时长保持一致 */
  fadeMs?: number
}

/**
 * 歌词封面图片或缺省占位图标。
 * 四套沉浸布局与普通歌词页共用：有封面走 CrossfadeImage 淡入，无封面回退到音乐符号占位。
 */
export default function LyricsCoverArt({
  coverSrc,
  title,
  imageClassName,
  placeholderIconClassName,
  disableFade = false,
  fadeMs,
}: LyricsCoverArtProps) {
  if (coverSrc) {
    return (
      <CrossfadeImage
        data-lyrics-cover-art="image"
        src={coverDataUrl(coverSrc) ?? ''}
        alt={title}
        className={imageClassName}
        draggable={false}
        disableFade={disableFade}
        fadeMs={fadeMs}
      />
    )
  }
  return (
    <div
      data-lyrics-cover-art="placeholder"
      className="flex h-full w-full items-center justify-center"
    >
      <svg
        className={placeholderIconClassName ?? 'w-20 h-20 text-white/20'}
        fill="currentColor"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
      </svg>
    </div>
  )
}
