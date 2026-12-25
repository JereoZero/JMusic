import { ListMusic } from 'lucide-react'
import { coverDataUrl } from '../../utils/coverImage'
import { useSongCover } from '../../hooks/useSongCover'

export function PopupPlaylistCover({ coverPath }: { coverPath: string | null }) {
  const { cover } = useSongCover(coverPath ?? '', 'small')
  return (
    <div className="w-9 h-9 rounded-[8px] flex-shrink-0 overflow-hidden bg-[var(--surface-3)] flex items-center justify-center">
      {cover ? (
        <img
          src={coverDataUrl(cover) ?? ''}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="w-full h-full object-cover"
        />
      ) : (
        <ListMusic size={16} className="text-zinc-500" />
      )}
    </div>
  )
}
