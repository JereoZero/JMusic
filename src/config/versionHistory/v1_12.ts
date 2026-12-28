import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_12: VersionEntry[] = [
  {
    version: 'v1.12.5',
    date: '2026-12-28',
    changes: [
      '封面与头像：封面回退按专辑归属歌手匹配并归一化候选，同步同专辑状态、统一批量回退顺序；清理已删除的歌手头像缓存，支持损坏封面自愈并扩大局部刷新后的缓存失效范围',
      '标准版：Agent 控制与 Agent CLI 仅保留在 Pro 版，标准版不再提供相关入口',
    ],
  },
  {
    version: 'v1.12.4',
    date: '2026-12-27',
    changes: [
      '主题与界面：主背景取色完成后平滑过渡，主容器、侧栏与底栏底色随之统一；歌单浮层仅保留内部列表滚动，底部操作区固定显示',
      '无障碍与动效：系统开启「减少动态效果」或「降低透明度」时立即生效，无需重启',
      '播放与歌词：播放失败事件与当前操作正确对应，避免过期错误干扰；支持读取 TXXX:LYRICS 与 SYLT 内嵌歌词，提升无 BOM UTF-16 中文歌词识别，仅存在翻译歌词文件时自动作为主歌词展示；无时间轴歌词改为静态文本展示，无法解析时给出明确原因',
      '封面与头像：统一 Mini 专辑代表封面并刷新已挂载歌手头像；优化头像迁移落盘与缓存去重，缩略图失效同步清理内存缓存；运行时优先读取资料目录权威封面并保护封面同步状态',
      '设置：标准版设置页将介绍并入通用并隐藏调试页签',
    ],
  },
  {
    version: 'v1.12.3',
    date: '2026-12-27',
    changes: [
      '启动与主题：启动即进入 Mini 时同步主色并加载初始封面取色；切歌待取色期间共享上一首封面色，避免背景闪回默认色；低性能模式下悬停不再叠加模糊',
      '播放与无缝播放：修复切歌或加载期间误触发自动下一首、未加载时拖动进度条位置错乱，以及预解码失败后残留下一首调度的问题；完善输出设备切换与无缝播放调度失败的恢复',
      '格式与曲库：标准版支持多声道 Opus 下混播放；修复单页 Ogg Opus 时长计算偏差与 Pro 版 WMA / TTA 尾帧补齐、内嵌封面读取；提升曲库扫描与封面写入效率',
      '系统媒体与稳定性：系统媒体封面按需更新，播放错误不再重复提示；Agent 控制缺少内置 CLI 时跳过启动并给出明确提示',
    ],
  },
  {
    version: 'v1.12.2',
    date: '2026-12-27',
    changes: [
      'Mini 小窗：悬停提示统一为「双击返回 | 滚轮调整进度条」；Windows 右键弹窗恢复透明圆角浮层；修复 macOS 原生 Mini 首次悬停时的封面错位与撕裂',
      '播放与曲库：提升慢文件加载、连续切换播放暂停与输出故障时的稳定性，播放历史时长更准确；完善 Pro 版格式元数据与转换兼容、M3U 中文路径导入及单曲刷新恢复',
      '歌词体验：新增 0.1 秒精细偏移，优化外部翻译 LRC 对齐与时间戳容错；内嵌歌词扫描更完整，超大歌词文件会给出明确提示',
      '主题与动效：优化歌词与背景配色过渡，收敛 macOS 原生玻璃与液态玻璃观感；统一按钮、封面与设置页的悬停缩放反馈',
      'Windows 稳定性：开发 / 测试构建使用独立数据目录与单实例锁，可与正式版同时运行，并在正式版启动前清理旧版残留进程',
    ],
  },
  {
    version: 'v1.12.1',
    date: '2026-12-27',
    changes: [
      '详情页右键菜单：专辑、歌手与歌单详情页的封面、信息头和左侧列表支持右键菜单；歌单详情提供基础操作，不显示前移 / 后移一位',
      '标准版隐藏 Pro 入口：设置页隐藏 Agent 页签、「Mac 液态玻璃」整屏主题与液态玻璃质感开关，调试页保留隐藏功能过渡开关；Pro 版保留全部入口',
      '格式自动隐藏修复：NCM 等支持内置解密的加密歌曲首次导入后正常显示并可直接播放，同时恢复此前被误隐藏的歌曲；普通版不支持的扩展格式仍会在隐藏列表标注「格式不支持」',
      '初次使用与 Agent 提示词更新：同步当前版本号、普通版 / Pro 版差异、详情页右键菜单与格式支持说明',
    ],
  },
  {
    version: 'v1.12.0',
    date: '2026-12-27',
    changes: [
      '专辑封面缓存优化：专辑封面按统一规则去重并归一缓存路径，启动预热、列表预取与各页面共享同一份缓存，减少重复读取和内存占用',
      'macOS 冷启动直接进入 Mini：启动时默认以 Mini 小窗出现并恢复上次位置；原生 Mini 不可用时自动回退到主界面或 React Mini',
      'Windows Mini 细节对齐：调整控制键毛玻璃边缘与就近预模糊，返回键与上一首/下一首图标对齐 macOS 原生 Mini；右键菜单改用独立半透明圆角弹窗，可超出小窗范围并按鼠标位置弹出，同时在进度条附近提示可用滚轮调节进度',
      '初次使用提示词更新：修复曲库与了解软件功能两段提示词会带入当前主、副音乐文件夹路径与版本号，说明 FixBox / JfixMusic 优先处理常规问题、JlocalData 资料规范及长尾问题交 AI 的流程',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_12: VersionEntry[] = [
  {
    version: 'v1.12.5',
    date: '2026-12-28',
    changes: [
      "Covers & avatars: cover fallback matches by the album's owning artist with normalized candidates, syncs same-album state and unifies batch fallback order; cleaned deleted artist avatar caches, added corrupted-cover self-healing and broader cache invalidation after local refresh",
      'Standard edition: Agent Control and Agent CLI are now Pro-only and no longer exposed in Standard',
    ],
  },
  {
    version: 'v1.12.4',
    date: '2026-12-27',
    changes: [
      'Theme & interface: smoother transition after the main background color is extracted, with unified shell, sidebar and bottom-bar surface colors; playlist popovers now scroll only inside the list while keeping bottom actions fixed',
      'Accessibility & motion: reduced-motion and reduced-transparency system preferences now take effect immediately without a restart',
      'Playback & lyrics: playback failures now carry their operation ID so stale errors no longer interfere; added embedded lyrics support for TXXX:LYRICS and SYLT, more reliable encoding detection for UTF-16 Chinese lyrics without BOM, and translation-only lyric files now serve as the main lyrics; untimed lyrics display as static text with a clear reason when parsing fails',
      'Covers & avatars: unified the representative album cover used by Mini and refresh mounted artist avatars; improved avatar migration persistence and cache deduplication, with thumbnail invalidation clearing the in-memory cache; prefer the authoritative cover in the data folder at runtime and protect cover sync state',
      'Settings: the Standard edition Settings merges Introduction into General and hides the Debug tab',
    ],
  },
  {
    version: 'v1.12.3',
    date: '2026-12-27',
    changes: [
      'Startup & theme: primary color and initial cover color now sync when launching straight into Mini; the previous cover palette is shared while a track change awaits its colors, avoiding flashes back to the default color; low-performance mode no longer stacks blur on hover',
      'Playback & gapless: fixed unintended auto-advance during track switches or loading, seek position mismatch before backend loading completes, and stale next-track scheduling after failed predecode; improved recovery from output-device switches and gapless scheduling failures',
      'Formats & library: the Standard edition now downmixes multichannel Opus to stereo; fixed single-page Ogg Opus duration calculation, Pro WMA / TTA end-of-stream padding and embedded cover extraction; faster library scanning and cover writes',
      'System media & stability: system media artwork now updates on demand and playback errors no longer show duplicate notifications; Agent Control skips startup and reports a clear message when the bundled CLI is unavailable',
    ],
  },
  {
    version: 'v1.12.2',
    date: '2026-12-27',
    changes: [
      'Mini window: hover hint unified to "Double-click to return | Scroll wheel to seek"; the Windows context popup restored to a transparent rounded overlay; fixed cover misalignment and tearing on first hover in native macOS Mini',
      'Playback & library: improved stability for slow files, rapid play/pause toggling and output failures; more accurate play-history durations; improved Pro format metadata/conversion compatibility, M3U Chinese path import and single-track refresh recovery',
      'Lyrics: added 0.1-second fine offset controls, improved external translation LRC alignment and timestamp tolerance; broader embedded-lyrics scanning with clear notices for oversized lyric files',
      'Theme & motion: refined lyric/background color transitions and macOS native/liquid glass rendering; unified hover-scale feedback for buttons, covers and settings controls',
      'Windows stability: development/test builds now use a dedicated data directory and single-instance lock so they can run alongside the release build, with cleanup of stale legacy processes before release startup',
    ],
  },
  {
    version: 'v1.12.1',
    date: '2026-12-27',
    changes: [
      'Detail page context menus: covers, headers and the left list in album, artist and playlist details now support context menus; playlist details provide basic actions without Move Up / Move Down one step',
      'Standard edition hides Pro entries: the Agent tab, Mac Liquid Glass full-window theme and liquid glass texture switch are hidden in Settings, with transitional hidden-feature switches kept under Debug; Pro keeps all entries',
      'Auto-hide format fix: NCM and other encrypted songs that can be decrypted natively now stay visible and playable after first import, and songs previously auto-hidden by mistake are restored; unsupported formats in the current edition are still marked Format not supported in Hidden',
      'First-use and Agent Skill prompts updated: now reflect the current version, Standard / Pro differences, detail-page context menus and format support notes',
    ],
  },
  {
    version: 'v1.12.0',
    date: '2026-12-27',
    changes: [
      'Album cover cache: album covers are deduplicated with unified cache paths; startup warmup, list prefetch and all views share the same cache to reduce duplicate reads and memory use',
      'macOS cold start enters Mini directly and restores the last position; when native Mini is unavailable it falls back to the main window or React Mini',
      'Windows Mini polish: refined control glass edges and local pre-blur, aligned return and previous/next icons with macOS native Mini; the context menu now uses a separate translucent rounded popup that can extend beyond the mini frame and follows the pointer, with a wheel-to-seek hint near the progress bar',
      'First-use prompts updated: Repair Library and Learn Features now inject the current primary/secondary music folder paths and version, and explain FixBox / JfixMusic-first handling, the JlocalData conventions, and when to hand long-tail issues to AI',
    ],
  },
]
