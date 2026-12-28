import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_14: VersionEntry[] = [
  {
    version: 'v1.14.3',
    date: '2026-12-29',
    changes: [
      '性能与体验：优化常驻视图元素复用与壳层重渲染，切换顶层页面更顺畅；扫描或刷新曲库后，仅当歌手头像实际变化时才刷新缓存',
      '界面反馈：清理封面播放键与 Mini 队列的旧按压缩放，收敛侧栏收起展开动效，Windows 小窗扩大箭头更新为 B9 加粗样式',
      'Mac 原生小窗：优化 B5 扩大键、返回轻弹与缩放交互，封面改用独立图层渲染，减少闪烁与撕裂',
      'Pro AutoMix：新增 1-4、3-3、2-3、2-4、4-2 档位，改善过渡听感，并加入主轨前瞻限幅以减少峰值与削波',
    ],
  },
  {
    version: 'v1.14.2',
    date: '2026-12-28',
    changes: [
      '歌词样式 6：新增 6-1 / 6-2 逐字上浮动效预设，并同步支持字号菜单与样式记忆',
      '歌词样式 6/7：完善全屏背景、退出键与播控按钮反馈，调整播控按钮外圈尺寸、扫光背景板与逐字行波动效',
      '歌词界面：统一播控、退出键与「回到当前播放」的悬停按压反馈，并修正按钮定位与全屏切换图标几何',
    ],
  },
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
    version: 'v1.14.3',
    date: '2026-12-29',
    changes: [
      'Performance & navigation: reused persistent view elements and skipped unnecessary shell re-renders for smoother top-level switching; artist avatars are now invalidated only when they actually change after a scan or refresh',
      'Interface feedback: removed legacy press-scale on cover play and Mini queue controls, smoothed sidebar collapse/expand motion, and updated the Windows Mini expand arrow to the bolder B9 style',
      'macOS native Mini: refined the B5 expand button, back bounce and resize interactions, and rendered the cover on a dedicated layer to reduce flicker and tearing',
      'Pro AutoMix: added 1-4, 3-3, 2-3, 2-4 and 4-2 modes, improved transition character, and added look-ahead limiting to reduce peaks and clipping',
    ],
  },
  {
    version: 'v1.14.2',
    date: '2026-12-28',
    changes: [
      'Lyrics Style 6: added 6-1 / 6-2 word-by-word rise presets, available in the font-size menu and remembered across sessions',
      'Lyrics Styles 6 & 7: refined the full-screen backdrop, exit-button and transport feedback, with adjusted outer ring sizes, sweep backdrop and word-by-word line motion',
      'Lyrics view: unified hover and press feedback for transport, exit and “Back to current” controls, and corrected button positioning and fullscreen-toggle icon geometry',
    ],
  },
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
