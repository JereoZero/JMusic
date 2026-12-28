import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_14: VersionEntry[] = [
  {
    version: 'v1.14.1',
    date: '2026-12-28',
    changes: [
      'Windows Pro：修复 Pro 版启动失败的问题，窗口标题正确显示为 JlocalMusic Pro',
      'Windows Mini 小窗：优化进度条显示层级与悬停光感，柔化上下暗幕与歌词遮罩，并收小上一首/下一首的缩放反馈',
      '播放器与歌词：修复封面悬停放大回缩时的抖动，底栏与歌词页封面过渡更平顺',
      '封面缓存：扫描或刷新曲库后仅刷新实际变化的封面，减少当前封面与列表封面闪空重载',
    ],
  },
  {
    version: 'v1.14.0',
    date: '2026-12-28',
    changes: [
      'Pro 扩展格式：新增 APE、TAK、MPC 格式的播放与元数据支持，截断或异常文件会明确提示播放失败',
      'Windows Mini 小窗：优化点击、双击、边缘缩放与扩大反馈，调整热区避免误触',
      '界面交互：统一对话框与弹层按钮的悬停放大与按压回弹反馈',
      'Pro AutoMix：扩展为柔滑、节拍、滤波、切点四类过渡家族与多档细分档位，可按歌曲风格选择',
      '性能与体验：优化顶层视图首次进入与设置页渲染，视图切换更顺滑，减少重复加载与画面开销',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_14: VersionEntry[] = [
  {
    version: 'v1.14.1',
    date: '2026-12-28',
    changes: [
      'Windows Pro: fixed a startup failure and ensured the window title displays JlocalMusic Pro correctly',
      'Windows Mini: improved progress-bar layering and hover glow, softened the top/bottom scrims and lyric overlay, and reduced previous/next scaling feedback',
      'Player & lyrics: fixed cover jitter when shrinking from hover zoom for smoother transitions in the player bar and lyrics view',
      'Cover cache: after scanning or refreshing the library, only changed covers are refreshed to reduce blank flashes and reloads',
    ],
  },
  {
    version: 'v1.14.0',
    date: '2026-12-28',
    changes: [
      'Pro formats: added playback and metadata support for APE, TAK, and MPC, with clear playback-failure feedback for truncated or invalid files',
      'Windows Mini: refined click, double-click, edge-resize, and expand feedback, with adjusted hit areas to reduce accidental triggers',
      'Interface interactions: unified hover-scale and press feedback for dialog and popover buttons',
      'Pro AutoMix: expanded to four transition families — Smooth, Beat, Filter, and Cut — with multiple fine-tuned variants',
      'Performance & experience: improved first entry into top-level views and settings rendering for smoother view switching with less redundant loading and rendering work',
    ],
  },
]
