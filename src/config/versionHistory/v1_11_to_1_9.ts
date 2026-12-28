import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_11_TO_1_9: VersionEntry[] = [
  {
    version: 'v1.11.5',
    date: '2026-12-27',
    changes: [
      'Windows Mini 小窗对齐 macOS 原生 Mini：专辑封面框圆角统一为 18px，重做无封面时的主题色渐变与唱片占位；控制键改用更细的描边图标并补充投影层次，悬停玻璃圆与按压反馈更利落；歌词浮层改为三段渐变并限制当前句最多两行，悬停信息层不再被歌词遮挡',
      'Windows Mini 播放队列与提示细节：滚动条滑块加粗并保持柔化观感，关闭按钮与歌曲行补充按压反馈，缺失歌名显示「未知歌曲」；队列面板与标题提示加入淡入节奏',
    ],
  },
  {
    version: 'v1.11.4',
    date: '2026-12-27',
    changes: [
      'Mini 小窗交互：进入 Mini 默认收起正在播放列表；进度条改为只读展示、不再因左键点击或拖动误触跳转，改为在专辑封面框内滚动滚轮调进度（停下后统一跳转）；Windows Mini 播放列表滚动条更柔和，macOS 原生 Mini 的喜欢与切歌图标更细致',
      '歌词与视觉细节：修复歌词样式 3 遇到单字或短词时当前句字号过大；侧栏 Logo 小写 local 与大写 J 顶对齐；详情页封面悬停播放键改用歌词页同款毛玻璃；底栏左下歌曲信息区移除麦克风图标；修复经典沉浸歌词切歌仍调用旧播放函数的问题',
      '主题色与操作提示：主题色 Logo 改用动态遮罩，切歌时跟随全局主色平滑过渡；上一首/下一首切歌、播放全部（显示播放模式与歌曲数量）、加入歌单与加入播放队列等操作补充统一的右下角提示，空白处右键提示独立叠放',
      'macOS 原生玻璃修复：解决切换 Mini/页面或同步失败后高光残留，并避免原生 Mini 面板被误认成主窗口，同时降低空闲时的同步开销',
    ],
  },
  {
    version: 'v1.11.3',
    date: '2026-12-27',
    changes: [
      '歌词与封面修复：歌词样式 2 退出胶囊收进玻璃框右上角内侧并避让 Windows 窗口三键；底栏封面与歌词底栏退出封面改用按真实布局尺寸重绘的清晰悬停缩放，避免 Windows 下放大发糊且相邻控件不位移',
      '底栏与播放模式反馈：「播放全部」和歌曲信息文字保持固定、仅背景层缩放；播放模式键恢复悬停/按压圆形反馈并取消激活态常驻圆底，仅用图标强调色区分（Mini 小窗同步）',
    ],
  },
  {
    version: 'v1.11.2',
    date: '2026-12-27',
    changes: [
      'Windows Mini 小窗修复：移除整窗 DWM 亚克力，改为深色半透明玻璃队列面板并优化封面描边与悬停反馈、修复面板四角；进度条底部支持点击/拖动跳转；修复启动即 Mini 首开无法拖动、默认落点偏移与退出时闪 Logo，退出过渡改为纯深色幕布',
      '歌词与动效修复：沉浸歌词顶部控件下移、放大样式 1/2 左下角封面圆角并清理样式 4 残留，Windows 沉浸歌词退出胶囊下移内收、样式 2 歌词玻璃框顶部避让右上角窗口按钮；稳定底栏封面悬停缩放，为普通歌词页封面与暂停条加入弹簧惯性并收紧大封面缩放收尾',
    ],
  },
  {
    version: 'v1.11.1',
    date: '2026-12-27',
    changes: [
      '歌词与界面视觉修复：修复歌词样式 1/2/3 左下角封面圆角、样式 1 右侧大圆弧切口与样式 2 Windows 顶栏避让；修复刷新或从原生 Mini 返回主界面后主色不同步；播放进度条保持两端圆头',
      '悬停动效统一：列表、封面、Logo、导航与按钮改为缓慢放大/回落，左侧专辑/歌手/歌单竖栏保留 Dock 式互挤跟手效果；Windows 全屏歌词退出按钮同步动效',
      'Pro 版独立体验完善：拥有独立应用标识、显示名、单实例锁、登录启动项、日志路径与 Pro 图标/托盘图标；与普通版可同机并存，并继续共享主音乐文件夹曲库和 JlocalData',
    ],
  },
  {
    version: 'v1.11.0',
    date: '2026-12-27',
    changes: [
      '普通版与 Pro 版拆分：普通版全屏歌词只保留样式 1–3，样式 4（狂野平面）及其字体不再包含；普通版不启用 Pro 音频格式（wma / wv / tta）支持，扫描遇到不支持的格式会明确标记',
      'macOS 端补齐原生按钮玻璃高光覆盖层并完成原生 Mini 交互 / 视觉优化，修复歌单网格滚动条抖动；Windows 端改为启动即进入 Mini 小窗，封面首帧就绪后直接出现在最终位置，首次无记录时位于屏幕中央偏左上，退出 Mini 后以短幕布缓冲切回主界面',
      '启动即 Mini 首屏默认不展开歌词与正在播放列表浮层，且不覆盖用户开关记忆；Windows Mini 交互与视觉对齐 macOS',
    ],
  },
  {
    version: 'v1.10.2',
    date: '2026-12-26',
    changes: [
      'macOS 原生 Mini 交互升级：控制键悬停玻璃圆与按压反馈、模式图标与主界面 Lucide 统一；封面拖动与边缘缩放改用原生窗口 / 指针事件，热区光标与悬停高亮更跟手；播放列表支持圆角裁切、三位数序号完整显示与细窄自绘滚动条',
      '托盘与 Dock 菜单统一为「显示界面」：同步主界面 / 全屏歌词 / Mini（含原生面板）状态，托盘左键与菜单、Dock 菜单与图标、单实例和外部音频打开均按当前界面恢复，原生 Mini 下不再露出空白主窗口；主界面顺序播放图标对齐 Mini 的圆点横线样式',
      'Mini 右键菜单与最小化：macOS / Windows Mini 及兜底菜单移除「在访达中显示 / 在资源管理器中显示」（主界面普通右键保留），macOS 原位置改为「最小化」；Mini 最小化主窗口，托盘 / Dock「显示界面」或点 Dock 图标恢复',
    ],
  },
  {
    version: 'v1.10.1',
    date: '2026-12-26',
    changes: [
      '包体与首屏提速：移除未使用的两份大 Logo（约 3.68 MB），拼音词典与动画库移出首屏预加载，首屏资源体积约减少三分之一，启动与首次打开更快',
      '搜索体验：拼音词典改为按需异步加载，聚焦/输入搜索框、全局搜索、歌单选歌与 Agent 搜索时触发加载；加载完成前保持原文与英文匹配，加载完成后自动重算拼音搜索结果',
      '动效与弹层：弹层、歌词页与设置页改为首次打开时按需加载，减轻首屏负担',
    ],
  },
  {
    version: 'v1.10.0.1',
    date: '2026-12-26',
    changes: ['歌词样式 2 高亮句改用与非高亮歌词行一致的默认字体，移除站酷快乐体引用，得意黑保留'],
  },
  {
    version: 'v1.10.0',
    date: '2026-12-26',
    changes: [
      '界面视觉兼容修复：歌词各布局恢复 v3 观感，修复样式冲突导致的间距与按钮样式问题，恢复强制颜色模式焦点轮廓与模糊尺度',
      '修复 JlocalData 歌词偏移同步失败与竞态，保留本地偏移并在失败时重试',
    ],
  },
  {
    version: 'v1.9.0.2',
    date: '2026-12-26',
    changes: [
      '修复样式冲突导致的界面间距与按钮样式异常',
      '新增 JlocalData 曲库持久化资料目录：主音乐文件夹下统一保存外挂歌词、歌词偏移侧车、专辑封面与歌手头像；扫描/刷新双向同步，歌词优先使用资料目录，封面/头像以资料目录为权威，重定位歌曲时迁移资料',
    ],
  },
  {
    version: 'v1.9.0.1',
    date: '2026-12-26',
    changes: [
      '兼容性与体验修复：设置与歌单失败重试、错误提示去重、Windows 按钮玻璃与样式冲突、macOS 原生 Mini 与 Liquid Glass、媒体控制与曲库缓存优化、内嵌歌词兼容性提升',
      '曲库兼容性增强：本地缓存按清单精确命中并清理被取代的旧缓存，工具缺失时可回退已有缓存；修复部分 MP3 与 Vorbis 内嵌歌词丢失问题',
      'macOS 原生 Mini：支持拖动/缩放与位置记忆、悬停完整歌名、播放控制/进度/歌词/队列、右键菜单与快捷键，macOS 26+ 控件与面板使用原生 Liquid Glass',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_11_TO_1_9: VersionEntry[] = [
  {
    version: 'v1.11.5',
    date: '2026-12-27',
    changes: [
      'Windows Mini aligned with macOS native Mini: unified album cover frame radius at 18px and reworked the themed gradient and disc placeholder when no cover is available; control buttons use finer outline icons with layered shadows, and the hover glass circle and press feedback are crisper; the lyrics overlay uses a three-stop gradient with the active line capped at two lines, and the hover info layer now stays above lyrics',
      'Windows Mini queue and hint polish: the scrollbar thumb is thicker while keeping its soft look, the close button and song rows gained press feedback, missing titles fall back to "Unknown song", and the queue panel and title hint now fade in smoothly',
    ],
  },
  {
    version: 'v1.11.4',
    date: '2026-12-27',
    changes: [
      'Mini player: the Now Playing queue now stays collapsed when entering Mini; the progress bar is read-only and no longer seeks on left click or drag, while scrolling the mouse wheel over the album cover adjusts playback progress (committed after scrolling stops); the Windows Mini queue scrollbar is softer, and macOS native Mini like/previous/next icons are finer',
      'Lyrics & visual polish: fixed oversized Style 3 current-line text for single characters or very short words; aligned lowercase local with the capital J in the sidebar logo; detail-page cover hover play button now uses the same frosted glass style as the lyrics page; removed the microphone icon from the bottom-left song info area; fixed classic immersive lyrics prev/next still calling an old play function',
      'Theme & feedback: the themed logo now uses a dynamic mask and transitions smoothly with the global accent color; unified bottom-right toasts for prev/next track changes, Play All (showing play mode and track count), adding to playlists and playback queue, with blank-area context hints stacked independently',
      'macOS native glass: fixed stale highlight overlays after switching Mini/pages or sync failures, prevented the native Mini panel from being mistaken for the main window, and reduced idle sync overhead',
    ],
  },
]
