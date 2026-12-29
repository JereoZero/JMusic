import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_14: VersionEntry[] = [
  {
    version: 'v1.14.8',
    date: '2026-12-29',
    changes: [
      'Mac 原生小窗：悬停与歌词暗幕同步为贴边渐变稳边方案，中段不再铺遮罩，歌词底部渐变与文字阴影更轻',
      'Aura (Beta)：Mini 右键菜单改为两级结构，可直接切换歌单（我喜欢 / 本地音乐 / 自建歌单），或在「设置 ▸ 选择文件夹」中选择主音乐文件夹并静默扫描刷新曲库',
    ],
  },
  {
    version: 'v1.14.7',
    date: '2026-12-29',
    changes: [
      '界面与动效：主视图切换加入方向性入场动效；专辑、歌手、歌单列表与二级详情共享封面过渡并精确定位返回位置；详情大封面交互更克制；macOS 原生 Mini 与主窗弹性切换并记住窗口位置',
      'Windows Mini 与歌词：Mini 悬停与歌词暗幕收敛为贴边渐变；各歌词页右键菜单与字号按钮统一，菜单高度自适应避免底部裁切',
      'Aura (Beta)：整理独立入口与版次能力，全屏歌词复用标准版样式与右键菜单；补齐 Mini 右键、操作提示与歌单浮层，修复右键失效、进入歌词黑闪和拖动圆角丢失；Windows 歌词态显示窗口三键，Mini 保持纯专辑卡片',
      'Pro AutoMix：新增 3/4、6/8 拍号与 2/4/8 小节乐句自适应；滤波交接改为双 Deck 独立低通与短重叠入场，并加入 K 加权响度匹配、干声入场预增益与整库后台预热分析',
      '基础格式与封面：支持 RF64/BW64 WAV 及内嵌标签/封面、内容探测元数据、有损格式 seek 预卷与 Vorbis/AIFF/ADTS 精确收尾、Xing MP3 首帧快速扫描；封面前后台请求分槽并恢复失效预热',
    ],
  },
  {
    version: 'v1.14.6',
    date: '2026-12-29',
    changes: [
      '更新提示更克制：移除设置键红点与启动时自动提醒，只有主动进入设置才静默检查；新版本提示点只显示在设置内「通用」页签',
      '关于页按钮改为「复制该段提示词给AI」：AI 会先确认电脑系统与架构，核对各产品最新有匹配安装包的版本，再说明是否需要更新并确认安装方式',
    ],
  },
  {
    version: 'v1.14.5',
    date: '2026-12-29',
    changes: [
      '新增 Aura (Beta) 纯听歌端预览：只保留 Mini 小窗与全屏歌词，可与标准版、Pro 版同时安装，共用曲库与 JlocalData',
      '关于与更新：Pro 用户可见名称标记为 (Beta)；检查更新发现新版本后改为复制升级提示词，由 AI 说明产品差异、检查本机版本并确认升级或安装方式',
      '歌词体验：右键菜单改为紧凑双栏仪表盘，支持 0.5s / 50ms / 1ms 偏移；统一上一曲、下一曲、播放与字号控件的玻璃圆钮手感',
      'Pro AutoMix 与格式：加入自适应人声衰减、按节拍匹配优先的选曲与分析缓存；补齐高采样率 M4A 与 MP3/AAC 无缝播放',
      '性能与修复：改进封面预热与滚动加载，修复 Windows 小窗悬停离开后的亚像素跳变；临时停用 Agent 控制与 CLI（源码保留）',
    ],
  },
  {
    version: 'v1.14.4',
    date: '2026-12-29',
    changes: [
      '歌词体验：修复 Apple 歌词 6/7 背景叠层撕裂与快速切歌排队重影；Pro 歌词新增更细的 6-1-1 / 6-1-2 / 7-1 / 7-2 分版选项，标准版歌词收敛为样式 1 与 6-1，并优化样式 1 胶囊与左上角标识',
      'Pro 扩展格式：新增实验性 MKA 与 AC-3、E-AC-3、DTS、DTS-HD 裸流支持；相关格式可在设置 → 调试的开发者模式中按需开关',
      'Pro AutoMix：降低 3-1 滤波共振与电话音染色；1-1、1-2、1-3 改为先收束再进入的顺序交接，保留原曲尾音与结束感',
      '播放与性能：全曲库封面渐进预热，后台预热改为串行并补齐歌手自定义头像预热，减少切页等待与资源争抢',
      'Windows 与 macOS：修复 Windows Pro 安装包图标与升级时强制卸载提示；修复 macOS 主窗口无法拖动的问题，并为 macOS DMG 安装窗口补齐品牌背景 logo（标准版浅蓝、Pro 深蓝）',
    ],
  },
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
    version: 'v1.14.8',
    date: '2026-12-29',
    changes: [
      'macOS native Mini: hover and lyrics scrims now use the edge-only gradient treatment, with no mid-section mask and a lighter lyrics bottom gradient and text shadow',
      'Aura (Beta): the Mini context menu is now two-level, letting you switch playlists (Liked / Local / custom playlists) or choose the primary music folder under Settings → Choose folder and quietly rescan the library',
    ],
  },
  {
    version: 'v1.14.7',
    date: '2026-12-29',
    changes: [
      'UI & motion: directional enter animations for main view switches; shared cover transitions between album/artist/playlist grids and detail pages with accurate return positioning; calmer detail cover interactions; elastic macOS native Mini ↔ main window transitions with restored window position',
      'Windows Mini & lyrics: Mini hover and lyrics scrims tuned to edge-only gradients; unified lyrics context menus and font-size buttons across lyric pages, with viewport-aware menu height',
      'Aura (Beta): dedicated entry and edition capability cleanup; full-screen lyrics reuse standard styles and context menu; completed Mini context menu, toasts and playlist popover; fixed right-click failure, lyrics enter black flash and rounded-corner loss while dragging; Windows lyrics shows window controls while Mini stays a pure album card',
      'Pro AutoMix: 3/4 and 6/8 meter detection with adaptive 2/4/8-bar phrases; per-deck low-pass filter handoff with short overlap entry, K-weighted loudness matching, dry-entry gain ramp and background library prewarm analysis',
      'Base formats & covers: RF64/BW64 WAV with embedded tags and artwork, content-based metadata probing, lossy seek preroll, precise Vorbis/AIFF/ADTS endings and fast Xing/Info MP3 scanning; split foreground/background cover requests and restored invalidation warmup',
    ],
  },
  {
    version: 'v1.14.6',
    date: '2026-12-29',
    changes: [
      'Quieter update prompts: removed the Settings sidebar red dot and startup update check/toast; updates are checked silently only after you open Settings, with the indicator shown inside the General tab',
      'The About button now reads “Copy prompt for AI”: AI first confirms your OS and architecture, checks each product’s newest version that actually has a matching installer, then explains whether an update is available and confirms how to install it',
    ],
  },
  {
    version: 'v1.14.5',
    date: '2026-12-29',
    changes: [
      'New Aura (Beta) listening-only preview: keeps only the Mini player and full-screen lyrics, can be installed alongside Standard and Pro, and shares the library and JlocalData',
      'About & updates: Pro’s user-facing name is marked (Beta); when an update is found, the app now copies an upgrade prompt so AI can explain product differences, check installed versions, and confirm how to upgrade or install',
      'Lyrics: the context menu is now a compact two-column dashboard with 0.5s / 50ms / 1ms offsets; unified glass-pill feel for previous/next, play and font-size controls',
      'Pro AutoMix & formats: adaptive vocal ducking, tempo-first track selection with persistent analysis cache; added high-sample-rate M4A and gapless MP3/AAC playback',
      'Performance & fixes: improved cover warm-up and scrolling loads, fixed a subpixel jump when leaving Windows Mini hover controls, and temporarily disabled Agent control and CLI (source retained)',
    ],
  },
  {
    version: 'v1.14.4',
    date: '2026-12-29',
    changes: [
      'Lyrics: fixed Apple Lyrics 6/7 backdrop layer tearing and rapid-skip queue ghosting; Pro adds finer 6-1-1 / 6-1-2 / 7-1 / 7-2 variants while Standard keeps Styles 1 and 6-1, with a refined capsule and top-left mark on Style 1',
      'Pro formats: added experimental MKA and raw AC-3, E-AC-3, DTS and DTS-HD playback, with per-format switches under Settings → Debug → Developer Mode',
      'Pro AutoMix: reduced filter resonance and telephone-like coloration in 3-1; 1-1, 1-2 and 1-3 now use a close-then-enter sequential handoff that preserves the outgoing track’s tail and ending',
      'Playback & performance: progressive full-library cover warm-up, serialized background warm-up and custom artist-avatar warm-up reduce page-switch waiting and resource contention',
      'Windows & macOS: fixed the Windows Pro installer icon and forced-uninstall prompt during upgrade; fixed macOS main-window dragging and added branded DMG backgrounds (light blue for Standard, deep blue for Pro)',
    ],
  },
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
