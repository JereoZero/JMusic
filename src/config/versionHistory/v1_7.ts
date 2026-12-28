import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_7: VersionEntry[] = [
  {
    version: 'v1.7.9.1',
    date: '2026-12-25',
    changes: [
      '界面与交互：列表滚动和进度条拖拽更顺滑；悬停提示更稳定；列表 / 专辑 / 歌单点击定位与回到当前播放使用统一弹性滚动参数；播放键与封面播放按钮增加弹性反馈并遵循减少动效；玻璃与文字阴影统一',
      '主题与背景：macOS 原生材质背景同步接入并支持设置开关与回退；模糊背景在低性能或减少动效模式下直接切换',
      '启动与数据：启动恢复优先加载当前歌曲与队列数据，提升启动响应；启动预热并行预取歌单摘要；写操作失败或结果未知时统一提示并重新同步；Mini 窗口切换更稳定',
      '封面与头像：封面缓存按引用快照淘汰并保护新扫描封面，原图缓存预算自适应；歌手头像增加 JPEG 校验、损坏清理、安全写入与容量淘汰；旧头像请求晚到不会回写或串图',
    ],
  },
  {
    version: 'v1.7.9',
    date: '2026-12-25',
    changes: [
      '界面交互与可访问性：命令面板、快捷键帮助、取色浮层、模态弹窗与设置整页打开期间暂停全局热键与切页；统一模态焦点陷阱与关闭焦点恢复；歌词开关连续切换按最新意图执行；Mac 侧栏 Logo 间距、取色浮层 Esc 与 Logo 跟随主题说明统一',
      '启动与主题动效：非默认界面缩放启动首帧不再闪跳；主题色切换平滑渐变，自由选色拖动即时预览；色相滑条拖动按帧更新、松手生效；模糊背景切歌交叉淡入；播放条背景提亮与过渡更统一',
      '数据与启动：歌单重排并发失败时回滚更可靠；本地存储写入失败给出日志与频率限制提示；启动预热等待后再预取封面，减少首次切页闪动',
      '封面与缩略图缓存：缩略图容量淘汰更准确，写入与损坏文件校验更可靠；空曲库正常清理孤儿封面与缩略图；旧封面缓存自动迁移为内容寻址；封面缓存预算按曲库规模与磁盘剩余空间自适应；歌手头像并入统一缓存目录；调试页展示封面原图缓存占用与文件数',
      '兼容性：本版本以交互体验和缓存稳定性优化为主，不引入新功能；曲库数据、播放行为与既有设置保持兼容',
    ],
  },
  {
    version: 'v1.7.8',
    date: '2026-12-25',
    changes: [
      '播放队列正确性：同一文件重复加入或从历史带入时不再产生多条重复队列项；删除、上移下移、随机热播、清空即将播放等操作按正确条目匹配，避免删错、清错或插错',
      '无缝播放联动：删歌、重排、清空即将播放或切换播放模式后，统一重置下一首准备并取消旧的待播项，避免旧的无缝下一首继续播放、新准备被丢弃',
      '播放竞态修复：解码未完成时暂停可正确落为「加载后暂停」；删除暂停中的当前曲时先停止再重置状态避免停止未完成时点播放又恢复旧曲、旧停止把播放状态清零',
      '曲库状态一致性：隐藏曲再喜欢、喜欢曲隐藏等两步操作失败时按最终状态重新同步；分片添加 / 移除歌单在部分失败时汇总成功项并刷新列表，避免界面与曲库数据不一致',
      '曲库迁移与格式转换：歌曲路径迁移时同步迁移歌单自定义封面与歌手封面关联；格式转换先写临时文件再完成替换并校验，中断或崩溃不留半截损坏文件，也不会把同名不同源误判为已转换',
      '封面缓存治理：清除缓存时一并取消未完成请求，旧请求返回不会重写缓存、不回写旧封面旧颜色；原图磁盘缓存增加总量预算与淘汰策略，避免无限增长',
      '兼容性：界面与播放行为保持兼容，曲库数据与既有设置不受影响',
    ],
  },
  {
    version: 'v1.7.6',
    date: '2026-12-25',
    changes: [
      '交互提示一致性：统一悬停提示的显示时机、位置与外观，键盘聚焦可立即查看说明；清理按钮与输入框的系统原生提示，避免同类控件出现两套提示方式',
      '主题与封面体验：主题色和背景表面色的过渡更稳定统一；封面取图、取色与模糊处理走同一套链路，减少切歌与浏览时封面显示不同步、重复加载的问题',
      '菜单、浮层与列表操作：右键菜单与歌单选择浮层的行为更一致；喜欢、隐藏、加入歌单统一入口，曲库分组与搜索过滤规则统一，减少入口分散带来的操作差异',
      '歌词浏览与滚动体验：歌词页与四套全屏歌词布局统一播放控制、封面、进度条和操作结构；保留滚轮越界弹性回弹、样式 2/3/4 固定外壳滚动与点击歌词定位，滚动和定位更稳定',
      '细节与兼容：启动不再弹出「加载完成」通知；本版本以体验一致性优化为主，不引入新功能，曲库数据、播放行为与既有设置保持兼容',
    ],
  },
  {
    version: 'v1.7.4',
    date: '2026-12-25',
    changes: [
      '歌词流畅度：歌词滚轮按帧合并更新，减少高频滚动时的重复渲染与卡顿',
      '性能问题排查：开发者模式新增效果诊断面板，可逐项关闭毛玻璃、封面模糊、阴影 / 光效 / 滤镜和非必要过渡动画，便于定位切换主题、滚动或动画时的卡顿来源',
      '功能边界：设置页 Agent 标签与 jlocal-cli 暂时关闭，后续版本重新评估',
    ],
  },
  {
    version: 'v1.7.2.3',
    date: '2026-12-24',
    changes: [
      '优化专辑、歌手、歌单左侧封面栏的清晰度：上下滚动与悬停放大时封面始终保持清晰，不再出现缩小发糊、悬停 / 选中时突然变清或中间尺寸跳变',
      '左侧封面栏改用专用 256px 缩略图，滚轮浏览更清晰、更省内存',
    ],
  },
  {
    version: 'v1.7.2.2',
    date: '2026-12-24',
    changes: [
      '优化 macOS 双击顶栏最大化 / 还原：改为直接设置窗口位置与尺寸、不再走系统缩放动画，切换响应与 Windows 一样即时；进入 mini 前也会正确还原自定义最大化窗口',
    ],
  },
  {
    version: 'v1.7.2.1',
    date: '2026-12-24',
    changes: [
      '刷新改为按当前界面各自范围刷新：我喜欢、已隐藏、播放历史、专辑、歌手、歌单及详情只重新提取当前范围内歌曲的标签、封面（专辑图）与歌词统计；「本地」仍重新扫描本地音乐文件夹',
      '专辑 / 歌手 / 歌单详情页在搜索框左侧新增刷新按钮，右下角提示对应界面名称与刷新的歌曲、封面、歌词数量',
      '歌单卡片悬停时不再显示右上角重命名 / 删除图标，统一通过右键菜单操作',
    ],
  },
  {
    version: 'v1.7.2',
    date: '2026-12-24',
    changes: [
      '「我喜欢」与「本地」的「播放全部」按钮从标题左侧移回顶栏右侧工具组，排在「正在播放」按钮左侧；专辑、歌手与歌单详情保持不变',
      '优化 Windows mini 小窗右键菜单响应速度：菜单窗口提前预创建并常驻复用，右键时直接更新并显示，不再每次新建窗口',
    ],
  },
  {
    version: 'v1.7.1.13',
    date: '2026-12-24',
    changes: [
      '「我喜欢」「本地」等曲库页的刷新按钮改为重新扫描本地音乐文件夹（等同设置页「重新扫描」），并在右下角提示本次新增/更新的歌曲数、封面数与歌词数',
      '暂时移除歌单右键菜单「导入 M3U」等全部 M3U 界面入口，相关代码保留',
      '每次进入「本地」默认按播放次数从高到低排序；「我喜欢」「本地」的播放全部按钮高度与「正在播放」、搜索框保持一致，专辑详情保持原样',
      '歌单页移除头部「新建歌单」按钮，在歌单列表末尾新增虚线封面占位卡，点击即可新建歌单',
    ],
  },
  {
    version: 'v1.7.1.12',
    date: '2026-12-24',
    changes: [
      '「播放全部」去掉右侧下拉箭头、分隔线与播放方式菜单，也不再支持 Shift 点击切换，统一按当前播放模式决定起点：随机播放 / 随机热播 / 单曲循环随机选一首，顺序播放且当前歌曲在本列表内时从第一首开始',
      '专辑、歌手、歌单与「我喜欢」「本地」的播放全部统一改为单个常亮按钮，不再保留右侧小三角',
      '歌单页「新建歌单」移到标题左侧，「导入 M3U」移入歌单右键菜单并移除顶部按钮；歌单详情移除「导出为 M3U」按钮',
    ],
  },
  {
    version: 'v1.7.1.11',
    date: '2026-12-24',
    changes: [
      'Windows 端歌词样式 2 改用基础系统字体，不再显示成站酷快乐体等特殊展示字形；macOS 样式 2 保持不变',
    ],
  },
  {
    version: 'v1.7.1.10',
    date: '2026-12-24',
    changes: [
      '顶栏「播放全部」从右侧工具组移到页面左前方，紧接标题与数量排列',
      'Windows 端主界面左侧页标题放大一档并减重（30px / 500），macOS 标题保持不变',
    ],
  },
  {
    version: 'v1.7.1.9',
    date: '2026-12-24',
    changes: [
      '专辑聚合优化：同一张专辑的合作曲按主歌手归回所属专辑，不再把一张专辑拆成多张同名专辑',
      '顶栏搜索框右移：右侧留白与搜索框下边距保持一致（Windows 8px / macOS 16px）',
    ],
  },
  {
    version: 'v1.7.1.8',
    date: '2026-12-24',
    changes: [
      '正常歌词页当前播放行减重：字号放大倍率与字重都收敛为只比上下歌词略大、轻微加粗，不再过粗',
    ],
  },
  {
    version: 'v1.7.1.7',
    date: '2026-12-24',
    changes: [
      'Windows 端顶栏内容整体下移，空出顶部窗口控制按钮带；搜索框移到最小化 / 最大化 / 关闭按钮下方并贴近窗口右侧，macOS 顶栏保持不变',
    ],
  },
  {
    version: 'v1.7.1.6',
    date: '2026-12-24',
    changes: [
      'Windows 端右上角的最小化 / 最大化还原 / 关闭按钮整体向右上角移动，更贴近标题栏角落，符合 Windows 使用直觉；macOS 保持不变',
    ],
  },
  {
    version: 'v1.7.1.5',
    date: '2026-12-24',
    changes: [
      '修复正常界面与全屏歌词界面双击顶栏无法最大化 / 还原窗口的问题：双击顶栏空白区域即可像系统标题栏一样在最大化与原始尺寸之间切换',
      '顶栏按钮、搜索框、列表区域与 mini 窗口不触发双击最大化；macOS 原生全屏仍双击顶栏退出全屏',
    ],
  },
  {
    version: 'v1.7.1.4',
    date: '2026-12-24',
    changes: [
      '统一歌词样式 2 当前歌词字体：macOS 与 Windows 均使用系统无衬线展示字族（苹方 / 微软雅黑），修复 Windows 上字体与 macOS 不一致、字面拥挤的问题',
      '修复 Windows 底栏左下角专辑封面悬停放大时中途发虚的问题：Windows 改为尺寸过渡重采样，放大 / 缩小全程清晰，macOS 保持原有缩放',
    ],
  },
  {
    version: 'v1.7.1.3',
    date: '2026-12-24',
    changes: [
      'Windows 托盘右键菜单改为整体显示在任务栏上方：以任务栏上沿为菜单底边弹出，最下面的「退出 JlocalMusic」不再被任务栏挡住',
      'Windows 安装包（Setup.exe）文件图标改用 JlocalMusic 软件 logo',
    ],
  },
  {
    version: 'v1.7.1.2',
    date: '2026-12-24',
    changes: [
      '修复 Windows mini 右键弹窗外围多出一圈系统边框的问题：关闭无边框透明窗口的原生 shadow（Windows 会给它额外画 1px 白边与圆角外框），只保留弹窗内部自绘的圆角面板与外投影',
      '弹窗透明阴影留白从 8px 增至 24px，外投影不再被窗口边界裁出硬边',
    ],
  },
  {
    version: 'v1.7.1.1',
    date: '2026-12-24',
    changes: [
      'Windows mini 右键菜单改用主界面右键菜单同款的 16px 圆角浮层与表面色（208px 菜单 / 280px 歌单面板），点击「加入歌单…」复用主界面「添加到歌单」面板样式',
      'mini 右键歌单面板去掉内部滚动条，窗口按内容一次性完整展开；超出屏幕高度时保留无滚动条滚轮滚动',
      'mini 右键「返回主界面」左侧图标由左箭头改为放大 / 全屏符号，点击即放大回正常主界面',
      '右键弹窗打开时即预取歌单与「我喜欢」数量，展开歌单面板无需等待加载',
    ],
  },
  {
    version: 'v1.7.1',
    date: '2026-12-24',
    changes: [
      '修复 macOS 台前调度把窗口收进侧边缩略图后，鼠标扫过原窗口区域仍会点亮歌曲 / 队列列表行的问题：窗口探测改为校验实际窗口尺寸与在屏状态，不一致时停止悬停高亮',
      '主题设置去掉「平面 / 渐变 / 模糊」分组小标题，可见主题合并为更紧凑的两列网格，卡片内的选项名称保持不变',
      '二级封面栏条目不足一屏、静止时没有滚动条时，鼠标悬停放大封面也不再挤出滚动条，避免整列封面向左偏移与中轴跳动；上下滚动方式保持不变',
    ],
  },
  {
    version: 'v1.7.0.3',
    date: '2026-12-24',
    changes: [
      '修复 macOS 台前调度收起 mini 窗口后，侧边缩略图仍响应鼠标移动 / hover 的问题：窗口失焦时暂停悬停浮层、就近模糊、进度线高亮与提示，重新激活后恢复',
    ],
  },
  {
    version: 'v1.7.0.2',
    date: '2026-12-24',
    changes: [
      'mini 暂停键与右上角返回键的玻璃边缘改为方向性内描边与受光高光，加深模糊并提高饱和度，更接近桌面小组件的液态玻璃质感',
      '二级封面栏的放大影响范围放宽、最大尺寸调整为 110px，鼠标所在项两侧的相邻封面同步放大，过渡更柔和自然',
    ],
  },
  {
    version: 'v1.7.0.1',
    date: '2026-12-24',
    changes: [
      'Windows mini 右键改用软件内样式的独立弹窗菜单，尺寸更大、跟随鼠标位置弹出且不再被 mini 窗口裁切；「加入歌单」在同一弹窗内展开为更大的歌单选择面板',
      '修复二级封面栏（专辑 / 歌手 / 歌单）悬停放大时封面发虚：放大改为按真实显示尺寸绘制并改用 512px 封面源，Mac 与 Windows 两端均生效',
      'Mac mini 暂停键 / 返回键补上无原生模糊效果时的软件高斯模糊兜底，对齐 Windows 端的毛玻璃质感',
    ],
  },
  {
    version: 'v1.7.0',
    date: '2026-12-24',
    changes: [
      '轻量更新介绍页与「了解软件功能」提示词：补充歌单拖动排序、默认外观设置、四套全屏歌词样式与 Agent 当前歌曲操作说明',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_7: VersionEntry[] = [
  {
    version: 'v1.7.9.1',
    date: '2026-12-25',
    changes: [
      'Interface and interaction: smoother list scrolling and progress-bar dragging; steadier hover hints; unified elastic scroll parameters for list / album / playlist locate and back-to-now-playing; hover / press feedback on play and cover play buttons with reduced-motion support; unified glass and text shadows',
      'Theme and background: macOS native material background sync with a settings toggle and fallback to the existing background; blurred background switches directly under low-performance or reduced-motion modes',
      'Startup and data: startup restore loads current-song and queue-critical data first while play counts and last-played load in parallel; startup warm-up prefetches playlist summaries; unknown or failed write outcomes use unified feedback and resync; Mini window switching uses a unified entry',
      'Covers and avatars: cover-cache eviction protects newly scanned covers; adaptive original-cover cache budget; artist avatars gain JPEG validation, corrupt-file cleanup, safe writes and capacity eviction; stale avatar requests no longer write back or mix covers',
    ],
  },
  {
    version: 'v1.7.9',
    date: '2026-12-25',
    changes: [
      'Interaction and accessibility: global hotkeys pause while the command palette, shortcuts help, color pickers, modal dialogs or Settings are open; a shared modal focus trap and focus restore; consecutive lyrics toggles follow the latest intent; Mac sidebar logo spacing, picker Esc handling and logo-follow-theme copy are aligned',
      'Startup and theme motion: non-default UI scale no longer flashes on the first startup frame; smooth theme-color transitions with instant preview while dragging; hue slider updates batched per frame and applied on release; blurred background crossfade between tracks; player-bar and background text tones transition more consistently',
      'Data and startup: playlist reorder rollback is more reliable on concurrent failures; local storage write failures surface logs and rate-limited feedback; startup warm-up waits before cover prefetch to reduce first-switch flicker',
      'Cover and thumbnail cache: thumbnail capacity eviction is more accurate with reliable writes and corrupt-file validation; empty libraries clean orphan covers and thumbnails; legacy covers migrate to content-addressed storage; adaptive cover-cache budget protects referenced covers; artist avatars share the unified cache directory; debug settings show cover cache usage and file count',
      'Compatibility: this checkpoint focuses on interaction polish, cache governance and engineering checks without new features; library data, playback behavior and existing preferences remain compatible',
    ],
  },
  {
    version: 'v1.7.8',
    date: '2026-12-25',
    changes: [
      'Queue correctness: the same file added repeatedly or brought in from history no longer produces duplicate queue entries; removal, move up/down, hot shuffle and clearing upcoming items match the correct entry, avoiding wrong deletes, clears or inserts',
      'Gapless playback sync: after removing, reordering, clearing upcoming or switching play modes, next-track preparation is reset and the old pending track cancelled, so a stale gapless track does not keep playing and the new preparation is not dropped',
      'Playback race fixes: pausing while still decoding correctly lands as "paused after load"; removing the paused current track stops first and resets state, so a quick play tap cannot resume the old track and the old stop cannot clear playback state',
      'Library state consistency: two-step operations such as liking a hidden song or hiding a liked song re-sync to the final state on failure; batched playlist add/remove collects successes and refreshes the list on partial failure, keeping interface and library data consistent',
      'Relocation and conversion: song path relocation migrates playlist custom covers and artist-cover associations; conversion writes a temporary file then replaces and validates it, leaving no half-written corrupt file on interrupt, and a same-named different source is not mistaken for already converted',
      'Cover cache governance: clearing cache also cancels in-flight requests, so stale responses do not rewrite the cache or write back old covers/colors; the on-disk cover cache adds a total budget and eviction policy to avoid unbounded growth',
      'Compatibility: the UI and playback behavior stay compatible, and library data and existing preferences are unaffected',
    ],
  },
  {
    version: 'v1.7.6',
    date: '2026-12-25',
    changes: [
      'Hover-hint consistency: hover tips now use consistent timing, positioning and appearance, and keyboard focus shows descriptions immediately; native system title tooltips are removed from buttons and inputs so controls no longer present two different hint styles',
      'Theme and cover experience: theme-color and background surface transitions are more stable and consistent; cover loading, color extraction and blur now follow one shared pipeline, reducing out-of-sync or duplicate cover loading while switching tracks and browsing',
      'Menus, overlays and list actions: context menus and playlist pickers behave more consistently; like / hide / add-to-playlist share one entry, and library grouping and search-filtering rules are unified to reduce differences between entries',
      'Lyrics browsing and scrolling: the lyrics page and four full-screen lyrics layouts share playback controls, cover, progress bar and action layout; wheel overscroll bounce, fixed-shell scrolling and click-to-locate in styles 2/3/4 are retained, making scrolling and locating more stable',
      'Details and compatibility: the startup "loading complete" notification is removed; this version focuses on experience consistency with no new features, while keeping library data, playback behavior and existing preferences compatible',
    ],
  },
  {
    version: 'v1.7.4',
    date: '2026-12-25',
    changes: [
      'Lyrics smoothness: lyrics-wheel updates are batched per animation frame to reduce repeated rendering and stutter during high-frequency scrolling',
      'Performance diagnostics: a developer-only effect diagnostics panel lets you toggle glass blur, cover blur, shadows/effects/filters and non-essential transitions individually, making it easier to locate performance problems during theme switches, scrolling or animations',
      'Feature scope: the Settings Agent tab and jlocal-cli remain temporarily disabled for reconsideration in a later release',
    ],
  },
  {
    version: 'v1.7.2.3',
    date: '2026-12-24',
    changes: [
      'Improved cover clarity in the albums, artists, and playlists left rail: covers now stay sharp while scrolling and magnifying, without blurring when small or jumping in sharpness at intermediate sizes',
      'The left rail now uses a dedicated 256px thumbnail tier for sharper browsing with lower memory use',
    ],
  },
  {
    version: 'v1.7.2.2',
    date: '2026-12-24',
    changes: [
      'Improved macOS top-bar double-click maximize / restore: the window frame is applied directly without the system zoom animation, so it feels as immediate as Windows; entering mini also restores the custom maximized window correctly',
    ],
  },
  {
    version: 'v1.7.2.1',
    date: '2026-12-24',
    changes: [
      'Refresh now follows each view’s own scope: Liked, Hidden, Play History, Albums, Artists, and Playlists (including details) re-extract metadata, covers (album art), and lyric counts only for songs in that view; Local still rescans the local music folder',
      'Added a refresh button left of the search box on album, artist, and playlist detail pages, with a bottom-right toast naming the refreshed view and the number of songs, covers, and lyrics',
      'Playlist cards no longer show rename / delete icons on hover; use the right-click context menu instead',
    ],
  },
  {
    version: 'v1.7.2',
    date: '2026-12-24',
    changes: [
      'Moved the Play All button on Liked and Local from the left of the title back to the right header tool group, just before Now Playing; album, artist, and playlist details are unchanged',
      'Improved Windows mini right-click menu responsiveness: the menu window is now prepared once and reused, so right-click only updates and shows it instead of creating a new window every time',
    ],
  },
  {
    version: 'v1.7.1.13',
    date: '2026-12-24',
    changes: [
      'The refresh button on library pages such as Liked and Local now rescans the local music folder (same as Rescan in Settings) and shows a bottom-right toast with the number of added/updated songs, covers, and lyrics',
      'Temporarily removed all M3U UI entries including “Import M3U” from the playlist context menu; the M3U code is kept',
      'Local now opens sorted by play count from high to low every time; the Play All button on Liked and Local matches the height of Now Playing and the search box, while album details stay unchanged',
      'Removed the header “New Playlist” button from Playlists and added a dashed cover placeholder with a plus at the end of the playlist grid to create a playlist',
    ],
  },
  {
    version: 'v1.7.1.12',
    date: '2026-12-24',
    changes: [
      '“Play All” no longer has a right-side dropdown arrow, divider, or playback-mode menu, and Shift-click no longer overrides it; the starting song now follows the current play mode: shuffle / hot shuffle / single loop pick a random song, while sequential play starts from the first song when the current song belongs to this list',
      'Play All is now a single always-lit button across albums, artists, playlists, Liked, and Local, with the small right chevron removed',
      'Moved “New Playlist” to the left of the playlist page title, moved “Import M3U” into the playlist right-click menu and removed the top button, and removed “Export as M3U” from playlist details',
    ],
  },
  {
    version: 'v1.7.1.11',
    date: '2026-12-24',
    changes: [
      'Windows lyrics style 2 now uses the basic system sans-serif font instead of the built-in display font; macOS style 2 is unchanged',
    ],
  },
  {
    version: 'v1.7.1.10',
    date: '2026-12-24',
    changes: [
      'Moved the top-bar “Play All” button from the right tool group to the left of the header, right after the title and count',
      'Increased and lightened main page titles on Windows (30px / 500) while keeping macOS titles unchanged',
    ],
  },
  {
    version: 'v1.7.1.9',
    date: '2026-12-24',
    changes: [
      'Improved album grouping: collaboration tracks now return to their primary artist’s album instead of splitting one album into several duplicates',
      'Moved the top-bar search box right so its right gap matches the gap below it (Windows 8px / macOS 16px)',
    ],
  },
  {
    version: 'v1.7.1.8',
    date: '2026-12-24',
    changes: [
      'Reduced emphasis on the active line in the normal lyrics view: it is now only slightly larger and slightly bolder than the surrounding lines instead of overly bold',
    ],
  },
  {
    version: 'v1.7.1.7',
    date: '2026-12-24',
    changes: [
      'Moved the Windows top-bar content down to clear the window-control button strip, placing the search box below the minimize / maximize / close buttons and close to the right edge; the macOS top bar is unchanged',
    ],
  },
  {
    version: 'v1.7.1.6',
    date: '2026-12-24',
    changes: [
      'Moved the Windows minimize / maximize-restore / close buttons further toward the top-right corner so they sit closer to the title-bar edge like native Windows apps; macOS is unchanged',
    ],
  },
  {
    version: 'v1.7.1.5',
    date: '2026-12-24',
    changes: [
      'Fixed double-clicking the top bar in normal and fullscreen lyrics views not maximizing / restoring the window: double-clicking blank top-bar space now toggles between maximized and original size like a system title bar',
      'Top-bar buttons, search fields, list areas and the mini window do not trigger maximize on double-click; macOS native fullscreen still exits fullscreen on a top-bar double-click',
    ],
  },
  {
    version: 'v1.7.1.4',
    date: '2026-12-24',
    changes: [
      'Unified the lyrics style 2 current-line font: both macOS and Windows now use the system sans-serif display stack (PingFang / Microsoft YaHei), fixing the mismatched and cramped Windows font',
      'Fixed the Windows player-bar cover briefly turning blurry during its hover zoom: Windows now animates size and re-samples each frame, staying sharp in both directions while macOS keeps its existing scale animation',
    ],
  },
  {
    version: 'v1.7.1.3',
    date: '2026-12-24',
    changes: [
      'The Windows tray right-click menu now opens fully above the taskbar with its bottom edge at the taskbar top, so Quit JlocalMusic is no longer covered by the taskbar',
      'The Windows installer (Setup.exe) file icon now uses the JlocalMusic app logo',
    ],
  },
  {
    version: 'v1.7.1.2',
    date: '2026-12-24',
    changes: [
      'Fixed an extra system border wrapping the Windows mini context-menu popup: disabled the native shadow on the borderless transparent window (Windows adds a 1px white border and rounded outer frame for it) and kept only the panel-drawn rounded corners and shadow',
      'Increased the transparent shadow padding from 8px to 24px so the outer shadow is no longer clipped with a hard edge at the window bounds',
    ],
  },
  {
    version: 'v1.7.1.1',
    date: '2026-12-24',
    changes: [
      'The Windows mini context menu now uses the same 16px rounded overlay and surface colors as the in-app context menu (208px menu / 280px playlist panel); Add to playlist reuses the in-app picker styling',
      'The mini context-menu playlist panel no longer shows an inner scrollbar and expands once to show every playlist; it still scrolls without a visible bar when taller than the screen',
      'The Back to main view icon in the mini context menu changed from a left arrow to a maximize / fullscreen icon, making the action read as expanding back to the main window',
      'The popup prefetches playlists and the Liked count as soon as it opens, so the playlist panel appears without waiting',
    ],
  },
  {
    version: 'v1.7.1',
    date: '2026-12-24',
    changes: [
      'Fixed song / queue rows still highlighting when the pointer passes over the old window area after Stage Manager tucks the window into the sidebar: cursor detection now checks the real window size and on-screen state and stops synthetic hover when they no longer match',
      'Theme settings no longer show the Plane / Gradient / Blur group headers; visible themes share one tighter two-column grid while each card keeps its own option name',
      'When the secondary cover rail has too few items to scroll at rest, hovering to enlarge covers no longer pulls in a scrollbar or shifts the whole column left; wheel / trackpad scrolling still works as before',
    ],
  },
  {
    version: 'v1.7.0.3',
    date: '2026-12-24',
    changes: [
      'Fixed the macOS mini window still reacting to mouse hover after Stage Manager tucks it into the sidebar: hover overlays, proximity blur, progress highlight and tooltips are now paused while the window is inactive and resume when it is focused again',
    ],
  },
  {
    version: 'v1.7.0.2',
    date: '2026-12-24',
    changes: [
      'Refined the glass edges of the mini pause and return buttons with directional inner rims and edge lighting, plus deeper, more saturated blur for a desktop-widget liquid-glass feel',
      'Widened the hover influence in the entity rail and lowered the peak size to 110px so the covers next to the hovered item swell too, making the transition softer and more natural',
    ],
  },
  {
    version: 'v1.7.0.1',
    date: '2026-12-24',
    changes: [
      'Windows mini right-click now opens an in-app styled popup menu in a separate frameless window: larger, anchored at the cursor, no longer clipped by the mini window, with Add to Playlist expanding into a larger playlist picker',
      'Fixed blurry enlarged cover art in the entity rail (albums / artists / playlists) while hovering and scrolling: hover scaling now draws at the actual display size with 512px sources on both macOS and Windows',
      'Added a software Gaussian blur fallback for the macOS mini play / return buttons when system blur is unavailable, matching the Windows frosted-glass look',
    ],
  },
  {
    version: 'v1.7.0',
    date: '2026-12-24',
    changes: [
      'Lightly refreshed the intro page and feature guide prompt: playlist drag ordering, fresh-install appearance defaults, four full-screen lyrics styles, and current-song Agent actions',
    ],
  },
]
