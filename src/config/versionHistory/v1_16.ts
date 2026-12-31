import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_16: VersionEntry[] = [
  {
    version: 'v1.16.2',
    date: '2026-12-31',
    changes: [
      '主界面侧栏：一级导航保持单层平铺，收起态只保留喜欢、歌单、本地、歌手，展开态依次显示喜欢、歌单、本地、专辑、歌手、历史、隐藏；空白区右键可收起或展开，收起态提示位置修正，导航胶囊不再被裁切',
      '导航与按压反馈：侧栏导航、专辑卡与歌单卡补齐按压回弹；专辑与歌手拆分为独立入口，专辑详情点击歌手进入独立歌手视图并可返回来源专辑详情，再次点击已激活的专辑回到网格根视图',
      '视图切换：一级视图切换取消整页入场动画与透明度淡入，标题和列表文字全程固定原位；专辑二级详情保留入场动效',
      '封面与头像：缓存与加载逻辑统一为独立服务，减少重复加载与切换时的抖动',
    ],
  },
  {
    version: 'v1.16.1',
    date: '2026-12-30',
    changes: [
      'Windows 小窗液态玻璃：重做折射材质，强化玻璃按钮边缘通透与左上定向弧光；模式键图标改为纯白，喜欢键按主题色调整并补上喜欢动效与按键悬停/按压反馈',
      'Windows 小窗歌词与遮罩：去掉歌词文字的大半径投影黑块，补齐多档遮罩测试 HUD；设置「通用」新增临时「小窗遮罩测试」入口',
    ],
  },
  {
    version: 'v1.16.0',
    date: '2026-12-30',
    changes: [
      '歌词：标准版全屏歌词样式精简为 1 光场版、12 黑胶测试档、6（Apple 风格）；Pro 保留原有样式并新增 12 黑胶测试档，Agent 也可切换到 12',
      '歌词与封面动效：普通歌词页与全屏歌词、Aura 小窗与全屏歌词补齐封面连续转场，修复普通歌词页大封面飞行发糊；歌曲行悬停操作按钮加入淡入淡出，右键菜单退场后再打开歌单浮层，避免闪切',
      '曲库与封面：侧栏、专辑详情与歌单封面复用已缓存兜底图，过滤不支持格式占位歌曲的封面预热与回退，减少首次加载缺图',
      '设置页：快捷键入口移至「关于与帮助 → 使用指南」并精简为 8 条常用快捷键；「初次使用」两条提示词改为横向并排，「复制给 AI 修复」按钮更醒目；设置项控件统一靠右，播放页「高级」与通用页「高级维护」改为按钮',
      '测试版窗口标题使用「测<编号>-<序号>」便于区分多个测试实例（正式版标题不变）',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_16: VersionEntry[] = [
  {
    version: 'v1.16.2',
    date: '2026-12-31',
    changes: [
      'Main sidebar: the single-level rail keeps Liked, Playlists, Local and Artists when collapsed, and shows Liked, Playlists, Local, Albums, Artists, History and Hidden when expanded; right-clicking empty rail space collapses or expands it, collapsed tooltips are repositioned, and nav pills are no longer clipped',
      'Navigation and press feedback: sidebar nav items, album cards and playlist cards now have press-and-release rebound; Albums and Artists are separate entries, clicking an artist in album detail opens a standalone artist view with back navigation, and clicking the active Albums entry again returns to the grid root',
      'View switching: top-level view changes no longer play a full-page enter animation or opacity fade, keeping headings and list text fixed in place; album detail still keeps its entrance motion',
      'Covers and avatars: cache and loading logic is consolidated into standalone services to reduce duplicate loads and flicker during switches',
    ],
  },
  {
    version: 'v1.16.1',
    date: '2026-12-30',
    changes: [
      'Windows mini liquid glass: reworked the refraction material and improved glass button edge clarity with a directional top-left rim highlight; the mode icon is now pure white, the like button follows the accent color with a new like animation, and hover/press feedback is filled in',
      'Windows mini lyrics & scrims: removed the large-radius black shadow behind lyric text and added multi-level scrim test HUD controls; a temporary Mini Scrim Test card is available under Settings → General',
    ],
  },
  {
    version: 'v1.16.0',
    date: '2026-12-30',
    changes: [
      'Lyrics: the standard full-screen lyrics menu is streamlined to 1 (Light Field), 12 (Vinyl, test tier) and 6 (Apple style); Pro keeps its existing styles and adds 12 (Vinyl, test tier), which Agent can also switch to',
      'Lyrics & cover motion: continuous cover transitions now connect the standard lyrics page with full-screen lyrics and Aura mini with full-screen lyrics, and the blurry large-cover flight on the standard lyrics page is fixed; song-row hover actions fade in and out, and playlist pickers wait for context menus to exit before opening to avoid a brief overlay flash',
      'Library & covers: sidebar, album detail and playlist covers reuse cached fallback images, and cover warmup/fallback skips songs with unsupported placeholder formats so first loads show fewer missing covers',
      'Settings: keyboard shortcuts move to About & Help → Usage Guide with a trimmed list of 8 common shortcuts; the two first-use prompts now sit side by side, the "Copy for AI to fix" button stands out more, controls align to the right, and Advanced on Playback plus Advanced maintenance on General become buttons',
      'Test builds use the window title "测<编号>-<序号>" to tell multiple test instances apart (release builds keep the normal title)',
    ],
  },
]
