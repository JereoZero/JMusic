import { useOverlayPresence } from '../hooks/useOverlayPresence'

const DROP_OVERLAY_EXIT_MS = 120

/**
 * 文件拖入导入遮罩：拖入时淡入并轻抬中心卡片，离开/松手后保留 120ms closing 淡出，
 * 减少动态效果或低性能模式由 useOverlayPresence 直接卸载。
 */
export default function DropImportOverlay({ active }: { active: boolean }) {
  const presence = useOverlayPresence(active ? true : null, DROP_OVERLAY_EXIT_MS)
  if (!presence.value) return null

  return (
    <div
      data-drop-import-overlay
      data-state={presence.leaving ? 'closing' : 'open'}
      className="drop-import-overlay pointer-events-none fixed inset-3 z-[200] flex items-center justify-center rounded-[24px] border-2 border-dashed border-white/50 bg-[var(--scrim)]"
    >
      <div className="drop-import-overlay-card theme-overlay rounded-[20px] border border-[color:var(--hairline)] bg-[var(--surface-2)] px-6 py-4 text-center shadow-[0_18px_48px_-16px_rgba(0,0,0,0.85)]">
        <p className="text-[15px] font-semibold text-white">松开导入到曲库</p>
        <p className="mt-1 text-[12px] text-zinc-400">
          歌曲不在主目录时会自动把所在文件夹添加为副文件夹
        </p>
      </div>
    </div>
  )
}
