import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_13: VersionEntry[] = [
  {
    version: 'v1.13.7',
    date: '2026-12-28',
    changes: ['兼容性与稳定性：完善兼容性校验与目录刷新逻辑，保持现有功能与界面不变'],
  },
  {
    version: 'v1.13.6',
    date: '2026-12-28',
    changes: [
      '日志与诊断：设置页日志与诊断精简为仅保留「复制日志」按钮，点击即可复制系统日志、持久化日志、操作日志与最近崩溃报告，便于反馈问题',
      '歌单界面：统一歌单新建占位卡的悬停放大与按压回弹反馈',
    ],
  },
  {
    version: 'v1.13.5',
    date: '2026-12-28',
    changes: [
      'Windows Mini 小窗：重做小窗玻璃质感与悬停反馈，控制键布局更统一；播放队列支持平滑滚动并自动居中当前曲目，进出小窗时清理残留提示',
      '歌词与队列修复：修复无歌词结果被缓存后新增歌词不生效的问题；修复暂停态撤销清空队列时短暂出声的问题；修正队列移除日志记录错误，并清理 Mini 窗口尺寸持久化残留',
    ],
  },
  {
    version: 'v1.13.4',
    date: '2026-12-28',
    changes: [
      '播放队列体验：优化队列持久化方式，切歌时只更新轻量会话快照，减少高频写入；重启后继续恢复队列与当前歌曲，旧版队列快照自动迁移',
    ],
  },
  {
    version: 'v1.13.3',
    date: '2026-12-28',
    changes: [
      '专辑浏览反馈：歌手详情可点击统计胶囊统一悬停放大与按压回弹；浏览方式、歌手排序与专辑排序分段筛选采用柔和按压反馈；清除歌手筛选按钮统一悬停与按压缩放',
    ],
  },
  {
    version: 'v1.13.2',
    date: '2026-12-28',
    changes: [
      '悬停与按压反馈：歌词页与歌词菜单按钮、歌单/歌手封面选择器缩略图、队列与各页面清空搜索/筛选按钮统一悬停放大与按压回弹',
      '控件手感修复：修复自定义缩放倍率被默认值覆盖，设置页标签、Apple 歌词播控、Mini 播放器与封面卡片等既有控件恢复各自设定的悬停/按压反馈',
    ],
  },
  {
    version: 'v1.13.1',
    date: '2026-12-28',
    changes: [
      'Apple 歌词样式：新增样式 6（标准版与 Pro 版均可用）和样式 7（Pro 版专属，支持增强 LRC 逐词显示），并补齐播放/暂停弹动与封面联动、切歌淡出淡入、播放模式、喜欢、字号、退出和扫光过渡',
      '歌词体验修复：样式 6/7 上一曲/下一曲滚动只作用于被点击按钮；极低进度条保留圆角最小宽度；歌词全屏「加入歌单」图标居中校正；样式 6/7 播放键图标放大居中并消除悬停细缝',
      '文案同步：Agent 提示词与界面说明更新标准版 / Pro 版的歌词样式范围',
    ],
  },
  {
    version: 'v1.13.0',
    date: '2026-12-28',
    changes: [
      '封面与头像：封面回退按专辑归属歌手匹配并同步同专辑状态，清理已删除的歌手头像缓存，支持损坏封面自愈并扩大局部刷新后的缓存失效范围',
      'Pro 版：Agent 控制与 Agent CLI 仅保留在 Pro 版，标准版不再提供相关入口',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_13: VersionEntry[] = [
  {
    version: 'v1.13.7',
    date: '2026-12-28',
    changes: [
      'Compatibility and stability: refined compatibility checks and folder refresh handling while keeping existing features and UI unchanged',
    ],
  },
  {
    version: 'v1.13.6',
    date: '2026-12-28',
    changes: [
      'Logs & diagnostics: streamlined the Logs & Diagnostics section to a single “Copy Logs” button that copies system, persistent and operation logs plus recent crash reports for easier issue reports',
      'Playlist UI: unified hover and press feedback for the new-playlist placeholder card',
    ],
  },
  {
    version: 'v1.13.5',
    date: '2026-12-28',
    changes: [
      'Windows Mini: reworked mini-player glass and hover feedback, refined control layout, and added smooth queue scrolling that keeps the current track centered; stale toasts are cleared when entering or leaving Mini',
      'Lyrics and queue fixes: fixed cached missing-lyrics results preventing newly added lyrics from appearing; fixed a brief audio blip when undoing a queue clear while paused; corrected the removed-track name in queue operation logs and cleaned up legacy Mini window size persistence',
    ],
  },
  {
    version: 'v1.13.4',
    date: '2026-12-28',
    changes: [
      'Playback queue: optimized queue persistence so track changes only update a lightweight session snapshot, reducing repeated writes; the queue and current track restore after relaunch, and legacy queue snapshots migrate automatically',
    ],
  },
  {
    version: 'v1.13.3',
    date: '2026-12-28',
    changes: [
      'Album browsing feedback: unified hover/press scaling for clickable stat pills on artist details, soft press feedback for browse/sort segmented filters, and consistent hover/press feedback for the clear-artist-filter button',
    ],
  },
  {
    version: 'v1.13.2',
    date: '2026-12-28',
    changes: [
      'Hover and press feedback: unified hover and press feedback for lyrics page/menu buttons, playlist/artist cover picker thumbnails, and clear filter/search buttons across the queue and pages',
      'Control feel fix: fixed custom scale factors being overridden by defaults, restoring the intended hover/press feedback for settings tabs, Apple lyric playback controls, Mini player, cover cards and other existing controls',
    ],
  },
  {
    version: 'v1.13.1',
    date: '2026-12-28',
    changes: [
      'Apple lyrics styles: added Style 6 (available in both Standard and Pro) and Style 7 (Pro-only, with enhanced LRC word-level display), plus play/pause bounce with cover sync, full fade-out/fade-in track transitions, playback mode, like, font size, exit controls and sweep transitions',
      'Lyrics fixes: Style 6/7 previous/next roll animation now affects only the clicked button; very low progress keeps a rounded minimum width; the full-screen "add to playlist" icon is better centered; Style 6/7 play glyph is larger, centered and free of the hover seam',
      'Copy sync: Agent prompts and UI descriptions now reflect the Standard / Pro lyrics style availability',
    ],
  },
  {
    version: 'v1.13.0',
    date: '2026-12-28',
    changes: [
      "Covers & avatars: cover fallback matches by the album's owning artist and syncs same-album state; cleaned deleted artist avatar caches, added corrupted-cover self-healing and broader cache invalidation after local refresh",
      'Pro edition: Agent Control and Agent CLI are now Pro-only and no longer exposed in Standard',
    ],
  },
]
