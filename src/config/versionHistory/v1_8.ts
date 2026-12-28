import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_8: VersionEntry[] = [
  {
    version: 'v1.8.2.2',
    date: '2026-12-26',
    changes: [
      '调试页日志查看增强：系统日志一次拉取 500 条并显示毫秒，支持关键词搜索、结构化字段与耗时展示，并可展开查看持久化历史日志（含轮转备份）',
      '日志刷新提速：调试页停留每 3 秒静默刷新、窗口聚焦/切回立即刷新；操作日志补齐主题/背景/缩放/窗口模式/设置/扫描/歌单/队列等操作，记录变更前后、对象标识与耗时，上限 500 条并本地持久化',
      '系统日志支持结构化字段并随文件/诊断导出，可开启调试级明细',
    ],
  },
  {
    version: 'v1.8.2.1',
    date: '2026-12-26',
    changes: [
      '整理旧版数据兼容性：封面、头像与曲库备份仅使用当前格式，旧版主题、缩放、歌词偏移和标题排序数据不再自动迁移，已有数据完整保留',
      '核心用户数据不受影响：喜欢、歌单、隐藏状态、播放历史与次数、基础设置与曲库数据继续完整保留',
    ],
  },
  {
    version: 'v1.8.2',
    date: '2026-12-26',
    changes: [
      '「正在播放」按钮播放中左侧换为动态播放柱状图标，暂停/无歌曲禁用态保持定位图标；移除右侧动效条，按钮尺寸不再随播放态变化',
      '本地缓存按输出配置精确命中，同源切换配置不再误用旧缓存，并自动清理不匹配的缓存',
      '新增第 5 主题「Mac 液态玻璃（开发中）」：背景材质与控件液态玻璃独立控制，提供默认开启的高级开关锁定项',
    ],
  },
  {
    version: 'v1.8.1',
    date: '2026-12-26',
    changes: [
      '新增「日志与诊断」统一区域：单一时间线、来源与级别筛选、错误高亮；清空同步截断持久化日志，操作日志结构化并支持统一复制/导出',
      '曲库刷新时封面缓存按路径精确失效：晚到的旧封面/取色请求不会回写，未受影响的封面与颜色缓存继续复用，减少封面闪烁与重复加载',
    ],
  },
  {
    version: 'v1.8.0.8',
    date: '2026-12-26',
    changes: [
      '设置 → Agent 页内标题标注「Agent 控制（调试中）」，设置标签栏保持「Agent」不变；英文界面同步显示 Agent control (Beta)',
      '设置「介绍」页按当前界面重写基础使用与特色功能；「了解软件功能」提示词更新为 1.8.0.8 功能与限制清单，「修复曲库」改为先只读检查并报告、经用户明确同意后再修改',
      '歌曲管理提示词卡片说明与英文翻译同步，功能提示词中的当前版本更新为 1.8.0.8',
    ],
  },
  {
    version: 'v1.8.0.7',
    date: '2026-12-26',
    changes: [
      '设置 → Agent 恢复：可复制含本机 jlocal-cli 完整路径的 Skill、切换本机 Agent 控制开关，并查看 CLI 路径、PATH 注册状态与 Skill 预览',
      'Agent 界面控制恢复：页面、歌词、全屏歌词样式 1–4、mini 模式、mini 歌词与正在播放列表、侧栏、播放队列与定位当前歌曲控制重新可用；jlocal-cli 随应用提供并在启动时完成注册',
      'Skill 文案、介绍页「AI 控制」卡片与英文翻译同步到当前 1.8 界面（侧栏喜欢 / 歌单 / 本地 / 专辑 / 历史 / 隐藏、专辑 / 歌手切换、mini 正在播放列表）',
    ],
  },
  {
    version: 'v1.8.0.6',
    date: '2026-12-26',
    changes: [
      '右下角通知修复：修复通知失去内边距、被歌曲行穿透和层级过低的问题；固定在音量条上方并加强边框与内高光',
      'macOS 菜单栏图标左键点击直接显示并聚焦主窗口，右键保留原有菜单',
      'Windows Mini：专辑框圆角卡片与播放列表间距 12px；播放列表雾面玻璃质感与半透明白色滚动条',
    ],
  },
  {
    version: 'v1.8.0.5',
    date: '2026-12-26',
    changes: [
      '指针提示框（「试一下右键」及全屏退出提示）加厚：内边距、字号与圆角更协调，不再显得过细过扁',
      '专辑/歌手网格快速滑动封面：预取提前登记批量队列，滑到新位置只等待一次批量结果；窗口补上后方一行，合批间隔缩短到 24ms',
    ],
  },
  {
    version: 'v1.8.0.4',
    date: '2026-12-26',
    changes: [
      '播放反馈：播放键与「播放全部」内部图标放大收小（悬停 1.10、点击峰值 1.18），保留居中放大与轻微回弹，不再显得过大',
      '歌曲列表滚动：封面预取改为约 32ms 节流合批，持续滚动期间也分批加载当前可见歌曲；预取窗口向下一屏前瞻约 8 行，普通滚动时封面提前就绪',
      '歌曲列表封面：小缩略图批量预取走快速按尺寸路径，先返回已有缓存封面，缺失项由可见行单张补全，避免整批被慢路径拖住；行信息随滚动即时出现',
    ],
  },
  {
    version: 'v1.8.0.3',
    date: '2026-12-26',
    changes: [
      '播放反馈：播放键与「播放全部」的内部播放/暂停图标点击只做居中放大、不再倾斜旋转；外圈圆钮与长条同步轻量放大并回弹，减少动效模式下保持关闭',
      '封面与滚动加载：按可见窗口（含前方 6 行）批量并行生成 512px 封面，快速滚动时封面更快出现；歌手头像预取改为 4 路流水线并优先当前可见歌手，缓存上限提升',
      '提示条定位：固定在右下角、底栏上方 96px，窄窗口也不再贴底挤成一行',
      '歌词样式 1：预模糊改用更轻量的低分辨率处理，装饰层静态取色并降低 macOS 玻璃模糊开销，快速切歌更跟手',
      'Windows 托盘：左键显示主窗口，右键菜单出现在任务栏上方',
    ],
  },
  {
    version: 'v1.8.0.2',
    date: '2026-12-25',
    changes: [
      'Windows 界面修复：提示条恢复固定右下角、不再整行贴底；「我喜欢」「歌单」等页头标题与搜索栏/按钮居中对齐、计数小字下对齐并微调间距（仅 Windows）；托盘左键显示并聚焦主窗口',
      '性能恢复：封面缓存兼容 JPEG / PNG，避免缓存反复删除重提取；封面加载优先可见项、预取防抖并裁剪过期请求；歌手头像后台预取；缩略图生成更快、主题取色限频；歌词样式 1 使用预烘焙模糊背景，快速切歌更顺滑',
      '播放手感与平台一致：播放键与「播放全部」外圈脉冲改为内部图标悬停放大、点击弹性回弹；修复 Mac 因环境识别误判低性能导致播放反馈和「正在播放」惯性消失的问题；移除进度条最右端多余的小圆点',
      '支持外挂翻译文件与多行译文，并在路径重定位时迁移歌词偏移；播放进度与切歌响应更及时、过期播放请求会提前放弃；曲库文件遍历深度对齐扫描上限，Windows 敏感目录拦截更精确',
    ],
  },
  {
    version: 'v1.8.0.1',
    date: '2026-12-25',
    changes: [
      '歌词与动效：歌词刷新/重载复位滚动焦点，修正窄窗口翻译行与长歌词显示，切歌淡出期间隔离旧歌词；低性能模式减少多余弹跳与脉冲动效',
      '启动与曲库：启动首帧更早显示并优化启动加载；修复文件夹监听在扫描失败后的状态与首轮恢复扫描；修复 Windows 文件夹清理的路径分隔符问题',
      '封面与队列稳定性：损坏的封面原图缓存可自动校验、清理并恢复；头像缓存清理后旧请求不再回写；修复重复队列项、无缝播放切换与暂停删除歌曲的竞态问题',
    ],
  },
  {
    version: 'v1.8.0',
    date: '2026-12-25',
    changes: [
      '界面与交互：Windows 视图顶栏标题、计数、搜索框与「正在播放」按钮对齐；设置页切页复用标签与调试数据缓存，减少重复请求；播放队列重复歌曲的编辑/定位不再错位；Mini 窗口几何校正与多屏 DPI 适配更稳定；主播放按钮阴影与玻璃态统一',
      '进度条修复：拖拽松手后不再用旧进度回写，即时跳转未落定期间也不会被旧进度事件覆盖，修复拖动后进度回跳的问题',
      '歌词与曲库：切歌淡出期间旧歌词不再串入新歌，歌词刷新失败或重载时滚动与焦点复位；自动监听音乐文件夹由每 10 秒改为 30 分钟基线（外置 / 网络盘自适应降频）；副文件夹导入去重更准确；专辑封面回退与文件夹封面写入顺序优化',
      '播放与系统集成：优化 Windows 系统媒体控制元信息与回调；统一 ReplayGain、DSD 与无缝/普通播放切换的增益重置和预排；改善播放准备期暂停、加载中拖动进度与切换输出设备时的播放稳定性',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_8: VersionEntry[] = [
  {
    version: 'v1.8.0.8',
    date: '2026-12-26',
    changes: [
      'Settings → Agent page heading now shows "Agent control (Beta)" while the settings tab label stays "Agent"; the English UI follows the existing suffix translation',
      'Guide tab rewritten for the current UI; the "Learn features" prompt now covers the 1.8.0.8 feature and limitation list, and the "Repair library" prompt now requires a read-only report and explicit user approval before any changes',
      'Song-management prompt card copy and English translations synced; the current version in the feature prompt updated to 1.8.0.8',
    ],
  },
  {
    version: 'v1.8.0.7',
    date: '2026-12-26',
    changes: [
      'Settings → Agent restored: copy the Skill with the full bundled jlocal-cli path, toggle local Agent control, and inspect CLI path, PATH status and the Skill preview',
      'Agent UI control restored: views, lyrics, full-screen lyric styles 1–4, mini mode, mini lyrics and now-playing list, sidebar, playback queue and locate-current controls work again; jlocal-cli ships with the app and registers on launch',
      'Skill copy, Guide "AI control" card and English translations updated for the current 1.8 UI (Liked / Playlists / Local / Albums / History / Hidden, Album / Artist switch, mini now-playing list)',
    ],
  },
  {
    version: 'v1.8.0.6',
    date: '2026-12-26',
    changes: [
      'Bottom-right notification fixes: restored padding, fixed song-row bleed-through and low stacking order; pinned above the volume bar with a clearer border and inner highlight',
      'macOS menu-bar icon: left click now shows and focuses the main window directly while right click keeps the original menu',
      'Windows mini: rounded album card with a 12px gap above the frosted queue panel and translucent rounded scrollbar',
    ],
  },
  {
    version: 'v1.8.0.5',
    date: '2026-12-26',
    changes: [
      'Pointer hint bubble (Try right-click and fullscreen exit hint) made thicker: px-4 py-2 padding, 12px text, 12px radius',
      'Album/artist grid fast dragging: prefetch window now registers before card requests so a new position waits on one batch; window includes one row behind and batches every 24ms',
    ],
  },
  {
    version: 'v1.8.0.4',
    date: '2026-12-26',
    changes: [
      'Playback feedback: reduced inner play/pause icon scaling (hover 1.10, click peak 1.18) while keeping centered enlargement and a gentle bounce',
      'Song list scrolling: cover prefetch now batches on a ~32ms throttle, so covers keep loading while scrolling continuously; the prefetch window extends about 8 rows ahead so the next screen is ready earlier',
      'Song list covers: small thumbnails prefetch through the fast size-aware batch path (cached and existing library covers first); missing items are filled progressively by visible rows, avoiding slow fallbacks blocking the whole batch',
    ],
  },
  {
    version: 'v1.8.0.3',
    date: '2026-12-26',
    changes: [
      'Playback feedback: the inner play/pause icon now scales only from the center on click with no tilt/rotation, while the outer circle button and Play All pill gently enlarge and spring back; reduced-motion mode keeps these animations off',
      'Cover and scroll loading: 512px thumbnails are generated in parallel for the visible album/artist grid window (visible rows plus 6 rows ahead) so covers appear faster during fast scroll; artist avatar prefetch becomes a 4-way pipeline prioritizing visible artists with a larger cache',
      'Toast positioning: fixed at the bottom-right, 96px above the player bar, so narrow windows no longer stretch long hints into a bottom line',
      'Lyrics style 1: pre-blur uses lighter low-resolution processing, decorative layers use a static accent during transitions and macOS glass blur cost is reduced for smoother rapid track switching',
      'Windows tray: left-click shows the main window and the right-click menu appears above the taskbar',
    ],
  },
  {
    version: 'v1.8.0.2',
    date: '2026-12-25',
    changes: [
      'Windows interface fixes: toast notifications return to a fixed bottom-right position above the player bar instead of stretching full-width along the bottom; Liked / Playlist headers center titles with the search box and action buttons, align the count caption to the title baseline and tune spacing (Windows only); left-clicking the tray icon shows and focuses the main window',
      'Performance recovery: the cover cache accepts both JPEG and PNG and prevents repeated delete-and-reextract loops; cover requests prioritize visible items, debounce prefetch and trim stale queued paths; artist avatars prefetch in the background; thumbnails generate faster and theme-color sampling is throttled; Lyrics style 1 uses a pre-baked blurred background for smoother fast track switching',
      'Play feedback and platform parity: Play and Play All replace the outer ring pulse with an inner play/pause icon that enlarges on hover and bounces on click; fixes macOS being misclassified as a low-performance device, which had disabled play feedback and elastic Now Playing locate scrolling; removes the stray end dot on the progress bar',
      'External translation files and multi-line translations with lyric-offset migration on path relocation; progress and track-switch responses are quicker and stale play requests are abandoned early; converter traversal depth aligns with scan limits and Windows sensitive-directory blocking is more precise',
    ],
  },
  {
    version: 'v1.8.0.1',
    date: '2026-12-25',
    changes: [
      'Lyrics and motion: lyrics refresh/reload resets scroll and focus; narrow-window translation lines and long lyrics display correctly; old lyrics stay isolated during switch fade-out; low-performance mode reduces extra bounce and pulse motion',
      'Startup and library: the first frame appears earlier with faster startup loading; folder watching recovers correctly after failed scans and performs a first recovery scan; fixed the Windows folder cleanup path-separator issue',
      'Cover and queue stability: corrupt original cover cache entries are validated, cleaned and self-healed; stale avatar requests no longer write back after cache cleanup; fixed duplicate queue entries, gapless transition and pause-delete race issues',
    ],
  },
  {
    version: 'v1.8.0',
    date: '2026-12-25',
    changes: [
      'Interface and interaction: Windows top bars for Liked / Playlists align the title, count caption, search box and Now Playing button to the same baseline; Settings keeps its selected tab and diagnostics data cached across page switches to avoid repeated requests; duplicate queue entries edit and locate correctly; Mini window geometry correction and multi-display DPI handling are more stable; primary play button shadow and glass treatment are unified',
      'Progress bar fix: releasing a drag no longer writes back stale progress, and an unresolved immediate seek cannot be overwritten by old progress events, fixing the ghost jump after dragging',
      'Lyrics and library: old lyrics no longer participate in the new song line calculation during fade-out, and scroll/focus state resets on failed or reloaded lyrics; music-folder watching moves from every 10 seconds to a 30-minute baseline with adaptive slowdown for external/network drives; secondary-folder hierarchy model and import dedupe are consolidated; album cover batch fallback and folder-fallback write ordering are improved',
      'Playback and system integration: improved Windows system media controls metadata and callbacks; unified gain reset and pre-scheduling across ReplayGain, DSD and gapless/normal transitions; improved stability when pausing during preparation, seeking during loading and switching output devices',
    ],
  },
]
