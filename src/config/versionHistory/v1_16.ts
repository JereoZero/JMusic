import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_16: VersionEntry[] = [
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
