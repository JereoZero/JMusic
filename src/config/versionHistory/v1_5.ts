import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_5: VersionEntry[] = [
  {
    version: 'v1.5.3.4',
    date: '2026-12-23',
    changes: [
      '扩大各界面小按钮的点击热区：视觉尺寸与圆角不变，歌曲行多选与操作、播放队列、搜索清除、设置主题色 / 缩放 / 开关、歌词字号与偏移、mini 播放控制等小控件更容易点中',
      'macOS Dock 右键菜单去除自定义重复的「隐藏」，保留「显示主界面」「最小化」与正在播放控制区，由系统项统一提供一个「隐藏」',
      '主题「模糊 2」档位更暗、更模糊：模糊半径 92 → 112、放大 1.66 → 1.8，并同步加深遮罩与预览',
    ],
  },
  {
    version: 'v1.5.3.3',
    date: '2026-12-23',
    changes: [
      '主题色选色与随专辑配色新增白字可读性保护：过亮的自定义色或封面色自动压暗一档，白色文字与图标始终清晰；移除主题色亮度三档调节',
      '第 3 个橙色调整为 #fc554c，第 4 个青绿调整为 #3bb2bf（原荧光绿更名），自由选色继续保留并显示色号',
      '修复切换放大歌词样式时闪一下主界面；样式 4 字号控件去掉外框并改为方形按压范围，歌词右键浮层「重置」与「正常」对齐',
      'macOS 托盘与 Dock 菜单增加「隐藏」，并在分隔线后显示当前歌名及播放 / 上一首 / 下一首控制；Windows 托盘同步新增隐藏与正在播放控制区',
      '侧栏 J 与 local 统一为相同字号，选中胶囊宽度保持不变；底边栏恢复之前的 76px 高度和 48px 封面，播放控制按钮略微下移',
      '液态玻璃材质按 Apple HIG 方向重做，背景面板对比度与文字可读性统一提升',
    ],
  },
  {
    version: 'v1.5.3.2',
    date: '2026-12-23',
    changes: [
      '隐藏歌曲：右键菜单只保留「恢复」；隐藏歌曲加入歌单或被喜欢后自动恢复正常显示',
      '首次使用默认收起侧边栏；底边栏加高至 88px，左下专辑封面放大到 56px 并增加上下留白',
      '系统切歌「正在播放」封面与 512px 高清图并行加载；等待期间用放大居中、小一圈的 App Logo 兜底，不再显示很小图标',
      '歌词样式 4 去掉外框并放大专辑封面；样式 3 专辑圆角改为 12px，对齐主页底边栏',
      '主题色新增第 6 个「自由选色」选项：全色域色盘 + 色相滑条，拖动时实时应用并自动显示十六进制色号',
    ],
  },
  {
    version: 'v1.5.3.2',
    date: '2026-12-23',
    changes: [
      'Hidden songs: the context menu now only offers Restore; hidden songs are automatically restored when added to a playlist or liked',
      'Sidebar is collapsed by default on first use; the bottom bar is taller (88px) with a larger 56px album cover and more vertical breathing room',
      'System Now Playing artwork now loads the 512px image in parallel; while waiting, a larger centered app logo (one step smaller) replaces the tiny fallback icon',
      'Lyrics style 4 drops its outer frame and enlarges the album cover; style 3 album cover now uses 12px corners like the main player bar',
      'Theme color gains a 6th Free Color option: full-spectrum swatch + hue slider with live hex readout as you pick',
    ],
  },
  {
    version: 'v1.5.3.1',
    date: '2026-12-23',
    changes: [
      'macOS Dock 右键菜单：移除系统「隐藏」，在「显示主界面」下方新增「最小化」',
      '顶部菜单栏托盘菜单：「显示主窗口」下方第二项新增「最小化」',
    ],
  },
  {
    version: 'v1.5.2.10',
    date: '2026-12-23',
    changes: [
      '歌词右键浮层进一步收窄：偏移按钮去掉「提前 / 延后」中文，只保留箭头与 0.5s；字号重置与偏移数值统一右对齐，普通 / 全屏浮层一致',
      '侧边栏 Logo 字标改为 Jlocal，hover 胶囊宽 108px 与 Logo 左缘留白对称，小写 local 略缩一号避免贴边；macOS Dock 右键新增「显示主界面」并修复最小化后无法还原',
      '设置 → 介绍与中英文 README 专门介绍 Windows / macOS 系统媒体控制与系统切歌支持',
      '记录后续规划：Agent 功能并入 v1.6 版本开发（仅登记，本轮不实施）',
    ],
  },
  {
    version: 'v1.5.2.9',
    date: '2026-12-23',
    changes: [
      '歌词右键浮层整体收窄，样式 1 / 2 / 3 的播放控制按钮加强悬停与按下反馈',
      '专辑 / 歌手 / 歌单网格改为虚拟化，只挂载视口附近卡片并按可视行调度封面与头像加载',
      '歌曲列表快滚缩略图改为先占位再合并批量预取，减少单张请求拥堵；限制封面解码并发',
      '低性能笔记本自动降低背景模糊与毛玻璃开销；主题色新增 3 档亮度（3 档为默认，1–2 档更暗）',
    ],
  },
  {
    version: 'v1.5.2.8',
    date: '2026-12-23',
    changes: [
      'mini 控制提示统一为同一套提示逻辑，底部按钮统一在上方显示，不再混用原生提示',
      '样式 2 进度条悬停圆钮加入玻璃高光与主题色光晕',
      '普通歌词右上角全屏按钮向内移动，与上边界保持等距；歌词右键菜单样式 1–4 改为圆形小按钮',
      'mini 开启歌词时控制按钮下移更居中；侧边栏收起时文字改为淡出滑动，减少卡顿',
    ],
  },
  {
    version: 'v1.5.2.7',
    date: '2026-12-23',
    changes: [
      '设置页 Agent 标签恢复为纯 Agent，仅 Agent 页面内标题保留「开发中」',
      'macOS 收起侧栏恢复交通灯顶区底部横线，与侧栏右侧竖线衔接',
    ],
  },
  {
    version: 'v1.5.2.6',
    date: '2026-12-23',
    changes: [
      '模糊 2 压暗到原模糊 1 的观感，模糊 1 在此基础上继续压暗一截',
      '主题设置去掉渐变 1 / 2、模糊 1 / 2 与液态玻璃的介绍说明文字',
      '底栏左下歌曲信息整体右移，避开侧栏竖线；设置页 Agent 标签与页面标记「开发中」',
      'macOS 收起侧栏时交通灯顶区与右侧标题栏背景连通；「播放全部」与正在播放列表文字增加阴影',
    ],
  },
  {
    version: 'v1.5.2.5',
    date: '2026-12-23',
    changes: [
      '主题色填充的按钮、角标与激活态前景统一为白色，不再按底色亮度变成深色',
      '蓝色主题与自定义色板「蓝色」改为 #00ACFF，对齐 Logo 经色彩管理后的实际显示蓝',
    ],
  },
  {
    version: 'v1.5.2.4',
    date: '2026-12-23',
    changes: [
      '歌词样式 2 中文歌词换用随应用内置的圆润中文字体（站酷快乐体），与英文 SF Pro Rounded 风格统一',
    ],
  },
  {
    version: 'v1.5.2.3',
    date: '2026-12-23',
    changes: [
      '歌词样式 4 的播放 / 暂停按钮去掉外框色块，只保留放大的白色图标，并加强切换与按压反馈',
      '歌词样式 3 / 4 暂停时歌词整体缩小 20%，带平滑过渡动画',
    ],
  },
  {
    version: 'v1.5.2.2',
    date: '2026-12-23',
    changes: [
      '恢复全局悬停提示的圆角与内边距，不再显示为紧贴文字的细黑条',
      '歌词右键菜单标题改为「切换歌词样式（开发中）」，四个选项仅保留 1 2 3 4',
    ],
  },
  {
    version: 'v1.5.2.1',
    date: '2026-12-23',
    changes: [
      '英文模式空白区域右键随机提示改用英文提示池；同步更新歌词样式切换提示文案',
      '全局悬停提示按内容横向展开并限制最大宽度，修复贴边时被挤成竖向逐字的问题',
      'mini 模式 macOS 标题区右移避开系统交通灯；歌名或歌手被截断时，悬停标题区域显示完整信息',
      '歌词样式 3 当前歌词锚点再下移 5%（42% → 47%）',
    ],
  },
  {
    version: 'v1.5.2',
    date: '2026-12-23',
    changes: [
      '歌词样式 1–4 统一标注「开发中」，右下角常驻样式切换按钮全部移除，统一在歌词右键菜单切换',
      '歌词 4 删除右上角锐角三角形装饰，当前歌词整体向下移动约 5%',
    ],
  },
  {
    version: 'v1.5.2',
    date: '2026-12-23',
    changes: [
      '「调试」页新增开发者模式开关（默认关闭）：关闭时隐藏平面 1 / 平面 2 主题，正在使用平面主题自动回退模糊 1',
      '主题色「随专辑」移到第一位并保持默认随专辑；Logo 跟随主题变色开关移入主题色卡片',
      '亮色主题底上的近黑前景改用底层深色背景色，改善黑色与有色主题底不融合的问题',
      '歌词 2 / 3 位置互换，Agent 数字编号同步；歌词 3 左下角专辑图改为圆形',
      'mini 模式悬停先显示歌名 / 歌手，停留后追加「双击返回」提示；补齐新增设置与提示的英文翻译',
    ],
  },
  {
    version: 'v1.5.1.1',
    date: '2026-12-23',
    changes: [
      '设置「界面缩放」扩展为 9 档（0.7× 到 1.3×），旧 5 档存档自动迁移并保持原缩放倍率',
      '歌词样式 4 去掉中心浅色方块并加大背景几何漂浮幅度；歌词 3 右上增加漂浮水珠与更活跃的装饰动画',
      '歌词 3 样式切换按钮尺寸收紧并优化玻璃；歌词 1 / 3 进度条与底栏玻璃混入主题色，降低过白边缘',
      '歌词右键菜单精简为紧凑布局，提前 / 归零 / 延后改为单行；mini 进度条默认降低透明度并随悬停提亮',
      'mini 右键菜单：显示播放列表置顶、返回主界面第二并加分割线、加入歌单改为子菜单（含新建歌单浮层）',
      '修复提示框贴边被窗口裁切；英文模式补齐设置各页、右键菜单、加入歌单、提示与动态文案',
    ],
  },
  {
    version: 'v1.5.1',
    date: '2026-12-23',
    changes: [
      '新增全界面中文 / English 切换；修复歌词样式 1–4 裁切、叠层与过渡，隐藏页空操作列与同专辑封面回退',
      '重做六档主题预览、模糊 1 提亮、增强液态玻璃主题色、队列当前行改用均衡器柱',
      'README 全部截图按 v1.5.1 重拍',
    ],
  },
  {
    version: 'v1.5.0.5',
    date: '2026-12-23',
    changes: [
      '修复空白区右键「试一下右键」提示卡住不消失：改为手动计时到期强制关闭，连续右键重置计时',
      '边栏收起动画重做：固定宽度内层整体平移，Logo / 导航图标 / 顶部边线共享同一条 300ms 曲线，Logo 不再晃动',
      'macOS 系统「正在播放」小组件改用当前专辑封面（512px，切歌时清旧图再更新），不再显示小尺寸 App 图标',
      '歌词 1–4 右下角样式切换按钮去掉数字，只保留四个大圆点按钮；歌词样式 4 去掉右下角方块竖条装饰',
      '液态玻璃配色回归主题色：提高主题表面占比、降低白色提亮与亮度、提高饱和度，按钮不再掺白；歌词 1 / 3 播放键改为更饱和主题色',
      '右键「加入歌单」浮层锚定被点击的菜单项 / 鼠标位置，覆盖歌曲、专辑、歌手及 mini 右键菜单',
    ],
  },
  {
    version: 'v1.5.0.4',
    date: '2026-12-23',
    changes: [
      '歌词样式 3：取消字号过渡与二次对位校准，切歌词不再大幅上下移动，当前句基本定在原位仅轻微上浮淡入',
      '歌词样式 4：背景固定为同一持续构图，不再随每句歌词切换变图',
      '歌词样式切换按钮：四种全屏歌词右下角统一改为 36px 数字圆按钮（1-4），命中区与当前项高亮明显放大，更容易点击',
    ],
  },
  {
    version: 'v1.5.0.3',
    date: '2026-12-23',
    changes: [
      '液态玻璃 Logo 去掉对 Logo 本体生效的 backdrop-filter 模糊，只保留边缘高光、内描边与玻璃壳阴影，Logo 图形恢复清晰锐利',
    ],
  },
  {
    version: 'v1.5.0.2',
    date: '2026-12-23',
    changes: [
      '歌词样式 4 单层纯白定稿：内置字体仅有 400 字重，取消 900 伪粗体与字体合成，强制无描边、无阴影；固定得意黑单字族，移除零碎小装饰并放大左上标签、竖条与两块主几何图形',
      '歌词样式 3 改用系统圆体（SF Pro Rounded / PingFang SC 600），切歌改为 200ms 淡出 + 180ms 替换 + 480ms 淡入，当前句与上下文行字号 0.54s、歌词流 0.56s 平滑过渡',
      '主题设置：模糊档按从左到右改名「模糊 1（更深）/ 模糊 2（更亮）」，六档简介精简为当前状态；平面 2 提亮减半并在右上压暗；液态玻璃 Logo 改低透明高光与轻模糊，不再盖住 Logo',
      '「试一下右键」悬停提示仅在会弹出空白右键趣味提示的区域显示，歌曲 / 专辑 / 歌单 / 侧栏 / 底栏 / 队列 / 歌词 / mini 等自带右键菜单区域不再提示',
    ],
  },
  {
    version: 'v1.5.0.1',
    date: '2026-12-23',
    changes: [
      '侧栏选中胶囊按用户选定的「专辑」预览档统一为 128px（左右各留 10px，图标与文字位置不变）',
      '设置新增「界面」标签页：主题设置置顶，其后为主题色、界面缩放；6 个主题与液态玻璃标注（调试中），主题介绍精简；日志管理并入「调试」页',
      '修复切歌瞬间主题色回退默认蓝导致 Logo 闪蓝；开启液态玻璃时 Logo 同步叠加玻璃高光',
      '歌词样式 2 固定使用得意黑字族、播放键改圆形；样式 3 主歌词改用圆体字族；样式 4 顶部不再渐隐、收缩字号避免右侧出界，并在左上 / 右下加入平面几何装饰；样式 1 暂停动画改为多段非线性回弹并收进黑胶露出量，避免被右侧歌词卡片遮挡',
    ],
  },
  {
    version: 'v1.5.0',
    date: '2026-12-23',
    changes: [
      '主题设置中模糊档位顺序调整为「模糊 2、模糊 1」，与平面 / 渐变的左深右浅排序一致',
      '弹窗、全局搜索、视图搜索框、正在播放按钮、播放队列、右键菜单、加入歌单浮层、播放全部下拉、歌词字号菜单与 mini 正在播放列表全部适配平面 / 渐变 / 模糊 6 档主题与独立玻璃开关；平面主题保持原专辑色表面，渐变 / 模糊 / 玻璃自动切换为对应半透明毛玻璃表面',
      '侧栏宽度按「设置」按钮统一：展开态 148px，全部导航项与底部收起 / 设置按钮统一 108×48px，左右留白各 20px；Logo 左缘 20px、文字起点与导航文字统一 76px，整体对齐',
      '在此基础上补齐：主题色 1 对齐 Logo 主蓝、平面 2 仅比平面 1 略亮、模糊 2 悬停显示「开发者推荐」、Logo 跟随主题变色开关（默认关闭）、歌词样式 4 单层纯白与英文整词、播放队列浮层修复、歌词样式 1 左上标识避开交通灯',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_5: VersionEntry[] = [
  {
    version: 'v1.5.3.4',
    date: '2026-12-23',
    changes: [
      'Expanded click hit areas for small controls without changing their visible size or corners: song row selection/actions, queue, search clear, theme swatches / UI scale / switches, lyrics font size & offset, and mini player controls are easier to hit',
      'macOS Dock context menu drops the duplicate custom Hide item while keeping Show Main Window, Minimize, and Now Playing controls; the single system Hide remains',
      'Blur 2 theme is darker and blurrier: blur radius 92 → 112, scale 1.66 → 1.8, with matching deeper overlays and preview',
    ],
  },
  {
    version: 'v1.5.3.3',
    date: '2026-12-23',
    changes: [
      'Accent and adaptive (album-based) colors now keep white text and icons readable: overly bright custom or cover colors are automatically darkened just enough; the 3-level brightness control is removed',
      'Theme 3 orange is now #fc554c and theme 4 is now Teal #3bb2bf (renamed from Neon Green); Free Color stays with live hex readout',
      'Fixed the main UI flashing when switching immersive lyrics styles; style 4 font controls lose the outer frame and use square press targets; lyrics context-menu Reset aligns with Normal',
      'macOS tray and Dock menus add Hide plus a separated Now Playing row with track title and play / previous / next controls; Windows tray adds Hide and the same Now Playing controls',
      'Sidebar wordmark now uses one matching font size for J and local while keeping the selected pill width; the bottom bar returns to 76px with a 48px cover and controls shifted slightly lower',
      'Liquid glass restyled toward Apple HIG guidance with unified panel contrast and improved text legibility',
    ],
  },
  {
    version: 'v1.5.3.2',
    date: '2026-12-23',
    changes: [
      'Hidden-song context menu now only offers Restore; hidden songs are auto-restored when added to a playlist or liked',
      'Sidebar defaults to collapsed on first launch; bottom bar was enlarged to 88px with a 56px album cover and more vertical spacing',
      'macOS Now Playing loads 512px artwork in parallel and falls back to a larger centered app logo instead of the tiny system icon',
      'Lyrics style 4 drops its outer frame and enlarges the album cover; style 3 album corners match the main player bar (12px)',
      'Theme color adds a 6th Free Color option with a full-spectrum picker, hue slider, and live hex readout',
    ],
  },
  {
    version: 'v1.5.3.1',
    date: '2026-12-23',
    changes: [
      'macOS Dock context menu: removes the system Hide item and adds Minimize below Show Main Window',
      'Menu bar tray menu: adds Minimize as the second item below Show Main Window',
    ],
  },
  {
    version: 'v1.5.2.10',
    date: '2026-12-23',
    changes: [
      'Narrowed the lyrics context menu further: offset buttons drop the 提前 / 延后 wording and keep only the arrow and 0.5s; font-size reset and offset value now align consistently in normal and full-screen menus',
      'Sidebar wordmark is now Jlocal; the hover pill is 108px wide so right and left insets match, with slightly smaller lowercase letters to avoid clipping; macOS Dock context menu gains Show Main Window and restores minimized windows',
      'Settings → Guide and the Chinese / English README now include a dedicated Windows / macOS system media controls section',
      'Recorded the roadmap note that Agent features move to the v1.6 development cycle (not implemented in this batch)',
    ],
  },
  {
    version: 'v1.5.2.9',
    date: '2026-12-23',
    changes: [
      'Narrowed the lyrics context menu and strengthened hover / press feedback on Style 1 / 2 / 3 playback controls',
      'Virtualized the Albums / Artists / Playlists grids so only cards near the viewport mount, scheduling cover and avatar loads by visible rows',
      'Song list covers now reserve placeholders before batch prefetch to avoid congestion during fast scroll, with limited cover decode concurrency',
      'Low-performance laptops automatically reduce background blur and glass cost; Theme color brightness adds 3 levels (level 3 default, levels 1–2 darker)',
    ],
  },
  {
    version: 'v1.5.2.8',
    date: '2026-12-23',
    changes: [
      'Unified mini player tooltips with the same Tooltip behavior; bottom controls now all show above the button instead of mixing native title hints',
      'Added a glass highlight and theme-colored glow to the Style 2 progress thumb on hover',
      'Moved the normal lyrics fullscreen button inward to match the top inset; changed Style 1–4 buttons in the lyrics context menu to small round buttons',
      'Shifted mini controls lower and closer to centered when lyrics are shown; sidebar labels now fade with transform instead of stuttering max-width animation',
    ],
  },
  {
    version: 'v1.5.2.7',
    date: '2026-12-23',
    changes: [
      'The Settings Agent tab is back to plain Agent; only the Agent page heading keeps the In development label',
      'Restored the hairline under the macOS collapsed traffic-light zone so it meets the sidebar divider',
    ],
  },
  {
    version: 'v1.5.2.6',
    date: '2026-12-23',
    changes: [
      'Blur 2 now matches the previous Blur 1 darkness, and Blur 1 is darkened further',
      'Removed the description copy under Gradient 1 / 2, Blur 1 / 2 and Liquid Glass in Theme settings',
      'Shifted bottom-left song info right for better spacing from the sidebar divider; Agent settings tab and page marked In development',
      'On macOS collapsed sidebar, the traffic-light area now shares the same background as the title bar; added text shadows to Play All and now playing list text',
    ],
  },
  {
    version: 'v1.5.2.5',
    date: '2026-12-23',
    changes: [
      'Foregrounds on theme-filled buttons, badges and active states are now always white instead of switching to dark on bright accents',
      'Blue theme and the custom blue swatch now use #00ACFF to match the Logo blue as actually displayed after color management',
    ],
  },
  {
    version: 'v1.5.2.4',
    date: '2026-12-23',
    changes: [
      'Lyrics style 2 now renders Chinese lyrics with the bundled rounded Chinese font (ZCOOL KuaiLe), matching the SF Pro Rounded English look',
    ],
  },
  {
    version: 'v1.5.2.3',
    date: '2026-12-23',
    changes: [
      'Lyrics style 4 play/pause button lost its outer frame, keeping a larger white icon with stronger toggle and press feedback',
      'Lyrics styles 3 and 4 now shrink lyrics by 20% with a smooth transition when paused',
    ],
  },
  {
    version: 'v1.5.2.2',
    date: '2026-12-23',
    changes: [
      'Restored tooltip corner radius and padding so hints no longer render as a tight thin black strip',
      'Lyrics context menu now labels the section Switch lyric style (In development), with options showing only 1 2 3 4',
    ],
  },
  {
    version: 'v1.5.2.1',
    date: '2026-12-23',
    changes: [
      'English mode now uses an English pool for blank-area right-click hints; updated the lyric style switching hint',
      'Global tooltips now size to max-content with a max width, fixing vertical character stacking near screen edges',
      'Mini mode: shifted the macOS title area right to clear the traffic lights; hovering a truncated title/artist shows the full text',
      'Lyrics style 3: moved the current lyric anchor down another 5% (42% → 47%)',
    ],
  },
  {
    version: 'v1.5.2',
    date: '2026-12-23',
    changes: [
      'Lyrics styles 1–4 are now marked In development; removed the persistent bottom-right style switcher in favor of the lyrics context menu',
      'Lyrics 4: removed the top-right sharp triangle decoration and moved the current lyric down by about 5%',
    ],
  },
  {
    version: 'v1.5.2',
    date: '2026-12-23',
    changes: [
      'Added Developer mode in Settings → Debug (off by default); hides Flat 1 / Flat 2 when off and falls back to Blur 1 if a Flat theme is active',
      'Moved Follow Album to the first accent option (default for new users); moved Logo follows accent color into the Accent color card',
      'Replaced near-black foregrounds on bright themed surfaces with the dark surface background token for better color integration',
      'Swapped lyrics styles 2 and 3 positions with synced Agent numbering; made the bottom-left cover in lyrics style 3 circular',
      'Mini hover now shows title / artist first and appends Double-click to return after a short dwell; added English strings for new settings and hint',
    ],
  },
  {
    version: 'v1.5.1.1',
    date: '2026-12-23',
    changes: [
      'UI scale expanded to 9 steps (0.7×–1.3×) with automatic migration from the legacy 5-step state',
      'Lyrics 4: removed the center light block and enlarged background drift; Lyrics 3: livelier top-right droplets and smaller style switch; Lyrics 1 / 3 progress glass blended with theme accent',
      'Compact lyrics context menu with single-row offset controls; mini progress line dims by default and brightens on hover',
      'Mini context menu: playlist toggle first, back to main second with separator, Add to Playlist submenu with New playlist… flow',
      'Tooltip viewport clamping fix and remaining English translations across Settings, menus, toasts, and dialogs',
    ],
  },
  {
    version: 'v1.5.1',
    date: '2026-12-23',
    changes: [
      'Full Chinese / English UI switching in Settings → General → Language',
      'Fixed lyrics styles 1–4 clipping, stacking, sheen block and transitions; hidden-page empty column; same-album cover fallback (including NULL-cover decoding)',
      'Rebuilt six-theme previews, brightened Blur 1, strengthened theme-colored Liquid Glass, and switched the queue current row to equalizer bars',
    ],
  },
  {
    version: 'v1.5.0.5',
    date: '2026-12-23',
    changes: [
      'Fixed the stuck “Try right-click” hint; smoother sidebar collapse logo and top border animation',
      'macOS Now Playing shows the album cover',
      'Lyrics style switch dots without numbers, removed style 4 bars, theme-colored Liquid Glass, more saturated play buttons in Lyrics 1 / 3',
      'Fixed Add to Playlist popover distance from the cursor across song / album / artist / mini menus',
    ],
  },
  {
    version: 'v1.5.0.4',
    date: '2026-12-23',
    changes: [
      'Lyrics 3: removed font-size transition and re-alignment so lines no longer jump vertically on song change',
      'Lyrics 4: background stays fixed and continuous across lyric changes',
      'Fullscreen lyric style buttons: 36px numbered circles 1–4 for easier clicking',
    ],
  },
  {
    version: 'v1.5.0.3',
    date: '2026-12-23',
    changes: [
      'Liquid Glass logo: removed backdrop blur from the logo itself; keeps edge highlight, inner rim and shell shadow so the mark stays crisp',
    ],
  },
  {
    version: 'v1.5.0.2',
    date: '2026-12-23',
    changes: [
      'Lyrics 4: single pure-white layer, removed synthetic bold and tiny ornaments; larger stamp, bars and main shapes',
      'Lyrics 3: system rounded font (SF Pro Rounded / PingFang SC 600) with softer 0.5s transitions',
      'Theme settings: Plane 2 top-right darkened, Blur 1 / Blur 2 renamed left-to-right with shorter descriptions, glass logo no longer washes out the mark',
      '“Try right-click” hint only appears on blank areas with fun toast hints',
    ],
  },
  {
    version: 'v1.5.0.1',
    date: '2026-12-23',
    changes: [
      'Sidebar selection capsule unified to 128px (10px side margins, icon and label positions unchanged)',
      'New Settings → Interface tab: Theme first, then Accent color and UI scale; six themes and Liquid Glass marked Beta; shorter theme descriptions; logs merged into Debug',
      'Fixed Logo flashing blue on track change; glass highlight added to the Logo when Liquid Glass is on',
      'Lyrics 2 locked to Smiley Sans with a circular play button; Lyrics 3 rounded font; Lyrics 4 no top fade, smaller glyphs, and geometric shapes',
      'Lyrics 1 pause animation now uses multi-stage nonlinear bounce and keeps the vinyl inside the card',
    ],
  },
  {
    version: 'v1.5.0',
    date: '2026-12-23',
    changes: [
      'Blur order changed to Blur 2 / Blur 1, matching dark-to-light ordering of Plane and Gradient themes',
      'Dialogs, global search, view search inputs, Now Playing, queue, context menus, Add to Playlist, Play All menu, lyrics font menu and mini queue now follow all six themes and the independent glass switch',
      'Sidebar aligned to the Settings button: 148px expanded width, 108×48px items, 20px margins, Logo and text starts aligned',
      'Accent 1 aligned to Logo blue, Plane 2 slightly brighter, Blur 2 marked recommended, Logo-follows-theme toggle (default off), and style 4 single-layer white',
    ],
  },
]
