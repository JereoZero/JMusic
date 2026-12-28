import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_6: VersionEntry[] = [
  {
    version: 'v1.6.1.20',
    date: '2026-12-24',
    changes: [
      '移除歌单卡片左上角的六点拖动按钮（按住卡片任意位置仍可拖动排序）',
      '修复歌单封面与下方标题间距过大的问题：拖动按钮此前被样式覆盖为占用文档流，把文字整体向下推了约 32px，现已恢复为紧凑的 10px 间距',
    ],
  },
  {
    version: 'v1.6.1.19',
    date: '2026-12-24',
    changes: [
      'mini 播放键与右上角返回键的玻璃质感重调：去掉左上角发白的白色高光块，改为低透明度均匀玻璃色 + 细边缘内描边；预模糊蒙版收紧到按钮圆角，不再在按钮外扩散一圈模糊光晕',
      '歌曲管理「修复曲库」「了解软件功能」提示词纳入长线维护：与 Agent Skill 一样随功能与默认设置变化定期统一更新',
    ],
  },
  {
    version: 'v1.6.1.18',
    date: '2026-12-24',
    changes: [
      '新用户默认值调整：主题改为「渐变 1」、Logo 跟随主题变色开启、关闭窗口默认缩小到托盘；开发者模式内的平面 1 / 平面 2 改为独立隐藏功能小开关',
      '设置 → 通用 → 音乐文件夹下方新增「歌曲管理」卡片与常驻「初次使用」栏，可一键复制「修复曲库」和「了解软件功能」两段提示词给 AI',
      '启动后按低优先级分步预热 mini / 歌词界面并预取当前歌曲歌词与 mini 玻璃素材，减少首次打开转圈；mini 播放与返回按钮补上玻璃高光',
      '修正窄窗口歌单网格中「N 首」文字和下一行封面重叠的问题',
    ],
  },
  {
    version: 'v1.6.1.17',
    date: '2026-12-24',
    changes: [
      'Agent 新增正在播放歌曲操作：喜欢 / 取消喜欢、隐藏 / 恢复、加入已有歌单；仍禁止删除歌单与直接操作本地歌曲文件',
      '歌单拖动改为手机 App 式拿起卡片：悬浮预览跟随指针、其余卡片平滑让位、顶部提示「拖动调整位置」，拖动中按 Esc 可取消',
    ],
  },
  {
    version: 'v1.6.1.16',
    date: '2026-12-24',
    changes: [
      '歌单页支持直接按住卡片任意位置拖动调整前后顺序，拖动时边缘自动滚动且松手不会误打开歌单；右键菜单新增「前移一位 / 后移一位」',
    ],
  },
  {
    version: 'v1.6.1.15',
    date: '2026-12-24',
    changes: [
      'macOS 收起侧栏 Logo 上移，顶部到交通灯胶囊下边线与左右 14px 留白对齐；侧栏收起 / 展开时 Logo 改为缩放、导航图标不再跳位，文字延迟淡入，交通灯胶囊淡入淡出更顺滑',
    ],
  },
  {
    version: 'v1.6.1.14',
    date: '2026-12-24',
    changes: [
      'mini 暂停 / 返回按钮毛玻璃改为就近独立触发，重做按钮玻璃描边与高光；mini ↔ 主界面加入带回弹的非线性入场 / 退出动画',
      '二级菜单选中切换行高平滑让位，专辑 / 歌手 / 歌单详情封面异步解码，减轻切换选图时的顿挫感',
      'Agent 新增 mini 正在播放列表控制（`mini queue on / off / toggle`），status 增加 `mini_queue_open`，与 mini 歌词互斥',
    ],
  },
  {
    version: 'v1.6.1.13',
    date: '2026-12-24',
    changes: [
      'macOS 左上角交通灯圆角块缩小并居中对齐，左上 / 右下圆角、右上 / 左下直角，且仅在侧栏收起时包住左上角',
      '二级菜单名称文字与条目位移改为独立合成层，修复悬停切换封面时文字重栅格化带来的顿挫；推开布局改为连续累积间距',
    ],
  },
  {
    version: 'v1.6.1.12',
    date: '2026-12-24',
    changes: [
      'macOS 左上角交通灯遮罩扩大并贴合窗口左上角，圆角与界面圆角一致，遮住侧栏分割线',
      '二级菜单 Dock 式悬停与滚动更跟手：修复滚动刷新时放大状态被重置导致的跳动和卡顿，边缘整组平移改为连续计算',
    ],
  },
  {
    version: 'v1.6.1.11',
    date: '2026-12-24',
    changes: [
      'macOS 左上角三个交通灯按钮用圆角矩形框对称包住',
      '二级菜单选中项只略大于未选中项并在封面边缘加主色描边；鼠标悬停时按 Dock 式放大到 120px，未选中项保持紧凑小封面',
    ],
  },
  {
    version: 'v1.6.1.9',
    date: '2026-12-24',
    changes: [
      'mini 暂停与右上角返回按钮恢复毛玻璃：模糊封面改为后台预计算，鼠标移上去不再先黑后灰地闪一下',
      '视图切换、主界面与歌词切换、mini 模式切换去掉整页缩放 / 位移，缩短淡入淡出并提前预热正常界面，切换更跟手',
      'macOS 歌词界面收起侧栏左上角改为整高连通表面，取消顶部透明切口与圆角分割',
    ],
  },
  {
    version: 'v1.6.1.8',
    date: '2026-12-24',
    changes: [
      '搜索框不再保存或展示最近搜索，移除聚焦时的历史浮层并修复遮挡卡住；全局搜索同样不再保留历史',
      '「正在播放」悬停显示来源与播放模式，停留后提示右键跳转；右键可回到发起播放的界面并框住当前歌曲',
      '歌手 / 专辑 / 歌单二级菜单标记正在播放的实体，左键「正在播放」会切到对应实体并框住歌曲；名称改回封面下方，选中封面放大更明显',
    ],
  },
  {
    version: 'v1.6.1',
    date: '2026-12-23',
    changes: [
      '修复 mini 鼠标停在歌名区域时切歌 / 歌名更新后，完整歌名与歌手提示不再重新显示的问题；悬停截断检测会在指针仍停留时刷新',
      'mini 右键菜单重排：显示歌词置顶、返回主界面置底，分割线上固定 2 项（歌词、播放列表），线下 3 项（加入歌单、在访达中显示、返回主界面；Windows 保留最小化）',
      '移除 mini 悬停顶部的歌词图标，歌词开关统一收进右键菜单（顶部只保留返回正常模式按钮）',
    ],
  },
  {
    version: 'v1.6.0',
    date: '2026-12-23',
    changes: [
      'mini 模式开启歌词后不加毛玻璃底框，只加深底部过渡阴影并为三行白字叠加双层黑色阴影，亮色封面上也清晰可读；顶部歌名 / 歌手与完整标题提示保持原样',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_6: VersionEntry[] = [
  {
    version: 'v1.6.1.20',
    date: '2026-12-24',
    changes: [
      'Removed the six-dot drag handle button on playlist cards (dragging anywhere on a card still reorders playlists)',
      'Fixed the oversized gap between playlist covers and titles: the drag button was reserving layout space and pushing the text down by about 32px; restored a compact 10px spacing',
    ],
  },
  {
    version: 'v1.6.1.19',
    date: '2026-12-24',
    changes: [
      'Rebalanced the mini play and top-right return button glass: removed the white top-left highlight patch in favor of a low-opacity uniform glass tint with fine inner rim; tightened pre-blur masks to the button radius so no blurred halo spills outside the buttons',
      'Recorded the Song Management repair / features prompts as long-term maintenance content to be revised periodically alongside feature and default changes, like the Agent Skill',
    ],
  },
  {
    version: 'v1.6.1.18',
    date: '2026-12-24',
    changes: [
      'Fresh-install defaults updated: Gradient 1 theme, logo follows theme color on, close window to tray on; Flat 1 / Flat 2 themes are now controlled by individual hidden-feature switches inside Developer mode',
      'Added a Song Management card with a permanent Getting Started tab under Settings → General → Music Folders, offering one-click copy for the library repair prompt and the feature guide prompt',
      'Staged low-priority startup warmup now preloads mini / lyrics views plus the current song lyrics and mini glass assets to reduce first-open spinners; mini play and return buttons gained stronger glass highlights',
      'Fixed the track count overlapping the next row cover in narrow playlist grids',
    ],
  },
  {
    version: 'v1.6.1.17',
    date: '2026-12-24',
    changes: [
      'Agent can now like / unlike, hide / unhide and add the currently playing song to an existing playlist; deleting playlists and touching local song files directly remain forbidden',
      'Playlist reordering now picks up a floating card like a phone app: other cards glide out of the way, a “Drag to reorder” hint appears, and Esc cancels the drag',
    ],
  },
  {
    version: 'v1.6.1.16',
    date: '2026-12-24',
    changes: [
      'Playlists can now be reordered by dragging anywhere on a card, with edge auto-scroll and click suppression after dropping; the context menu also adds Move earlier / Move later',
    ],
  },
  {
    version: 'v1.6.1.15',
    date: '2026-12-24',
    changes: [
      'Aligned the collapsed macOS sidebar logo: equal 14px gap above it (to the traffic-light pill border) and on both sides; collapse / expand now scales the logo in place, keeps nav icons from jumping, staggers label fades, and fades the traffic-light pill smoothly',
    ],
  },
  {
    version: 'v1.6.1.14',
    date: '2026-12-24',
    changes: [
      'Reworked mini pause / return button glass blur to activate independently near each button with glass border and highlight; added bounce-eased non-linear animations between mini and main views',
      'Smoothly animate secondary rail row heights on selection and async-decode detail covers to reduce stutter when switching items',
      'Added Agent control for the mini now-playing queue (`mini queue on / off / toggle`) with `mini_queue_open` in status, mutually exclusive with mini lyrics',
    ],
  },
  {
    version: 'v1.6.1.13',
    date: '2026-12-24',
    changes: [
      'Shrunk and centered the macOS top-left traffic-light block; top-left and bottom-right corners are rounded while top-right and bottom-left stay square; shown only when the sidebar is collapsed',
      'Left rail hover labels and item shifts are smoother without text stutter; cover spacing now pushes neighbors continuously instead of jumping between anchors',
    ],
  },
  {
    version: 'v1.6.1.12',
    date: '2026-12-24',
    changes: [
      'Enlarged the macOS top-left traffic-light cover so it hugs the window corner with the same corner radius and hides the sidebar divider',
      'Made Dock-style hover and scrolling in the secondary rail responsive: fixed hover state resets on scroll re-renders and smoothed edge group shifting',
    ],
  },
  {
    version: 'v1.6.1.11',
    date: '2026-12-24',
    changes: [
      'Enclosed the three macOS traffic-light buttons in a floating capsule at the top-left corner',
      'The selected rail item is only slightly larger with a cover edge outline; hovering scales covers up to 120px with Dock-style motion while unselected items stay compact',
    ],
  },
  {
    version: 'v1.6.1.9',
    date: '2026-12-24',
    changes: [
      'Restored frosted glass on the mini pause and top-right back buttons; blur is now precomputed in the background so hovering no longer flashes black then grey',
      'Removed full-page scale / translate transitions for view, lyrics and mini mode switches, shortened fades, and pre-mounted the normal shell during window restore for snappier switching',
      'On macOS, the collapsed sidebar in the lyrics view now uses a seamless full-height surface, removing the top notch and rounded split at the top-left corner',
    ],
  },
  {
    version: 'v1.6.1.8',
    date: '2026-12-24',
    changes: [
      'Search boxes no longer save or show recent searches; the stuck history popover on focus is removed, and global search also keeps no history',
      'Hovering Now Playing shows the playback source and mode, then reveals a right-click hint; right-click jumps back to the source view and highlights the song',
      'Artist / album / playlist rails mark the playing entity, and left-clicking Now Playing switches to it and locates the song; labels return below covers with stronger active scaling',
    ],
  },
  {
    version: 'v1.6.1',
    date: '2026-12-23',
    changes: [
      'Fixed the mini full song-title/artist tooltip not reappearing after the track changes while the pointer stays on the title area; truncation is now re-checked while hovered',
      'Reordered the mini context menu: Show Lyrics on top and Back to Main View at the bottom, with two items above the divider (lyrics, playlist) and three below (Add to Playlist, Reveal in Finder, Back to Main View; Minimize is kept on Windows)',
      'Removed the lyrics icon from the mini hover header; lyrics are toggled from the context menu only, leaving just the exit button at the top',
    ],
  },
  {
    version: 'v1.6.0',
    date: '2026-12-23',
    changes: [
      'Mini player lyrics no longer use a frosted panel; a deeper bottom fade plus layered text shadows keep three white lyric lines readable over bright covers, while the top title/artist area stays unchanged',
    ],
  },
]
