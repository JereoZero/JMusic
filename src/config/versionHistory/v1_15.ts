import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_15: VersionEntry[] = [
  {
    version: 'v1.15.8',
    date: '2026-12-30',
    changes: [
      '设置页改版：左侧目录分为通用 / 界面 / 播放，调试与关于与帮助固定在底部且按钮等宽；语言、快捷键等说明改为鼠标悬停提示，文案整体精简；高级维护收进通用页底部，AutoMix 置顶播放页，响度对齐收进播放页「高级」，无缝播放默认开启',
      '界面与主题：背景主题恢复长条卡片布局；液态玻璃质感标记为 Pre-Alpha，其余四个主题标记为 Beta；AutoMix 标记为 Pre-Alpha',
      'Pro AutoMix：升级节拍锁调、结构分析与过渡评分，过渡结束自动恢复原速；档位改用时长与频率直白命名；歌词右键菜单新增制作人模式（Beta）开关',
      '提示外形：标准版 / Pro 右下角提示改为更细长外形，内容与位置不变',
    ],
  },
  {
    version: 'v1.15.7',
    date: '2026-12-30',
    changes: [
      '歌词一 P4：优化光场版左侧歌曲信息与主控布局，长标题左栏省略并保留顶部完整歌名，长歌词与多歌手信息不再溢出；上一首/下一首恢复旧版双三角样式',
      '歌词 6：修复专辑封面悬停与播放/暂停缩放冲突，按压时不再缩小，暂停收束与恢复回弹更顺；背景改用预模糊 PNG 与轻噪点层，减轻暗部色带',
    ],
  },
  {
    version: 'v1.15.6',
    date: '2026-12-30',
    changes: [
      '设置「软件更新」：关于页下方新增独立的软件更新区，醒目标注当前版本，提供「复制给 AI 更新」主按钮与「检查更新」次要入口；检查更新失败时改为可操作提示，不再显示技术错误',
      '关于页：GitHub 项目地址改为显示网址并提供「复制项目地址」按钮，复制后自行粘贴到浏览器打开',
    ],
  },
  {
    version: 'v1.15.5',
    date: '2026-12-30',
    changes: [
      '列表与队列：歌曲列表、封面网格删除与队列清空加入退场残影、剩余项重排和空态淡入，移除过程更连贯',
      '遮罩与浮层：文件拖入导入遮罩加入出入场过渡；歌词字号菜单、队列更多菜单、主题色取色浮层与 Aura 兜底右键菜单统一退场过渡',
    ],
  },
  {
    version: 'v1.15.4',
    date: '2026-12-30',
    changes: [
      '综合性能：从 v1.12/v1.13 基线到本版本，多数加载与浏览路径约快 1.5～2.5 倍，首屏封面约快 3～7 倍，切页掉帧减少约七成；141 首曲库首次扫描由约 12.2 秒降至 8.2 秒，旧库空缓存首屏由约 10 秒降至 4 秒左右、首次拖动由约 7.5～8.2 秒降至 2.6～2.7 秒。提升主要来自减少重复扫描与探测、封面合并解码与有界并行，内存峰值未上升',
      '曲库与封面：增量扫描复用目录枚举信息，减少未变文件的重复处理；冷启动与专辑、歌手、歌单页首屏优先预热并等待封面就绪，并行批量读取缩略图，减少封面缺图、低清和加载等待；侧边歌词探测改用目录索引，降低曲库加载开销',
      'Aura (Beta)：进一步收敛主界面专用后台能力，精简独立包体，macOS 不再携带未使用的原生 Swift 组件；修复 Mini 紧凑窗口下新建歌单浮层底部被裁切的问题',
      '播放与退出：修复退出应用时音乐末尾可能出现“呲”声或卡碟爆音的问题，退出前平滑淡出当前及待播放音轨并等待缓冲完成',
    ],
  },
  {
    version: 'v1.15.3',
    date: '2026-12-30',
    changes: [
      '歌词：全屏歌词一 P4 背景改为随封面专辑色衍生的暖色/强调色双色光场，切歌时背景与文字过渡双层交叉淡入同步衔接',
      '界面动效：加载骨架屏到内容加入短交叉淡入；清空搜索、队列筛选清空、界面缩放与播放模式图标补齐微状态反馈',
      'Mini：保留 Windows 仅右下角缩放热区，恢复 macOS 原生 Mini 专属悬停遮罩与歌词暗幕质感',
    ],
  },
  {
    version: 'v1.15.2',
    date: '2026-12-29',
    changes: [
      '歌词：全屏歌词一改为 P4 光场主控前置布局，左侧封面与无框主控台集中展示曲名、歌手/专辑、上一首/播放/下一首与进度时间，右侧为歌词玻璃面板',
      '界面动效：设置页签与专辑/歌手页分段控件加入滑动选中指示器；全局搜索、歌曲属性弹窗、右键菜单与歌单浮层补齐统一的入场、退场与拖尾过渡',
      '列表与队列：多选勾选与播放行状态反馈加入过渡，多选工具条收起时保留末帧再退场；播放队列筛选切换加入淡入替换，移除歌曲时保留退场残影与剩余行位移动画',
    ],
  },
  {
    version: 'v1.15.1',
    date: '2026-12-29',
    changes: [
      '界面与动效：补齐专辑、歌手、歌单详情切换的连线过渡与共享封面手感，卡片网格加入近邻 hover 联动；「正在播放」长距离定位更顺滑并保留落定时的轻微过冲回弹；播放栏切歌文字、单行歌词与封面进出转场更连贯，减少封面落点二次淡入',
      '播放与歌词：播放栏进度条与歌词界面滚轮支持惯性滑行，非 Windows 端点击歌词行会立即停止惯性；侧边栏滚动时显示悬浮滚动条，并改善逐帧缩放与悬停性能',
      'Windows Mini：缩放热区收敛为右下角单热区，避免其他边缘误触缩放',
      '基础格式：修复 Apple AAC（iTunSMPB）无缝播放元数据解析，提升 gapless 播放兼容性',
      'macOS：修复主窗口顶部拖动时窗口与鼠标起拖位置跳位；启用 .app 完整 ad-hoc 签名，提升安装包签名完整性',
    ],
  },
  {
    version: 'v1.15.0',
    date: '2026-12-29',
    changes: [
      '歌词 6 定稿：6 系列收敛为唯一正式歌词 6（标准版 / Pro 共用），背景行采用 6.8° 轻 3D 后仰，当前行按 3 字连续过渡带逐字扶正，配合 114° 斜扫光与字顶微涌；移除进度条下方字号加减与快捷操作区，旧 6 子档偏好自动迁移为正式样式',
      'Windows Mini：修复返回键与喜欢键被缩放热区遮挡的问题，悬停与点击反馈恢复',
      'Aura (Beta)：空曲库首次启动时在 Mini 中提供「选择音乐文件夹」入口，选择后自动扫描并播放本地音乐；已有曲库时提供「播放本地音乐」入口；应用显示名统一为「Aura (Beta)」',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_15: VersionEntry[] = [
  {
    version: 'v1.15.8',
    date: '2026-12-30',
    changes: [
      'Settings redesign: the sidebar now splits into General / Interface / Playback, with Debug and About & Help pinned at the bottom and all items sharing the same width; explanations for language, shortcuts and more move to hover tooltips with tighter copy; Advanced maintenance sits at the bottom of General, AutoMix is pinned to the top of Playback, ReplayGain moves under Advanced, and gapless playback is always on',
      'Interface & themes: background themes return to the long-card layout; Liquid Glass Texture is marked Pre-Alpha while the other four themes are Beta; AutoMix is marked Pre-Alpha',
      'Pro AutoMix: upgraded beat/key-locked transitions with structure analysis and candidate scoring, restoring original speed when a transition ends; presets now use plain duration and frequency names; a Producer Mode (Beta) switch is added to the lyrics context menu',
      'Toast shape: standard / Pro bottom-right toasts are slimmer, with the same content and position',
    ],
  },
  {
    version: 'v1.15.7',
    date: '2026-12-30',
    changes: [
      'Lyrics Style 1 P4: refined the light-field left info and controls layout; long titles truncate in the side column while the top pill keeps the full title, and long lyric lines and multi-artist metadata no longer overflow; previous/next restore the classic double-triangle icon',
      'Lyrics Style 6: resolved the conflict between album-cover hover and play/pause scaling so pressing no longer shrinks it, with smoother pause settle and resume bounce; the blurred background now uses a pre-blurred PNG with a subtle grain layer to reduce banding in dark areas',
    ],
  },
  {
    version: 'v1.15.6',
    date: '2026-12-30',
    changes: [
      'Settings "Software update": a dedicated software update card now sits below About, showing the current version, a primary "Copy for AI to update" button and a secondary "Check for updates" action; failed checks show an actionable hint instead of a technical error',
      'About: the GitHub repository URL is shown with a "Copy repository URL" button so you can paste it into your browser yourself',
    ],
  },
  {
    version: 'v1.15.5',
    date: '2026-12-30',
    changes: [
      'Lists & queue: removing songs from lists, deleting cover-grid cards and clearing the queue now keep a departing ghost with remaining items shifting into place and an empty-state fade-in, so removals no longer snap',
      'Overlays: the drag-and-drop import overlay gains enter/exit transitions; the lyrics font menu, queue more menu, theme color picker overlay and Aura fallback context menu share unified exit transitions',
    ],
  },
  {
    version: 'v1.15.4',
    date: '2026-12-30',
    changes: [
      'Overall performance: from the v1.12/v1.13 baseline to this release, most loading and browsing paths are roughly 1.5–2.5× faster, first-screen covers roughly 3–7× faster, and view-switch dropped frames down by about 70%; on a 141-track library the initial scan drops from about 12.2 s to 8.2 s, and with an existing library and empty cache the first screen drops from about 10 s to around 4 s while first drag drops from about 7.5–8.2 s to 2.6–2.7 s. The gains come from less repeated scanning and lookup, shared cover decoding and bounded parallelism, without raising peak memory',
      'Library & covers: incremental scans reuse directory enumeration metadata to avoid extra work on unchanged files; cold start and the first screens of albums, artists and playlists prewarm and wait for covers to be ready, reading thumbnails in parallel batches for fewer missing or low-resolution covers and shorter waits; sidecar lyric lookup now uses a directory index to reduce library loading overhead',
      'Aura (Beta): further trimmed main-window-only backend capabilities for a leaner standalone footprint, with unused native Swift components removed from the macOS bundle; fixed the New Playlist popover being clipped at the bottom in compact Mini windows',
      'Playback & exit: fixed a click/pop or stutter at the end of music when quitting; active and queued tracks now fade out smoothly with the audio buffer flushed before exit',
    ],
  },
  {
    version: 'v1.15.3',
    date: '2026-12-30',
    changes: [
      "Lyrics: full-screen Style 1's P4 background now builds a warm/accent two-color light field from album cover colors, with background and text crossfading in sync when switching tracks",
      'Interface motion: loading skeletons crossfade briefly into content; clear-search, queue-filter clear, UI-scale and play-mode icons gain micro-state feedback',
      "Mini: keeps the Windows bottom-right-only resize hot zone and restores macOS native Mini's dedicated hover scrim and lyrics shading",
    ],
  },
  {
    version: 'v1.15.2',
    date: '2026-12-29',
    changes: [
      'Lyrics: full-screen Style 1 now uses the P4 light-field console-first layout, placing the cover and a frameless console with title, artist/album, previous/play/next and progress/time on the left, and a glass lyrics panel on the right',
      'Interface motion: settings tabs and album/artist segmented controls gain a sliding selected indicator; global search, song properties, context menus and playlist overlays gain unified enter, exit and settling transitions',
      'Lists & queue: multi-select checkmarks and playing-row states now transition smoothly, with the selection toolbar holding its last frame before closing; playback queue filter changes fade in a fresh list, and removing a song keeps a departing ghost while remaining rows shift',
    ],
  },
  {
    version: 'v1.15.1',
    date: '2026-12-29',
    changes: [
      'Interface & motion: added connecting transitions and a shared cover feel for album, artist and playlist detail switches, plus neighbor hover coupling on card grids; Now Playing long-distance scrolling is smoother and keeps a subtle overshoot settle; player-bar track text, single-line lyrics and cover enter/exit transitions are more continuous with less double-fade at the cover landing point',
      'Playback & lyrics: the player-bar progress bar and lyrics pages gain wheel inertia, which stops immediately when a lyric line is clicked on non-Windows platforms; the side rail now shows a floating scrollbar while scrolling and improves frame-by-frame hover scaling performance',
      'Windows Mini: the resize hot zone is now limited to the bottom-right corner to prevent accidental resizing from other edges',
      'Base formats: fixed Apple AAC (iTunSMPB) gapless metadata parsing for more reliable gapless playback',
      'macOS: fixed the main window jumping on drag start; enabled complete ad-hoc signing for the .app bundle to improve installer signature integrity',
    ],
  },
  {
    version: 'v1.15.0',
    date: '2026-12-29',
    changes: [
      'Lyrics Style 6 finalized: all Style 6 variants converge into the single official Style 6 (shared by Standard and Pro), with a 6.8° light 3D recline for background lines, a 3-character continuous transition band that straightens each current character, a 114° diagonal sweep and a subtle top-edge bloom; the font-size and shortcut controls under the progress bar are removed, and old Style 6 sub-variant preferences migrate automatically',
      'Windows Mini: fixed the Return and Like buttons being blocked by the resize hot zone so hover and click feedback work again',
      'Aura (Beta): empty libraries now show a Choose Music Folder action in Mini on first launch and start playing local music after selection; libraries with music get a direct Play Local Music action; the app display name is unified as Aura (Beta)',
    ],
  },
]
