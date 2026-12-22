import {
  X,
  Folder,
  Trash2,
  Info,
  RefreshCw,
  FileText,
  Copy,
  AlertCircle,
  CheckCircle,
  Edit2,
  Plus,
  Minus,
  Palette,
  Pipette,
  Github,
  ExternalLink,
  Download,
  Sparkles,
  Scaling,
  BookOpen,
  Save,
  Upload,
  Search,
  Monitor,
  Power,
  Volume2,
  Library,
  ShieldCheck,
  FolderOpen,
  Check,
  Bot,
  Languages,
} from 'lucide-react'
import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { colord } from 'colord'
import * as api from '../api/modules'
import { useLibraryStore } from '../stores/libraryStore'
import { confirmDialog } from '../stores/dialogStore'
import { useOperationLogStore, type OperationLog } from '../stores/operationLogStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { useUiStore, UI_SCALE_CONFIG, UI_SCALE_ORDER } from '../stores/uiStore'
import { usePlayerStore } from '../stores/playerStore'
import {
  getOnPrimary,
  hexToRgba,
  THEME_ORDER,
  THEMES,
  CUSTOM_THEME_ID,
  ADAPTIVE_THEME_ID,
  DEFAULT_THEME_ID,
  DEFAULT_CUSTOM_COLOR,
  type ThemeId,
} from '../config/themes'
import { useUpdateCheck, useScanProgress } from '../hooks'
import type { AppLog } from '../api/modules/types'
import { handleError } from '../utils/errorHandler'
import { APP_CONFIG } from '../config'
import { toast } from 'sonner'
import { copyTextToClipboard } from '../utils/clipboard'
import { buildAgentSkillText, AGENT_SKILL_TITLE } from '../config/agentSkill'
import { cn } from '../utils/cn'
import { SettingCard, SettingRow, TabButton } from '../components/settings'
import BackgroundSettingsCard from '../components/settings/BackgroundSettingsCard'
import Tooltip from '../components/Tooltip'
import ExpressiveProgress from '../components/ExpressiveProgress'
import { motion, AnimatePresence } from 'framer-motion'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import { MOD_KEY_LABEL } from '../utils/platform'

// 稳定的空数组引用，用于非 debug tab 时避免订阅 logs 触发重渲染
const EMPTY_LOGS: OperationLog[] = []

function formatBackupSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** 主题色块 hover 时的文字简介（色块本身不带文字标签） */
const THEME_HINTS: Record<ThemeId, string> = {
  blue: '蓝色 · 默认配色，清爽耐看',
  orange: '橙色 · 暖一点，长时间听不刺眼',
  neonGreen: '荧光绿 · 对比最强，晚上很跳',
}
const CUSTOM_THEME_HINT = '自定义 · 点一下在按钮旁弹出配色盘，颜色随你选'
const ADAPTIVE_THEME_HINT = '随专辑 · 主色跟着当前歌曲封面的主色变，没封面时回退蓝色'

/** 自定义主题色备选色板：按钮旁的取色浮层使用，避免系统原生取色面板出现在窗口左下角 */
const CUSTOM_COLOR_PRESETS: Array<{ value: string; name: string }> = [
  { value: '#8b5cf6', name: '紫罗兰' },
  { value: '#7c3aed', name: '深紫' },
  { value: '#a855f7', name: '亮紫' },
  { value: '#d946ef', name: '洋红' },
  { value: '#ec4899', name: '玫红' },
  { value: '#f472b6', name: '桃粉' },
  { value: '#f43f5e', name: '玫瑰红' },
  { value: '#ef4444', name: '正红' },
  { value: '#fb7185', name: '珊瑚' },
  { value: '#f97316', name: '暖橙' },
  { value: '#f59e0b', name: '琥珀' },
  { value: '#fbbf24', name: '明黄' },
  { value: '#84cc16', name: '青柠' },
  { value: '#22c55e', name: '翠绿' },
  { value: '#10b981', name: '薄荷绿' },
  { value: '#14b8a6', name: '青色' },
  { value: '#06b6d4', name: '天青' },
  { value: '#0ea5e9', name: '天蓝' },
  { value: '#3b82f6', name: '蓝色' },
  { value: '#6366f1', name: '靛蓝' },
  { value: '#2563eb', name: '宝蓝' },
  { value: '#64748b', name: '石板灰' },
  { value: '#78716c', name: '暖灰' },
  { value: '#e11d48', name: '绯红' },
]
const CUSTOM_PICKER_WIDTH = 264
const CUSTOM_PICKER_EST_HEIGHT = 252

/** 「介绍」页内容（模块级常量，避免每次渲染重建） */
interface GuideItem {
  title: string
  desc: string
}

const GUIDE_SECTIONS: { title: string; items: GuideItem[] }[] = [
  {
    title: '基础使用',
    items: [
      {
        title: '把歌放进来',
        desc: '在「通用 → 音乐文件夹」选择主文件夹，可再添加多个副文件夹；点「重新扫描」把歌曲读入曲库。',
      },
      {
        title: '播放与搜索',
        desc: `单击列表里的歌曲即可播放；空格播放 / 暂停，${MOD_KEY_LABEL} ← / ${MOD_KEY_LABEL} → 切歌，← → 快退 / 快进 5 秒，↑ ↓ 调音量。各列表搜索框支持中文、英文与拼音全拼 / 首字母匹配。`,
      },
      {
        title: '喜欢 / 隐藏',
        desc: '行内的爱心收藏到「我喜欢」，眼睛图标把歌曲隐藏；隐藏的歌曲会从曲库各处过滤，可在「已隐藏」里随时取消隐藏。',
      },
      {
        title: '歌单与批量操作',
        desc: '「歌单」里可新建歌单，并通过行内加号或右键菜单添加歌曲；列表左上角「多选」支持批量喜欢、隐藏、加入歌单与播放队列。',
      },
      {
        title: '专辑与歌手',
        desc: '「专辑」页可在歌手 / 专辑浏览方式间切换，点封面进入详情；详情里点歌手名、专辑名可直接跳转，歌手详情的专辑数量可点击查看该歌手的全部专辑。',
      },
      {
        title: '歌词',
        desc: '点底栏左侧封面或歌曲信息区进入歌词页，点歌词行可跳转，Esc 返回；提供三套歌词样式、字号调节与偏移微调。',
      },
      {
        title: 'mini 模式',
        desc: '点左上角 Logo 收成悬浮专辑图并显示三行歌词，窗口最大 800×800；双击封面或点右上角按钮回到主界面。',
      },
    ],
  },
  {
    title: '特色功能',
    items: [
      {
        title: 'AI 控制',
        desc: '在「Agent」页开启本机 Agent 控制并复制 Skill 给 AI，AI 可通过随软件提供的 jlocal-cli 播放 / 搜索、切歌、调音量、切换界面、控制播放队列与 mini / 歌词，应用未启动时可自动唤起。所有操作都在代码层白名单内，不开放删除、写入、修改设置、文件或系统命令。',
      },
      {
        title: '主题色随专辑变',
        desc: '主题色选「随专辑」后，主色跟着当前歌曲封面的主色走，切歌自动换色；没有封面时回退蓝色。',
      },
      {
        title: '数据存在音乐文件夹里',
        desc: '设置、歌单、喜欢都写在音乐文件夹下的 .jlocal 目录里，软件更新或重装后照样读得到。',
      },
      {
        title: '曲库备份与迁移',
        desc: '设置 → 曲库维护可导出 / 恢复歌单、喜欢、隐藏、播放次数与历史；跨 Windows / macOS 恢复时支持预览并重新关联音乐文件夹位置；支持缺失歌曲重定位与自动监听音乐文件夹。',
      },
      {
        title: '播放增强与系统集成',
        desc: '支持无缝播放（Gapless）、ReplayGain 响度对齐与音频输出设备切换；支持系统媒体键 / 正在播放、托盘菜单、开机自启与音频文件关联。',
      },
      {
        title: '加密格式直接播',
        desc: '网易云 NCM 不用先转换，内置解密后直接播放并正常读取封面与标签。',
      },
    ],
  },
]

/** 版本历史数据（模块级常量，避免每次渲染重建 JSX） */
interface VersionEntry {
  version: string
  date: string
  changes: string[]
}

interface BriefVersionEntry {
  version: string
  description: string
}

// 发布约定：每次版本更新必须在此数组顶部追加/更新本版本条目，
// 同步写入用户可见的更新内容；pre-push 钩子会校验当前版本条目是否存在。
const VERSION_HISTORY: VersionEntry[] = [
  {
    version: 'v1.4.1',
    date: '2026-12-22',
    changes: [
      '侧栏展开态 Logo 与导航图标改为居中对齐（不是仅左缘对齐），文字起点保持不变',
      '主界面底栏与各全屏歌词样式的播放 / 暂停三角统一为白色，不再出现黑色三角',
      '歌词样式 3 切歌过渡提速：去掉全屏模糊封面、强模糊焦散与色带，光球 / 水珠关闭背景模糊，改为轻量静态柔光',
      '歌词样式 4 白色叠字改为「白 + 主题色偏移 + 近黑偏移」两层，提升笔画辨识度',
      '背景设置拆成两行：渐变保留 3 档（新增比原渐变 1 深很多的最深档），封面保留原 4 / 5 并新增两档更亮模糊，旧档位自动迁移',
      '渐变模式的主题色按钮提亮并去掉实色按钮上的背景模糊，亮度与默认模式一致；设置页背景卡片灰字提亮',
      'macOS 系统全屏后双击顶栏可正常退出全屏（补齐窗口 fullscreen 写入权限）；Windows 端本轮暂缓',
    ],
  },
  {
    version: 'v1.4.0',
    date: '2026-12-22',
    changes: [
      '背景设置扩展为 11 档：5 档专辑色渐变 + 5 档放大模糊封面；渐变 1 进一步压黑，最亮档仍比旧渐变 2 略暗，封面 1 的模糊更明显，方便逐档对比挑选',
      '全局灰色文字提亮：常规模式与整屏主题模式都提高次要文字亮度，并按背景明暗分档；无专辑封面时回退主题色 1 的 Logo 蓝；蓝色主题对齐 Logo 蓝、荧光绿略微压暗；渐变模式下主题色按钮保持实色亮度',
      '侧栏展开态图标左缘与 Logo 对齐、文字左缘与 JLocal 字标对齐；Windows 展开态从「我喜欢」开始整体下移，在 Logo 与导航之间留出呼吸空间',
      '歌词样式 4：背景去掉细纹 / 点阵与右上糊团，加入清晰三角与竖条；当前句按内容折叠成 1–3 行并放大占满舞台，白色字形配彩色偏移层区分笔画；播放 / 暂停图标改白色；重做无外边框底栏与更大的播放键',
      '歌词样式 3：当前句下方补足后续歌词行；进度条时间提亮、终点圆点改白；右上退出按钮、右下样式切换点与面板圆角留出间距；各全屏歌词样式调整右侧内边距避让控件',
      '全屏歌词切歌：旧歌词先淡出再延迟换新并缓慢淡入，滚动改为更慢的无回弹曲线，切歌后的歌词切换更平滑；各样式当前句入场动画同步放缓',
    ],
  },
  {
    version: 'v1.3.5',
    date: '2026-12-22',
    changes: [
      'Agent Skill 与 CLI 明确界面命名边界：普通歌词页叫「歌词界面」，覆盖全窗口、分样式 1–4 的沉浸层叫「全屏歌词界面」，不再混用',
      '修复歌词样式 3 在部分高饱和专辑配色下歌词饱和度异常、刺眼的问题，统一压低辅助色饱和度并向白色过渡',
      '背景设置升级为整屏背景主题：主界面、侧栏、底栏、歌词界面一起生效；渐变改为左上到右下的整体对角渐变，暗部按档位逐步收向左上角',
      '渐变档位加入轻量液态玻璃质感：设置卡片、搜索框、播放全部按钮、侧栏选中项与底栏改为半透明表面与柔和高光',
    ],
  },
  {
    version: 'v1.3.4',
    date: '2026-12-22',
    changes: [
      '空白区域右键提示词池扩充到 60 条，加入新一批调侃与用法提示；每次右键仍在原位置随机替换，停留约 2.3 秒',
      '沉浸歌词右键的歌词偏移改为竖向「提前 / 归零 / 延后」，提前按钮在上；偏移按当前歌曲单独记忆，不再影响其他歌',
      'mini 模式的「正在播放」列表移到专辑方块外下方，展开时窗口自动向下增高，贴底时整体上移；关闭列表仍保持正方形',
      '在有右键菜单的区域（歌曲、侧栏、专辑 / 歌单卡片、底栏、歌词区、mini 专辑框等）悬停片刻，鼠标旁会提示「试一下右键」',
      '本地音乐页新增「播放全部」按钮（默认随机起点，也支持从头播放）',
      '设置 → 通用新增「背景设置」：默认 + 3 档专辑色渐变 + 3 档放大模糊专辑封面，可逐档切换对比，后续保留常用档位',
      '设置 → Agent 一键复制的 Skill 补充回复要求：调用时只讲可感知结果，不复述布尔值 / JSON / 状态快照等系统信息',
    ],
  },
  {
    version: 'v1.3.3',
    date: '2026-12-22',
    changes: [
      'Windows 展开 / 折叠侧栏的 Logo 向下调整，与窗口左上圆角及左右内边距更协调',
      '设置 → 通用新增「英语模式」占位按钮（暂未开放），在按钮附近停留片刻提示「这么装 你也要学English？」',
      '优化专辑与多歌手筛选：专辑搜索与歌手筛选覆盖合作曲目的参与歌手，漏填 album_artist 的合作曲仍归并回所属专辑',
      '沉浸歌词的样式切换点移到右下角竖向排列；沉浸歌词右键菜单第一项改为「返回常规界面」',
      '样式 3 去掉底部提示条并扩大歌词舞台，只保留当前句前后各 1 句；新增更狂野的平面样式 4（超大当前句、更少上下文行、更大的播放按钮）',
    ],
  },
  {
    version: 'v1.3.2',
    date: '2026-12-22',
    changes: [
      'macOS 全屏顶栏空白处的提示改为「双击退出全屏」，双击效果与 Esc 退出全屏一致',
      '沉浸歌词样式 2 去掉顶部信息条与底部提示条，把空间留给歌词；底部控制条放大，播放暂停与专辑封面改为平面化样式，进度条只保留一条细线',
      '三套沉浸歌词的样式切换按钮与退出按钮统一固定在右上角同一位置，切换 1 / 2 / 3 时不再跳位',
      '样式 2 尚未开始播放歌词时的初始同屏歌词行数由 5 行增加到 12 行，并自动居中显示',
      '空白区域右键提示改为「JlocalMusic 就想简单听个歌怎么了？」，扩充为随机调侃 / 用法提示词池；每次右键在同一位置随机替换，停留时长增加约 0.5 秒',
    ],
  },
  {
    version: 'v1.3.1',
    date: '2026-12-22',
    changes: [
      'mini 模式独立记住窗口尺寸、窗口位置、歌词开关与「正在播放」列表开关；退出 mini 先把主界面移回原位再放大，不再被 mini 停靠位置牵制',
      'mini 右键改为系统原生菜单，可突破 mini 窗口范围；新增底部「正在播放」列表，点击歌曲即可切歌',
      '三套沉浸歌词调整：样式 1 去掉上下装饰文字与左侧竖条，黑胶暂停时带非线性动画滑出；样式 2 增加动态氛围背景；样式 3 去掉与系统按钮冲突的顶部栏',
      'Windows 主界面顶栏整体上移，右上角最小化 / 最大化 / 关闭改为方块按钮并上移对齐',
      '歌单、歌手、专辑卡片右键新增「播放整个」「添加到播放列表」；歌手和专辑还支持「加入歌单」与「隐藏全部歌曲」（按单曲隐藏逻辑批量处理，可逐首恢复）',
    ],
  },
  {
    version: 'v1.3.0',
    date: '2026-12-22',
    changes: [
      '修复切歌时底栏左下角与 mini 界面专辑封面过渡中间闪出「无专辑图」占位图标：新封面加载完成前保留上一张，封面到达后淡入切换；确认新歌无封面时才显示占位图',
      'mini 模式窗口最大尺寸由 1000×1000 调整为 800×800，拖拽缩放与记住的窗口边长上限同步收紧',
      'macOS 全屏时，鼠标移到顶部边栏空白处显示「退出全屏」，双击即可退出全屏',
    ],
  },
  {
    version: 'v1.2.5',
    date: '2026-12-22',
    changes: [
      '修复 Mac 端专辑识别：按专辑歌手聚合合作歌曲，并合并版本后缀与标点差异，不再把合作曲拆成独立专辑',
      '优化「本地 / 我喜欢」列表：点击侧栏回到列表顶部，不再自动定位到当前播放歌曲',
      '多选批量工具栏改为两行，与表头图标列上下对齐：加入队列 / 歌单、喜欢 / 取消喜欢、隐藏 / 恢复',
      '多选右键菜单补充独立的 喜欢 / 取消喜欢 / 隐藏 / 恢复 选项',
    ],
  },
  {
    version: 'v1.2.4',
    date: '2026-12-22',
    changes: [
      '底栏左下角封面 / 歌曲信息右键改为与列表一致的歌曲菜单（加入歌单、喜欢 / 取消喜欢、隐藏 / 取消隐藏等），不再弹出系统原生菜单',
      '设置页去掉右上角关闭 X，标签顺序调整为 通用 / Agent / 介绍 / 日志 / 调试',
      '优化 Windows 2K 屏小字号中文加粗显示：播放全部、侧栏选中项、底栏歌名等改用更适合小字号的字重，不再发虚',
    ],
  },
  {
    version: 'v1.2.3',
    date: '2026-12-22',
    changes: [
      '歌手专辑筛选标签更紧凑：缩小「歌手：xxx」胶囊高度、字号与关闭按钮，并收掉筛选栏上下多余留白，滚动时顶部裁切线不再压得太低',
      '修复多歌手识别：支持不带空格 / 全角斜杠分隔的合作歌手（如 Taylor Swift/Bon Iver、薛之谦/刘惜君），同时保留 AC/DC 等斜杠缩写乐队名',
      'Windows 去掉系统标题栏，改为界面右上角自绘的最小化 / 最大化 / 关闭按钮；歌词普通页移除「关闭歌词」X（点其它界面或按 Esc 即可离开）；mini 仅保留封面，右键改为歌曲菜单（加入歌单、喜欢 / 取消喜欢、隐藏 / 取消隐藏等），并把「最小化」放进右键菜单',
      '精简「介绍」页内容，并补充 AI 控制能力与权限边界说明',
    ],
  },
  {
    version: 'v1.2.2',
    date: '2026-12-22',
    changes: [
      '歌手详情「N 张专辑」统计胶囊可点击：进入专辑界面并筛选该歌手的专辑（含合唱专辑），顶部显示「歌手：xxx」筛选标签，可一键清除；切换浏览方式或跨视图进入时自动清除筛选',
      '完善 Windows 安装后图标缓存刷新：安装钩子追加刷新安装目录与开始菜单目录，避免安装目录里的 jlocal.exe 文件图标显示为空白',
    ],
  },
  {
    version: 'v1.2.1',
    date: '2026-12-21',
    changes: [
      '取消界面内歌曲拖动功能：移除歌曲列表行拖动、拖到侧栏歌单 / 队列按钮、底部队列按钮投放、队列面板拖入与拖动排序，以及对应提示文案；仍可通过右键菜单与「加入歌单 / 加入队列」按钮添加歌曲，队列移除、清空与保留当前等操作保留',
      '修复 Windows 应用图标圆角：统一为应用图标 PNG / ICO / ICNS 的全部尺寸补上 20% 圆角透明边角，避免窗口 / 任务栏 / 安装包使用方形图标',
      '修复 Windows 桌面快捷方式旧方形图标缓存：安装 / 升级后通过 NSIS 钩子调用 SHChangeNotify 刷新 jlocal.exe 与快捷方式图标缓存',
      '`jlocal-cli` 自动注册到用户 PATH（macOS / Linux 软链接，Windows 用户环境变量），应用启动时自动同步；新增 `get_agent_cli_info` 只读查询与设置页 CLI 路径卡片',
      'Agent Skill 直接写入 `jlocal-cli` 完整路径，全部命令示例使用完整路径（含空格自动加引号），首次调用无需再查找可执行文件',
      '优化 Windows 2K 屏幕字体显示：入场动画结束后释放长期合成层，恢复 WebView2 ClearType 亚像素抗锯齿，并开启字偶距与可读性渲染，中英文在 125% 缩放下更清晰锐利',
    ],
  },
  {
    version: 'v1.2.0',
    date: '2026-12-21',
    changes: [
      '新增 Agent 自动唤起应用：JlocalMusic 未启动时，直接执行白名单命令（如 `jlocal-cli play artist 王嘉尔`）会先打开应用、等待界面与曲库加载就绪后自动重试执行；新增 `jlocal-cli app open` 仅打开 / 唤起软件',
      'Agent 界面导航补全：`view` 支持 `hidden`（已隐藏）与 `settings`（仅进入设置界面展示，不可修改设置），新增 `playlists open <歌单ID或名称>` 像点击歌单卡片一样进入并停留在歌单详情（`liked` 进入喜欢界面）；`view albums` / `view artists` 对应顶部「专辑 / 歌手」切换，`artists open` / `albums open` 对应点击歌手名 / 专辑名，全部直接设置界面状态而非模拟鼠标',
      '修复 Agent Skill 与设置页说明，明确应用未启动时直接发命令即可自动唤起、界面切换等同点击并停留、禁止用系统脚本模拟点击；CLI 帮助与白名单同步更新',
      '新增 Agent 主界面操作接口：`sidebar collapse|expand|toggle`（收起 / 展开侧栏）、`queue open|close|toggle`（开关播放队列面板，不改队列内容）、`volume mute|unmute|toggle`（静音切换）、`locate`（定位正在播放）；status 增加 `is_muted`、`ui.sidebar_collapsed`、`ui.queue_open`，仍全部由代码层白名单限制，不涉及写入或设置修改',
      '版本号升级至 v1.2.0',
    ],
  },
  {
    version: 'v1.1.0',
    date: '2026-12-21',
    changes: [
      '修复 Windows 点击界面（歌手 / 正在播放 / 已隐藏等）连续弹出一堆终端窗口后消失的问题：curl、ffmpeg / ffprobe、cmd 等子进程统一加 CREATE_NO_WINDOW 隐藏控制台窗口',
      '全局表面色跟随专辑色：新增专辑色表面主题同步，--surface-0 到 --surface-3 与弹窗遮罩 --scrim / --scrim-soft 由底栏同源专辑色推导并 320ms 平滑过渡；设置页分段器、卡片、菜单、对话框与已隐藏页说明条不再使用固定黑灰',
      '侧栏收起态 Logo 放大到 48px（与底栏专辑封面同大小）；侧栏空白区悬停提示改为「右键切换侧栏状态」',
      '设置页新增「Agent」标签页并接入本机白名单控制：提供「允许本机 Agent 控制」开关、权限边界标签、Skill 预览与一键复制，配套 jlocal-cli 命令行工具；开放只读查询 / 基础播放 / 音量 / 进度 / 播放模式 / 歌词1、2、3 / mini 模式，其他删除、写入、文件与代码访问在 Rust 与前端代码层双重拒绝',
      'mini 模式窗口最大 1000×1000：调整尺寸、记住上次边长都会钳制到上限；mini 不支持系统全屏，Windows 上点击全屏 / 最大化会自动切回主界面并先退出全屏 / 最大化再恢复窗口；修复 Windows 双击封面无法返回主模式（拖动改为移动超过 6px 才调用系统拖动，避免吞掉双击）',
      '移除歌曲右键菜单的「复制歌名 - 歌手」「复制文件路径」和歌单右键菜单的「导出为 M3U…」（歌单详情工具栏导出仍保留）；列表点击「加入歌单」浮层更贴近按钮，上下空间不足时限制浮层高度而不是甩到视口边缘',
      '侧栏所有导航 / 底部按钮共用同一套收起过渡（统一高度、宽度与文字收放），图标悬停增加放大与柔和光环反馈；侧栏收起时底栏左侧专辑封面平滑滑动；底栏封面与右侧歌词信息区增加更明显的悬停底色与歌词图标反馈',
      '专辑 / 歌手详情顶栏「正在播放」改为与其他界面一致的大号按钮，并移动到搜索框左侧',
      '修复 Agent 无法播放「我喜欢」：歌单列表新增内置歌单 liked（我喜欢），支持查询与播放并过滤隐藏歌曲；Agent Skill 与 jlocal-cli 帮助同步说明；收起侧栏的激活按钮恢复整块主题色，收起态 Logo 缩小到 40px 并修正圆角与上下留白',
      '支持 Agent 控制 mini 歌词：`mini lyrics on / off` 打开或关闭 mini 专辑底部三行歌词（on 会自动进入 mini），mini 中 `lyrics open / close` 作用于 mini 歌词且不退出 mini，`lyrics style` 仍打开全屏歌词；status 增加 `mini_lyrics_open` 字段，Agent Skill 与 jlocal-cli 帮助同步更新',
      '歌词2（全屏平面歌词）上下文扩展到前 3 句 + 后 5 句、当前句锚点下移到中部偏上 42% 并加大与下方歌词的间距，填充下半屏空白；mini 窗口进入时通过系统层 setMaxSize 同步封顶 1000×1000，退出时取消限制（需完全退出旧进程后重开生效）',
      '移除歌单内歌曲拖拽排序与「拖动歌曲可调整顺序」提示（保留拖到歌单 / 队列按钮添加）；歌单详情顶栏改为与其他界面一致（搜索框右侧不再放图标按钮），导出 / 重命名 / 删除移动到歌单信息头播放按钮旁',
      '修复底部「加入歌单」浮层跑到视口顶部：定位边界钳制改用实际渲染高度而不是最大可用高度；底栏左下角专辑封面悬停不再显示麦克风图标，右侧歌曲信息区保留歌词入口',
      'Agent 新增界面与歌手 / 专辑能力：`view liked|history|local|albums|artists|playlists` 切换基础界面，`artists list/show/open`、`albums list/show/open` 查询与进入详情，`play artist <歌手>` / `play album <专辑> [--artist 歌手]` 进入对应详情并播放全部可见歌曲并停留在详情页；status 增加 `current_view`，Agent Skill 与 jlocal-cli 帮助同步更新',
      '版本号升级至 v1.1.0，后续开发沿 1.1 版本线继续',
    ],
  },
  {
    version: 'v1.0.2',
    date: '2026-12-21',
    changes: [
      '专辑详情中的歌手名可点击进入对应歌手详情；歌单详情页的专辑封面可点击直接播放整张歌单',
      '所有「播放全部」按钮（专辑、歌手、歌单、我喜欢）及详情页封面点击统一改为随机选一首作为起点，队列仍保留当前排序的全部歌曲',
      '修复在专辑 / 歌手页上下滚动多次后卡片封面消失、需要重新打开才显示的问题：缓存淘汰时已挂载卡片保留当前封面，不因 LRU 淘汰掉回占位图',
      '进入 / 退出 mini 模式改为等窗口尺寸真正生效后再挂载对应界面，配合 560ms 弹簧惯性入场与预热懒加载 chunk，消除超大专辑图闪烁和放大掉帧',
      '修复歌词界面（样式1 / 样式2 / 样式3）切歌闪烁：封面与专辑色加载中保留上一张，520ms 平滑过渡到新颜色，新旧封面 460ms 淡入',
      '修复手动滚动歌词时「回到当前播放」按钮错位并被裁切的问题',
      '设置页自定义主题色改为在按钮旁弹出内置配色盘（24 个备选色块 + 十六进制输入），不再弹出跑到窗口左下角的系统取色面板',
      '1.0.2 追加：侧栏导航与底部按钮之间的空白区域悬停时显示「右键切换菜单栏状态」提示，收起 / 展开状态均可用',
      '1.0.2 追加：底栏左下角拆成独立可点击的封面与歌曲信息两块，封面保留缩放 / 脉冲互动，右侧信息点击进入歌词',
      '1.0.2 追加：添加到歌单浮层、正在播放按钮、顶部与详情页搜索框统一参考底栏专辑色深度；歌词右键字号菜单改为平面纯色，不再使用玻璃效果',
      '1.0.2 追加：文件级右键菜单新增在访达 / 资源管理器中显示、歌曲属性（格式 / 码率 / 路径）、复制歌名-歌手与复制路径；拖放导入歌曲时若不在主目录会自动把所在文件夹添加为副文件夹',
      '1.0.2 追加：歌曲可拖到歌单 / 播放队列 / 下一首播放；歌单支持拖拽排序、复制、M3U 导入导出；移除歌曲、隐藏歌曲、清空队列（含清空接下来 / 仅保留当前）均支持撤销，队列支持筛选',
      '1.0.2 追加：歌曲列表支持方向键 / Home / End / PageUp / PageDown / Shift 扩选 / Enter 播放 / Cmd(Ctrl)+A / Shift+F10 右键菜单；「播放全部」拆分按钮支持 Shift 点击或菜单从头按顺序播放',
      '1.0.2 追加：搜索框支持一键清空与最近搜索；新增 Cmd(Ctrl)+K 全局搜索面板（歌曲 / 专辑 / 歌手 / 歌单）；侧栏新增可见折叠按钮、Ctrl+1–6 切视图、Cmd+, 设置、Cmd+L 歌词、Cmd+Shift+M mini、Alt+←/→ 与鼠标侧键返回前进历史',
      '1.0.2 追加：歌曲 / 歌单 / 歌手右键菜单底色跟随底边栏专辑色（切歌平滑过渡）',
      '1.0.2 追加：Windows 应用图标各尺寸增加圆角透明边角',
      '1.0.2 追加：样式2 改为全屏平面歌词——去掉左侧封面 / 信息栏、歌词上下边框栏与 NOW SINGING，当前歌词居中并按字数自适应放大（逐字轻微大小变化），只保留上一句 + 后两句并弱化，底部播放条保留但弱化；样式3 当前歌词背后的高光框加圆角',
    ],
  },
  {
    version: 'v1.0.1',
    date: '2026-12-21',
    changes: [
      '歌手界面支持右键更换头像封面：右键歌手卡片或歌手详情头像 →「更换歌手头像封面…」，按该歌手的专辑列表选择封面（同一专辑只显示一项，当前选中带高亮），支持恢复默认头像',
      '自定义歌手封面保存在数据库新增的 artist_covers 表（随歌曲删除自动清理），歌手卡片与歌手详情统一用所选专辑封面替换在线头像；所选歌曲失效时自动回退在线歌手图 / 默认专辑封面',
      '点击底栏左下整块歌曲信息区域（封面、歌名、歌手、当前歌词任意位置）都会进入歌词页',
      '进入 mini 前自动退出系统全屏 / 最大化并等待窗口尺寸稳定，修复全屏切 mini 显示异常',
      '歌词右键字号 / 偏移浮层改为跟随专辑 dock 配色的液态玻璃材质',
      '稳定性加固：无音频设备时静默启动并懒重连播放后端、运行日志 5MB 轮转、更新检查 12s 超时、歌手头像缓存上限 200',
      '三套放大歌词液态玻璃重调为高通透清玻璃质感（去厚白渐变底与整圈彩虹描边，改高饱和模糊 + 镜面亮边 + 细阴影，压低光斑 / 水滴 / 焦散 / 彩带 / 噪点），风格切换按钮悬停提示精简为「样式1 / 样式2 / 样式3」',
      '点击专辑封面播放 / 暂停加入弹性回弹动画：三套歌词样式暂停时封面缩放倾斜并降饱和压暗，恢复播放带回弹；原版黑胶同步停止旋转',
      '左侧栏右键可在完整侧栏与仅 Logo + 图标圆球窄栏之间切换（状态持久化），文字淡出、按钮变圆球并保留 Tooltip；侧栏切换视图支持空闲 / 悬停预加载与方向感知的淡入滑入过渡',
      '专辑详情页的歌手名改为可点击按钮（多位歌手分别可点），点击直接进入对应歌手详情页',
      '歌单详情页的专辑封面可点击：点击等同「播放全部」，以随机起点播放整张歌单（加载中 / 空歌单禁用）',
      '进入 mini 模式等窗口真正缩成正方形后再挂载 mini 界面（预热懒加载 chunk、并行下发窗口约束），消除先出现超大专辑图再卡一下切 mini 的问题',
      '退出 mini 模式等窗口恢复原尺寸后再渲染并播放弹性入场动画：560ms 弹簧曲线（非线性过冲回弹）、退场与 mini 进场改为惯性缩放，过渡帧保持不透明底色并加 900ms 动画兜底',
      '修复歌词界面切歌闪烁：新歌封面 / 取色加载中保留上一张封面与旧专辑色，不再闪空白或闪回默认黑；三套歌词界面（样式1 / 样式2 / 样式3）底色、强调色、渐变与光晕在 520ms 内平滑过渡到新专辑色',
      '歌词封面切歌时新旧封面 460ms 淡入过渡（CrossfadeImage），不再硬切',
      '修复手动滚动歌词时「回到当前播放」按钮错位并被裁切：去掉覆盖 absolute 定位的 m3-state 类，按钮稳定悬浮在歌词区右下角并位于字号控制组左侧',
      '设置页自定义主题色改为按钮旁弹出内置配色盘（24 个备选色块 + 十六进制输入），不再唤起会跑到窗口左下角的系统原生取色面板；点外部 / Esc / 滚动自动关闭',
      '版本号迭代至 v1.0.1（package.json / tauri.conf.json / Cargo.toml / src/config）',
    ],
  },
  {
    version: 'v1.0.0',
    date: '2026-12-21',
    changes: [
      '正式版 1.0.0：三套放大歌词播放键与播放条整体提亮（播放按钮提亮一档并加白色高光 / 亮边 / 专辑色光晕，上一首下一首图标与 dock 底色同步提亮）',
      '修复原版 / Win 版当前歌词边框被裁切：原版沉浸歌词行左右留出 px-7 内边距（当前胶囊 scale 放大不再溢出视口），Win 版当前行改为 px-6 py-5（玻璃托片外扩完整可见）',
      '放大歌词点击左下角专辑小图切回普通歌词页（原版与 Win / 液态特效底部播放条左侧小封面改为可点按钮，点击等同退出全屏；大封面点击仍为播放 / 暂停）',
      '放大歌词快捷操作去掉「下一首播放」按钮（保留喜欢 / 隐藏 / 加入歌单）',
      '「添加到歌单」浮层更平面：图块改为扁平圆角底色，歌单行自动显示歌单页使用的专辑封面（含自定义封面）',
      '歌单卡片右键新增「切换歌单封面…」：通过弹窗选歌单内一首歌作为封面（专辑封面 + 标题 + 歌手，当前封面勾选），支持恢复默认封面；数据库新增 playlists.cover_song_path 迁移与 set_playlist_cover 命令，移出封面曲目自动回退首曲封面',
      '版本号迭代至 v1.0.0（package.json / tauri.conf.json / Cargo.toml / src/config）',
    ],
  },
  {
    version: 'v0.15.1',
    date: '2026-12-20',
    changes: [
      '开发迭代 0.15.1.1：移除歌曲列表的「更多排序」快捷栏及最近添加 / 最近播放 / 专辑曲序入口与旧持久化逻辑，排序统一收口到表头',
      '修复最右侧时长图标点击不排序：本地音乐 / 我喜欢 / 隐藏 / 播放历史 / 歌单详情 / 专辑 & 歌手详情全部接入时长排序状态',
      '歌手头像优先使用按歌手名匹配的网易云音乐公开歌手图（300×300 JPEG），歌手卡片与歌手详情圆形头像同步生效；前端限制头像并发请求（最多 4 个）并按歌手名去重缓存',
      '在线歌手图未匹配 / 离线 / 未知歌手时回退到之前的专辑封面（专辑封面也没有时显示主题色占位图标），不再一律复用专辑封面',
      '开发迭代 0.15.1.2：头像缓存迁到主音乐文件夹 .jlocal/artist_avatars/，与 music.db 同目录、随曲库备份迁移；旧版应用数据目录缓存首次读取时自动复制',
      '开发迭代 0.15.1.3：在线歌手图优先，缺图回退专辑封面；版本号更新至 v0.15.1，后续未获指示的开发迭代按 0.15.1.1、0.15.1.2、0.15.1.3 记录，不擅自提升主版本',
      '开发迭代 0.15.1.4：放大歌词（原版 / Win 版）视觉重构：移除细网格、点阵与斜切玻璃带等杂乱装饰，强化专辑色柔光、毛玻璃信息卡与底栏、当前行高亮胶囊与歌词进度线；矮窗口控制组移到左下，窗口缩放后自动重新居中当前行',
      '开发迭代 0.15.1.5：操作逻辑联通与体验修复：队列快照与来源上下文重启恢复、空队列优先播放、全局隐藏口径（含歌单数量与详情过滤）、队列面板虚拟滚动 / 自动定位 / 拖拽排序 / Esc 关闭、全局 Esc 分层栈、Space 热键不再与按钮原生触发叠加、Cmd+F 无搜索框时提示、专辑 / 歌手 / 歌单详情页内搜索、沉浸歌词喜欢 / 隐藏 / 加入歌单 / 下一首播放快捷操作、加入歌单按实际新增数反馈与播放语义提示',
      '开发迭代 0.15.1.6：随机热播图标改为单一火苗（不再叠加随机箭头）、滚动歌词时的「回到当前播放」按钮避让右下角控制组并被抬到遮罩之上、mini 窗口记住上次调整后的尺寸（下次进入不再回到 320）',
      '开发迭代 0.15.1.7：放大歌词改版：风格切换改为右上角小圆点（原版 / Win 版，后续格式可继续加点），原版保留黑胶舞台与毛玻璃，Win 版重做为纯平面设计（实色专辑底、平涂色块、直角封面、扁平控件），Win 版仅当前播放行超大显示并带专辑色回声与扫光效果',
      '开发迭代 0.15.1.8：平面歌词背景改为由专辑封面主色派生的非纯黑专辑色板（歌词舞台 / 顶底栏 / 播放条 / 左侧封面区统一专辑色）；右上角新增第三个圆点与第三套「平面特效」歌词界面：左对齐序号歌词、当前行双回声描边 + 扫光 + 三段式下划线，背景半调网点、滑移平涂色带与慢转轨道',
      '开发迭代 0.15.1.9：mini 模式关闭系统原生边缘缩放，改为四周 8 个透明热区实时正方形等比缩放（不先拉成长方形），西/北方向拖动保持对边固定，最小 240，松手记住边长下次进入沿用',
      '开发迭代 0.15.1.10：三套放大歌词（原版 / Win 版 / 液态特效）统一重设计为液态玻璃风格：模糊封面 + 专辑色环境光、液体光斑 / 焦散 / 棱彩玻璃带 / 玻璃水滴与折射棱镜环，玻璃面板与胶囊控件、专辑同源棱彩副色、液态铬面扫光与色散回声；三套内部值与切换 / 字号 / 快捷键 / 持久化逻辑保持不变',
      '开发迭代 0.15.1.11：新版本检测改为 Releases + Tags 多源取最高版本（支持预发布与只打 tag 的版本），App 启动自动检查、侧栏设置红点与 toast 提示，关于页展示更新说明与前往下载；新增升级前自动数据库快照（VACUUM INTO + 完整性校验，保留最近 8 份）、迁移失败隔离故障库并恢复最新备份，设置页新增「更新与数据保护」卡片支持立即备份与打开备份目录（仅检测不自动更新）',
    ],
  },
  {
    version: 'v0.15.0',
    date: '2026-12-20',
    changes: [
      '新增「随机热播」播放模式：顺序播放 → 单曲循环 → 随机播放 → 随机热播 四档循环；图标为随机交叉箭头 + 右上角火苗',
      '随机热播权重规则：基础权重 1 份，播放次数 > 50 权重 2 份，播放次数 > 200 权重 3 份（封顶）；使用不放回加权随机排列（Efraimidis–Spirakis）生成队列顺序，当前歌曲保持第一，切歌时按加权随机顺序播放；播放次数超过 50/200 的歌更容易被随机到',
      '「随机热播」按钮文字提示改为「随机热播」；悬停超过 0.5 秒后追加解释「增加高播放次数歌曲的权重」（底栏与 mini 模式同步支持，Tooltip 组件新增 description / descriptionDelay）',
      '歌单详情「播放全部」改为随机挑选歌单内一首作为起点，不再每次固定从排序第一首开始；顺序 / 随机 / 随机热播模式均保持所选起点为当前播放歌曲',
      '新增 hotShuffle 工具与随机热播队列逻辑、播放次数读取器注册（避免 store 循环依赖）；补充权重档位、加权随机、队列顺序、四档循环、Tooltip 延迟解释、歌单随机起点测试（前端 43 文件 444 项）',
      '版本号更新至 v0.15.0',
    ],
  },
  {
    version: 'v0.14.0',
    date: '2026-12-20',
    changes: [
      '新增「正在播放」快捷定位：本地音乐 / 我喜欢 / 隐藏 / 播放历史 / 歌单 / 专辑歌手等页面标题栏均增加「正在播放」按钮；歌曲列表视图滚动到当前播放歌曲并短暂高亮，专辑与歌手网格滚动到当前播放歌曲所属专辑 / 歌手卡片，歌单列表定位到包含当前歌曲的歌单卡片，歌单详情与专辑 / 歌手详情定位到当前歌曲所在行',
      '播放历史置顶正在播放：历史列表第一行固定显示当前正在播放的歌曲（尚未写入历史时也显示），并合并同路径旧记录避免重复；无正在播放歌曲时保持原历史顺序',
      '表头图标悬停反馈：歌曲列表表头的添加歌单、我喜欢、隐藏、从歌单移除、歌曲时长图标全部增加 Tooltip 文字提示；「正在播放」按钮在无播放歌曲时给出禁用提示',
      '歌词标准界面布局微调：左侧专辑区加宽到 37% 且最小宽度 344px、左内边距加大，窗口缩小时专辑封面不再贴左 / 被裁切，整体向右移动一点',
      '后端新增 get_playlists_for_song 命令（含数据库查询与单测），供歌单列表页「正在播放」定位所在歌单；新增定位高亮脉冲动效（仅 box-shadow / background-color，不触发重排）',
      '版本号更新至 v0.14.0；新增定位按钮、歌曲列表定位、播放历史置顶、专辑 / 歌单定位相关测试（前端 41 文件 431 项、后端 192 项）',
    ],
  },
  {
    version: 'v0.13.0',
    date: '2026-12-20',
    changes: [
      '排序补全：新增「更多排序」维度——时长（表头时钟可直接点）、最近添加（按文件修改时间，回退入库时间）、最近播放（记录每首歌上次播放时间）、专辑曲序（优先标签曲目号，缺失时解析文件名前缀）；各排序维度互斥并带稳定二级排序',
      '批量操作补全：多选工具栏新增「全选 / 取消全选」「反选」「清空选择（保留多选模式）」，多选状态下仍可批量喜欢 / 取消喜欢 / 隐藏 / 恢复 / 加队列 / 加入歌单 / 移出歌单',
      '搜索增强：支持空格分词多关键词 AND 跨字段匹配（如「周杰伦 晴天」），结果文字直接高亮命中片段、仅拼音命中时整段轻量高亮；列表头部显示「匹配 X / 共 Y」',
      '跨平台曲库备份恢复（Windows ↔ macOS）：选择备份文件后先预览歌曲 / 歌单 / 喜欢数量与旧目录，再手动选择新主文件夹与每个副文件夹的新位置；恢复时扫描所选目录并按相对路径多根映射还原喜欢、隐藏、歌单、播放次数与历史，副文件夹不在新主目录内时自动创建链接',
      '歌词偏移微调：底栏单行歌词、mini 三行歌词与歌词页共用偏移状态，右键歌词字号浮层新增「提前 0.5s / 归零 / 延后 0.5s」，范围 ±5 秒并持久化；点击歌词行跳转时补偿偏移',
      '大曲库扫描支持中途取消：进度条旁新增「取消扫描」按钮，取消后提示已取消并刷新当前曲库；封面缩略图缓存增加 256MB 上限，扫描结束时淘汰最久未使用的缓存',
      '系统托盘菜单行为核对（显示主窗口 / 播放暂停 / 上一首 / 下一首 / 退出）与圆角托盘图标保持可用',
      '新增项目功能与逻辑文档 docs/FEATURES_AND_LOGIC.md，并按版本记录每次变更；版本号更新至 v0.13.0',
    ],
  },
  {
    version: 'v0.12.0',
    date: '2026-12-20',
    changes: [
      '曲库备份 / 恢复：导出歌单、喜欢、隐藏、播放次数、播放历史与隐藏覆盖为 JSON，恢复时先扫描当前曲库并按路径重新匹配，未匹配歌曲数量会提示',
      '缺失歌曲重定位：检查磁盘上已不存在的歌曲，按原相对路径 → 唯一同名文件 → 父目录名匹配到新目录，并迁移喜欢 / 歌单 / 播放次数 / 历史；新目录在主文件夹外时自动登记为副文件夹链接',
      '可选音乐文件夹监听：每 10 秒只哈希目录路径与目录 mtime 的轻量指纹，变化后去抖 1.5 秒再复用增量扫描更新曲库，不需要常驻 inotify / 全量 stat',
      '系统媒体键与「正在播放」：macOS 接入 MediaPlayer（锁屏 / 控制中心 / 耳机线控 / 键盘媒体键），Windows 接入 SMTC；播放 / 暂停 / 停止 / 上一首 / 下一首 / 进度拖动均可用',
      '系统托盘：菜单包含显示主窗口、播放 / 暂停、上一首、下一首、退出；可选关闭窗口时最小化到托盘（从托盘菜单彻底退出）',
      '开机自启开关（macOS 写入用户 LaunchAgents / Windows 写入当前用户 Run 项 / Linux 写入 autostart）；音频文件关联支持 macOS 打开事件与 Windows 命令行 / 单实例转交，外部文件可直接播放',
      'Gapless 无缝播放：播放中提前解码下一首，并在距结尾 0.8 秒时按剩余时长精确调度；暂停 / seek / 切换播放选项后自动重新预解码，无缝衔接后同步队列、历史、播放次数与系统媒体信息',
      'ReplayGain 响度对齐：读取 ReplayGain Track / Album 标签修正输出增益（关闭 / 按曲目 / 按专辑三档，无标签保持原音量），并限制增益范围防止过载',
      '音频输出设备选择：设置页列出可用输出设备并支持刷新；切换设备时先解码再切换，正在播放的歌曲从当前位置在新设备恢复，保存的设备不可用时启动自动回退系统默认',
      '本地列表新增「播放次数」表头排序：默认 → 从多到少 → 从少到多，与歌名 / 歌手 / 专辑 / 喜欢排序互斥',
      '界面缩放档位调整为 0.7× / 0.85× / 1.0× / 1.15× / 1.3×（原 0.625×–1.5×），最小 / 最大更适中',
      '专辑 / 歌手详情左侧封面可点击播放全部：悬停显示主题色播放浮层与轻微放大，点击有按压缩放反馈',
      '搜索框支持拼音搜索：全拼、带空格全拼、首字母均可匹配中文歌名 / 歌手 / 专辑 / 歌单，原有中文与英文子串匹配保持不变（结果按原文本缓存，避免重复计算）',
      '设置页新增「播放」「系统集成」「曲库维护」三组卡片；版本号更新至 v0.12.0',
      '后端 188 项测试通过，clippy / fmt 0 warning；前端 39 文件 410 项测试通过，tsc / eslint / prettier 全绿',
    ],
  },
  {
    version: 'v0.11.2',
    date: '2026-12-20',
    changes: [
      '日志写入应用数据目录 logs/jlocal.log：启动最早阶段即打开，超过 5MB 自动轮转一份备份，单条日志限长',
      '崩溃与前端错误留痕：panic 记录位置 / 消息 / backtrace；前端全局错误、ErrorBoundary 崩溃与操作失败自动上报（去重 + 限流）',
      '设置页日志区新增「导出诊断」：一键把内存日志、持久化日志、前端操作日志与最近 3 份 macOS 崩溃报告导出到桌面',
      '日志页显示当前日志文件路径与轮转说明；ErrorBoundary 崩溃页新增「复制错误信息」',
      '新增本机一键收集脚本 scripts/collect-diagnostics.sh（npm run diagnostics），收集系统信息 / 进程 / 版本 / 日志 / 崩溃报告并打包 zip',
      '后端 167、前端 378 测试通过；clippy / fmt / tsc / eslint / prettier 全绿',
    ],
  },
  {
    version: 'v0.11.1',
    date: '2026-12-20',
    changes: [
      '修复 Windows 能重复打开多个实例：接入单实例锁，再次启动时唤回并聚焦已运行的主窗口，新进程直接退出',
      '修复 Windows 副文件夹显示为 unknown 且删不掉：只把真正的符号链接 / junction 识别为副文件夹，普通目录不再误列为副文件夹；删除时按链接类型处理，不再保留残留条目',
      '修复 macOS 用一段时间后窗口无法放大缩小：启动与切回正常模式时自检并修复 AppKit 的 resizeIncrements 状态；mini 窗口尺寸更新补上有限数校验与进出竞态保护',
      '放大歌词新增两套界面并在字号减 / 加附近提供「原版 / Win 版」切换：原版保留玻璃光晕、黑胶舞台与悬浮播放条；Win 版适配 Windows 原生标题栏，采用更克制的 Fluent 布局（顶部信息条、干净圆角歌词面板、左侧专辑与信息卡、底部内嵌播放条），去掉旋转黑胶 / 斜切光带 / 光晕等装饰，并在 900×600 最小窗口下不互相遮挡',
      '放大歌词界面风格默认按平台选择（Windows 默认 Win 版，macOS 默认原版），手动切换后会记住',
      '版本号更新至 v0.11.1',
    ],
  },
  {
    version: 'v0.11.0',
    date: '2026-12-19',
    changes: [
      '专辑页每次打开默认优先显示「歌手」浏览（歌手排在专辑前）；专辑与歌手默认按歌曲数从多到少排序，同数量先按歌手名、再按专辑名排序',
      '歌曲列表表头新增独立「歌手名」排序（升序 / 降序 / 默认），不再只在标题排序里循环切换',
      'mini 模式显示三行歌词（上一句 / 当前句 / 下一句），当前句高亮，长歌词自动换行不再被截断',
      'mini 模式的播放按钮与正常模式统一为三档循环：顺序播放 → 单曲循环 → 随机播放（List / Repeat1 / Shuffle 图标，非顺序播放时高亮），替换原来只有随机开关的按钮',
      'mini 模式与正常模式切换增加小动画：正常界面淡出缩小 → 窗口换层 → 专辑图弹性落位；退出时专辑图淡出缩小 → 窗口恢复 → 正常界面淡入归位，只动 transform / opacity 并尊重「减少动态效果」',
      '本地音乐列表新增「播放次数」列：后端 play_song 成功时累计到 play_counts，启动时一次性拉取全部次数，播放成功后本地直接 +1，不额外逐首查询',
      '歌曲列表支持批量选择：表头点「多选」后整行点击即勾选，也可用行首复选框或 Shift 连选；选中后可批量喜欢、取消喜欢、隐藏、恢复、加入队列或加入歌单',
      '加入歌单浮层第一项固定为「我喜欢」，可直接把所选歌曲加入喜欢；滚轮只滚动浮层内的歌单选项，不再带动背后的歌曲列表',
      '加入歌单改为贴着按钮的无遮罩浮层，成功后用右下角文字提示（如「已添加到歌单「通勤」」），不再在中间弹提示；取消后保留原来的多选',
      '底栏左下角的单行歌词、mini 模式的小歌词都可以点击进入歌词页',
      '歌词页的歌手名、专辑名都可点击：点歌手进入对应歌手详情（合唱歌曲每位歌手分别可点），点专辑进入专辑详情，正常与沉浸歌词页均支持',
      '歌词页新增沉浸全屏模式：右上角全屏键一键展开并隐藏左侧栏 / 底栏；背景为专辑封面放大模糊 + 双层专辑色呼吸光晕 + 玻璃白网格 / 斜切玻璃带 / 大圆弧 / 点阵纹理；左侧封面舞台升级为错位玻璃底座 + 黑胶唱片，配玻璃歌曲信息卡（均衡器与时长）；右侧玻璃歌词卡带 LYRIC FLOW 行数计数、上下渐隐、贴合文字的专辑色高亮胶囊与手势提示，底部播放条带小封面和专辑色进度条；右上角玻璃胶囊按钮或 Esc 返回正常歌词页，歌词字号、滚轮、点击跳转与封面播放暂停继续可用；正常 / 沉浸歌词界面右下角都提供简洁的减号 / 加号字号按钮（保留右键调节）',
      'Windows 适配：独立的 Windows 窗口配置（原生深色标题栏、非透明窗口）；Segoe UI / 微软雅黑字体栈、滚动条去箭头、Ctrl / Shift 快捷键文案、Windows 路径文件名解析、转换工具 PATH 查找补齐 .exe/.cmd/.bat、.ico 应用图标；mini 模式全平台统一通过 resize 兜底保持 1:1 正方形（移除 macOS NSWindow.setAspectRatio，修复退出原生全屏时 AppKit 因 NaN frame 崩溃的问题）',
      '前端 34 文件 365 个测试通过；tsc / eslint / prettier 全绿',
    ],
  },
  {
    version: 'v0.10.2',
    date: '2026-12-19',
    changes: [
      '设置、歌单、喜欢等数据改存到音乐文件夹的 .jlocal 目录：软件更新或重装后仍能读到；首次启动自动从旧位置迁移，旧库保留作备份',
      '窗口拖动范围扩大：整个侧栏空白、歌词页与 mini 卡片都能拖，拖动时不再误选中文字；可滚动的长列表仍优先滚动',
      '底栏按钮反馈增强：悬停放大、按下回弹并带主题色脉冲环，播放 / 上一首 / 下一首不再只有底色变化',
      '未聚焦也有悬停反馈：窗口不是当前激活窗口时，鼠标移到按钮上直接有反应，不用先点一下软件（macOS）',
      '播放模式更直观：顺序播放改用三横线图标，单曲循环图标内带「1」；提示只显示当前状态，不再写「点击切换为…」',
      'mini 模式：双击专辑封面退回正常模式并有文字提示；每次打开软件默认是正常模式',
      '设置页：副文件夹并入最上面的「音乐文件夹」卡片；主题色改为一行圆形色块（蓝 / 橙 / 荧光绿 / 自定义取色 / 随专辑），不再显示文字',
      '主题色新增「随专辑」：跟随当前歌曲封面的主色变化，没有封面或封面是灰阶时回退蓝色；色相取自封面，饱和度与亮度对齐预设档位',
      '底栏左下角封面去掉「打开歌词」图标，只留一层轻遮罩作为悬停反馈',
      '底栏左下角封面加悬停反馈，点击进入歌词页；底栏新增单行歌词显示',
      '扫描深度提升，深层目录不再漏扫；可添加多个副文件夹',
      '列表行内点击专辑名跳到专辑详情、点击歌手名跳到该歌手的全部歌曲；合唱歌曲每位歌手各自可点',
      '专辑页新增「歌手」浏览方式，合唱歌曲同时归属每位参与歌手；专辑卡片悬停只放大封面，不再出现圆形播放按钮',
      '左上角 Logo 改为 JLocal；播放键圆圈略缩小；歌词页去掉左侧叉号',
      '后端 158、前端 305 测试通过；clippy / fmt / tsc / eslint / prettier 全绿',
    ],
  },
  {
    version: 'v0.10.1',
    date: '2026-12-19',
    changes: [
      '新增专辑视图：按「专辑 + 歌手」聚合，封面网格 + 详情页，支持排序、搜索、播放整张专辑',
      '新增歌单功能：新建 / 重命名 / 删除，批量加入、单曲与批量移出，数据落库重启后仍在',
      '加入歌单更方便：行内按钮 + 右键菜单（多选时作用于整个选区），浮层贴着按钮弹出，不再全屏遮挡',
      '封面不再发糊：专辑 / 歌单卡片与歌词页改用 512px 高清封面，列表行内缩略图 56px → 112px，JPEG 质量按尺寸分级',
      '播放修复：进度条约 1/6 速、切歌失败污染队列与历史、清空队列后仍播放、队列边界落点、DSD seek 单位、UTF-16 歌词乱码、音量竞态',
      '⌘/ 快捷键恢复可用；播放队列面板可以正常关闭；搜索词尾随空格不再搜不到',
      '界面：整体改用 Material 3 Expressive；圆角收敛到 5 档并修正对齐；底栏改为整条铺满的直角长条；播放键改圆形；图标按钮增加悬停提示',
      '歌词页退出改为淡出动画，左边缘改为悬停浮现的返回箭头；侧栏与底栏随专辑变色（比内容区暗一档）',
      '后端 158、前端 208 测试通过；clippy / fmt / tsc / eslint / prettier 全绿',
    ],
  },
  {
    version: 'v0.10.0',
    date: '2026-12-13',
    changes: [
      '换音乐文件夹不再因等价路径（符号链接、含 .. 等写法）误清喜欢与播放历史',
      '删除整个专辑目录后记录会正常清理；外接盘未挂载时仍严格保留，不误删',
      '换曲库清理改在扫描锁内执行，旧扫描不会把已删歌曲写回',
      '同一列表内切歌不再重置/重洗播放队列并同步更新队列来源；解密期间切歌不再被旧请求顶掉',
      '正在播放的隐藏歌曲点爱心时会一并取消隐藏，喜欢列表里不再看不到',
      'NCM 解析失败不再抹掉正确的歌手/专辑/时长；解密缓存改为原子写入',
      '批量封面缩略图失败不再回退整图；目录封面候选先探测存在性，减少无效系统调用',
      '歌词读取改用校验后的真实路径，消除符号链接替换窗口',
      '长列表滚动到底不再整片空白；播放历史不再出现重复行；Esc 可清空搜索',
      '后端 140、前端 152 测试通过；clippy / fmt / tsc / eslint 全绿',
    ],
  },
  {
    version: 'v0.9.8',
    date: '2026-12-03',
    changes: [
      'NCM 原生播放：底层内置解密到缓存，不依赖 um，界面无任何解锁入口',
      '扫描时解析 NCM 标题/歌手/专辑/时长/封面，去掉「无法播放」等占位信息',
      '加密格式标记为可播放；歌曲行改为单击播放，快捷键说明同步',
      '右下角提示上移避开播放栏，喜欢/隐藏提示移除 emoji',
      '后端 127、前端 143 测试通过；clippy / fmt / tsc / eslint / build 全绿',
    ],
  },
  {
    version: 'v0.9.7',
    date: '2026-12-03',
    changes: [
      '封面改为本地文件缓存，DB 只存 file: token；启动后台分批迁移旧 base64 封面，数据库不再被封面撑大',
      '修复外置盘未挂载时旧封面迁移被误清空：改为按内容哈希落盘，只有 base64 本身损坏才清空',
      '列表封面补齐同目录 cover.jpg/folder.jpg 回退并写回缓存，同专辑目录只扫描一次',
      '扫描全局单飞 + 可取消：启动扫描与设置页扫描不再并发，切换音乐文件夹时旧扫描自动退出',
      '扫描只回传统计（发现/入库/跳过/失败），不再回传整库歌曲，大曲库下不再卡顿',
      '数据库清理死列与死设置：songs.play_count、hidden_songs.is_auto_hidden、settings.play_mode；Song 移除 is_liked/play_count/cover 的 IPC 字段',
      '缩略图原子写入 + 解码尺寸上限，歌词 1MB 上限，路径白名单递归补全，播放日志只保留文件名',
      '清理前端/后端死代码与未使用依赖；后端 112、前端 143 测试通过，clippy / fmt / tsc / eslint / build 全绿',
    ],
  },
  {
    version: 'v0.9.6',
    date: '2026-10-14',
    changes: [
      '清理护栏升级：选错空目录不再整库删除（新目录必须至少包含一个可播放音频文件）',
      '日志面板恢复可用：tracing 事件进入 500 条环形缓冲，设置页可查看/筛选/复制',
      '符号链接二级文件夹支持任意深度管理与删除，修复中间段为链接时的越界删除漏洞',
      '删除前端 mock-api（357 行）、20 个零调用后端命令与 FTS5 死索引',
      '修复 vite 拆包错误，入口包 429.9 kB → 240.9 kB（gzip -44%）',
    ],
  },
  {
    version: 'v0.9.5',
    date: '2026-09-23',
    changes: [
      '修复 DSD 文件播放为噪声且约 8 倍速（启用抽取模式并同步帧数）',
      '外接盘未挂载时不再覆盖音乐文件夹配置；删除二级文件夹功能恢复',
      '首次启动扫描完成后自动刷新曲库，不再停留在「曲库为空」',
      '元数据损坏文件回退文件名入库；多声道下混；嵌套链接幽灵歌与取消隐藏记忆修复',
      '扫描去重改 stat(dev, ino)：6000 首实测 824ms → 121ms（-85%）',
    ],
  },
  {
    version: 'v0.9.4',
    date: '2026-09-20',
    changes: [
      '外接盘未挂载时不再误删歌曲记录与喜欢/播放历史（仅父目录仍存在才判定删除）',
      '增量扫描增加 file_size 校验；隐藏目录作为扫描根不再返回 0 首',
      '非 UTF-8 文件名不再入库；.lrc 符号链接越权修复；嵌入封面 5MB 上限；孤儿缩略图回收',
    ],
  },
  {
    version: 'v0.9.3',
    date: '2026-09-19',
    changes: [
      '修复喜欢/播放历史/播放次数外键写入失败（播放次数静默丢失）',
      '二级文件夹以 DB music_folder 为唯一真源；界面缩放改用 webview 原生缩放',
      '视图级 ErrorBoundary：单个视图崩溃不再整页白屏；CI 首次全绿',
    ],
  },
  {
    version: 'v0.9.1',
    date: '2026-07-29',
    changes: [
      '修复播放完成后点击播放无声（track_finished 未重置状态）',
      '随机播放与单曲循环合并为单一循环档位按钮',
      '新增 5 档界面缩放，补齐进度条/音量键盘操作与 ARIA 属性',
      '优化 vendor 拆包与 Cargo LTO 产物体积',
    ],
  },
  {
    version: 'v0.9.0',
    date: '2026-06-27',
    changes: [
      'kira 0.12.1 替换 563 行手搓 player_thread，重构为 345 行（-438 行）',
      '新增 DsdDecoder 实现 kira Decoder trait，统一所有格式解码路径',
      'Phase 3 集成优化：修复 task 泄漏、play 竞态、track_finished UI 残留',
      'Phase 4 深度优化：N+1 查询消除、rayon 并行、colord/compare-versions 替换手搓',
      '删除 rodio 依赖，移除 flac_decoder.rs',
    ],
  },
  {
    version: 'v0.8.20',
    date: '2026-06-27',
    changes: [
      '深度审查修复 14 批 30+ 项 bug 与并发竞态',
      'player_thread 加 catch_unwind，toggleLike/toggleHidden per-path 串行化',
      '手搓 withPathLock/finalizePromise/useAlbumColor 缓存替换为成熟库',
      '前端 selector 切片、AbortController、cancelled flag 全面补齐',
    ],
  },
  {
    version: 'v0.8.19',
    date: '2026-06-24',
    changes: [
      'path_validator symlink TOCTOU 漏洞修复',
      '增量扫描（基于 file_mtime），跳过未变文件',
      'thumbnail 缓存 mtime 失效，文件替换后自动重新生成',
      '五阶段代码审查：类型系统/核心 bug/安全/测试/CI/CD',
    ],
  },
  {
    version: 'v0.8.18',
    date: '2026-06-24',
    changes: [
      'libraryStore fetchSongs 并发保护，playerStore destroy 补全历史保存',
      'useUpdateCheck GitHub API 缓存，invokeApi 超时机制',
      'thumbnail 滤镜优化（Lanczos3→Triangle），移除未使用依赖',
    ],
  },
  {
    version: 'v0.8.17',
    date: '2026-06-24',
    changes: [
      'filterSongs 空值保护，moveInQueue 拖拽 bug 修复',
      'SQLite PRAGMA 调优，upsert_songs 批量插入，scanner rayon 并行',
      'shouldSync 条件优化，搜索防抖统一',
    ],
  },
  {
    version: 'v0.8.16',
    date: '2026-06-23',
    changes: [
      'SongItem 移除 isPlaying prop，useAlbumColor 模块级缓存',
      'get_or_create_thumbnail 等 spawn_blocking 修复 async 阻塞',
      'useSongCover pendingRequests 分支 cleanup',
    ],
  },
  {
    version: 'v0.8.15',
    date: '2026-06-23',
    changes: [
      'ProgressBar 60fps 重渲染消除（subscribe + 100ms 节流）',
      'Sidebar navItems useMemo 稳定化',
      '后端 .ok()? 静默吞错改为 match + debug 日志',
    ],
  },
  {
    version: 'v0.8.14',
    date: '2026-06-23',
    changes: [
      'seek_song NaN/Infinity panic 防护，flac_decoder 除零保护',
      'LyricsView 60fps 重渲染消除，Store 订阅粒度优化',
      'add_log level 白名单，limit 非负校验',
    ],
  },
  {
    version: 'v0.8.13',
    date: '2026-06-23',
    changes: [
      'cleanup_nonexistent_songs 5N→2 次 DELETE，hide_songs_batch 批量化',
      '6 个 API 模块 || 误用为 ?? 修复',
      'useSongSort 类型守卫，除零保护',
    ],
  },
  {
    version: 'v0.8.12',
    date: '2026-06-22',
    changes: [
      'P0 find_fallback_cover 目录越权读取修复',
      '阻塞 I/O 全部迁移到 spawn_blocking',
      '7 个组件 60fps 全树重渲染修复',
      '统一 invokeApi 错误处理，15+ aria-label 无障碍改进',
    ],
  },
  {
    version: 'v0.8.11',
    date: '2026-05-28',
    changes: [
      '异步命令中的同步 I/O 改为 spawn_blocking，避免阻塞 tokio',
      'Tauri capabilities 权限收紧，仅保留核心权限',
      '修复未捕获的异步错误（初始化数据、恢复上次歌曲）',
      'LyricsView 歌词行计算 useCallback 改为 useMemo',
      '文档同步脚本路径修正 + 依赖安全更新',
    ],
  },
  {
    version: 'v0.8.10',
    date: '2026-05-28',
    changes: [
      '安全加固：4 项路径校验漏洞修复（二级文件夹、扫描、敏感目录）',
      '二级文件夹功能修复：恢复符号链接歌曲的访问',
      '喜欢/隐藏改为乐观更新，消除快速双击竞态',
      '音频流故障时前端状态自动同步',
      'HMR 热更新状态泄漏修复 + 死代码清理',
    ],
  },
  {
    version: 'v0.8.9',
    date: '2026-05-11',
    changes: [
      '封面批量请求逻辑修正：改用 DB 直接读取 music_folder',
      '批量隐藏安全加固：新增路径校验过滤越权路径',
      '元数据提取失败时不再用 "Unknown" 覆盖已有正确数据',
      'OutputStream 恢复时 Sink 追加预热（消除首次播放延迟）',
    ],
  },
  {
    version: 'v0.8.8',
    date: '2026-05-11',
    changes: [
      '检查更新 GitHub 地址修正 + 批量接口路径验证补充',
      'track_finished 竞态保护 + playRandomSong hidden 分支',
      'restoreLastSong 等待完成再初始化事件监听器',
    ],
  },
]

const BRIEF_VERSION_HISTORY: BriefVersionEntry[] = [
  { version: 'v0.8.3', description: '首次播放无声修复，原生 macOS 深色标题栏，窗口拖拽修复' },
  { version: 'v0.8.2', description: 'SineWave 预热音频管线，窗口拖拽三重保障' },
  { version: 'v0.8.1', description: 'macOS Overlay 暗色标题栏，后端防卡死' },
  { version: 'v0.8.0', description: '新 Logo + 霓虹绿主题，Fisher-Yates 随机播放' },
]

/** 轻量开关：只用 transform / opacity 过渡，不占额外算力 */
function ToggleSwitch({
  checked,
  onChange,
  disabled,
  color,
  label,
}: {
  checked: boolean
  onChange: () => void
  disabled?: boolean
  color: string
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      disabled={disabled}
      className={cn(
        'relative w-11 h-6 rounded-full transition-colors duration-200 disabled:opacity-50',
        !checked && 'bg-[var(--surface-3)]'
      )}
      style={checked ? { backgroundColor: color } : undefined}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
          checked && 'translate-x-5'
        )}
      />
    </button>
  )
}

export default function SettingsView() {
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<'general' | 'logs' | 'debug' | 'guide' | 'agent'>(
    'general'
  )
  const [agentSkillCopied, setAgentSkillCopied] = useState(false)
  const [agentControlEnabled, setAgentControlEnabled] = useState(true)
  const [agentControlBusy, setAgentControlBusy] = useState(false)
  const [agentCliInfo, setAgentCliInfo] = useState<api.AgentCliInfo | null>(null)
  const [logs, setLogs] = useState<AppLog[]>([])
  const [logFilter, setLogFilter] = useState<'all' | 'info' | 'error'>('all')
  const [logFilePath, setLogFilePath] = useState('')
  const [exportingDiagnostics, setExportingDiagnostics] = useState(false)
  const [musicFolder, setMusicFolder] = useState<string>('')

  // 播放选项 / 系统集成 / 曲库维护
  const [gaplessEnabled, setGaplessEnabled] = useState(true)
  const [replayGainMode, setReplayGainMode] = useState<'off' | 'track' | 'album'>('off')
  const [outputDevice, setOutputDevice] = useState('')
  const [outputDevices, setOutputDevices] = useState<api.OutputDeviceInfo[]>([])
  const [playbackBusy, setPlaybackBusy] = useState(false)
  const [closeToTray, setCloseToTray] = useState(false)
  const [autostart, setAutostart] = useState(false)
  const [systemBusy, setSystemBusy] = useState<string | null>(null)
  const [folderWatch, setFolderWatch] = useState(false)
  const [backupBusy, setBackupBusy] = useState(false)
  const [dataStatus, setDataStatus] = useState<api.DataProtectionStatus | null>(null)
  const [dataBackupBusy, setDataBackupBusy] = useState(false)
  const [dataFolderBusy, setDataFolderBusy] = useState(false)
  const [cancellingScan, setCancellingScan] = useState(false)
  // 自定义主题色取色浮层：挂在按钮正下方/正上方，替代会跑到窗口左下角的系统原生 <input type="color"> 面板
  const [customPickerOpen, setCustomPickerOpen] = useState(false)
  const [customPickerPos, setCustomPickerPos] = useState({ left: 0, top: 0 })
  const [customHexDraft, setCustomHexDraft] = useState(
    (useThemeStore.getState().customColor || DEFAULT_CUSTOM_COLOR).toUpperCase()
  )
  const customPickerBtnRef = useRef<HTMLButtonElement>(null)
  const customPickerPanelRef = useRef<HTMLDivElement>(null)
  const [backupPreview, setBackupPreview] = useState<api.BackupRestorePreview | null>(null)
  const [restorePrimary, setRestorePrimary] = useState('')
  const [restoreSecondaries, setRestoreSecondaries] = useState<
    Array<{ name: string; oldTarget: string; target: string }>
  >([])
  const [missingSongs, setMissingSongs] = useState<api.MissingSong[] | null>(null)
  const [missingBusy, setMissingBusy] = useState(false)
  // 以「链接名（name）+ 目标（target）」整体跟踪副文件夹：链接名才是删除时的唯一标识，
  // 两个副文件夹指向同一目标时按 target 查找会删错条目
  const [secondaryFolders, setSecondaryFolders] = useState<Array<{ name: string; target: string }>>(
    []
  )
  const fetchSongs = useLibraryStore((s) => s.fetchSongs)
  const fetchSongsAfterScan = useLibraryStore((s) => s.fetchSongsAfterScan)
  const fetchLikedPaths = useLibraryStore((s) => s.fetchLikedPaths)
  const fetchHiddenPaths = useLibraryStore((s) => s.fetchHiddenPaths)
  const fetchPlayCounts = useLibraryStore((s) => s.fetchPlayCounts)
  // 仅在 debug tab 时订阅操作日志，避免每次 log() 触发 SettingsView 重渲染
  const operationLogs = useOperationLogStore((s) => (activeTab === 'debug' ? s.logs : EMPTY_LOGS))
  const clearOperationLogs = useOperationLogStore((s) => s.clear)
  const currentThemeId = useThemeStore((s) => s.currentThemeId)
  const setTheme = useThemeStore((s) => s.setTheme)
  const customColor = useThemeStore((s) => s.customColor)
  const setCustomColor = useThemeStore((s) => s.setCustomColor)
  const adaptiveColor = useThemeStore((s) => s.adaptiveColor)
  const primaryColor = useThemeStore(selectPrimaryColor)
  const uiScale = useUiStore((s) => s.scale)
  const setUiScale = useUiStore((s) => s.setScale)
  const {
    updateInfo,
    isChecking,
    error: updateError,
    checkUpdate,
    clearUpdateInfo,
  } = useUpdateCheck()
  const { progressText, percent, reset: resetScanProgress } = useScanProgress()

  // 把取色浮层贴在自定义按钮旁边：优先正下方居中，底部空间不够就翻到正上方，左右夹在视口内
  const positionCustomPicker = useCallback(() => {
    const btn = customPickerBtnRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const panel = customPickerPanelRef.current
    const width = panel?.offsetWidth || CUSTOM_PICKER_WIDTH
    const height = panel?.offsetHeight || CUSTOM_PICKER_EST_HEIGHT
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const left = Math.max(
      8,
      Math.min(rect.left + rect.width / 2 - width / 2, viewportW - width - 8)
    )
    let top = rect.bottom + 10
    if (top + height > viewportH - 8) {
      const above = rect.top - height - 10
      top = above >= 8 ? above : Math.max(8, viewportH - height - 8)
    }
    setCustomPickerPos({ left: Math.round(left), top: Math.round(top) })
  }, [])

  useLayoutEffect(() => {
    if (customPickerOpen) positionCustomPicker()
  }, [customPickerOpen, positionCustomPicker])

  const applyCustomThemeColor = useCallback(
    (value: string) => {
      const trimmed = value.trim()
      const candidate = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
      const parsed = colord(candidate)
      if (!parsed.isValid()) return
      const normalized = parsed.toHex()
      setCustomColor(normalized)
      setCustomHexDraft(normalized.toUpperCase())
    },
    [setCustomColor]
  )

  const handleToggleCustomPicker = useCallback(() => {
    if (customPickerOpen) {
      setCustomPickerOpen(false)
      return
    }
    // 与原行为保持一致：点自定义色块立刻切到 custom 并应用当前自定义色
    setCustomColor(customColor || DEFAULT_CUSTOM_COLOR)
    setCustomHexDraft((customColor || DEFAULT_CUSTOM_COLOR).toUpperCase())
    positionCustomPicker()
    setCustomPickerOpen(true)
  }, [customPickerOpen, customColor, setCustomColor, positionCustomPicker])

  // 取色浮层：点外部 / Esc / 滚动或窗口缩放时关闭，避免 fixed 浮层与按钮错位
  useEffect(() => {
    if (!customPickerOpen) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (customPickerBtnRef.current?.contains(target)) return
      if (customPickerPanelRef.current?.contains(target)) return
      setCustomPickerOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setCustomPickerOpen(false)
      customPickerBtnRef.current?.focus()
    }
    const onViewportChange = () => setCustomPickerOpen(false)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportChange, true)
    }
  }, [customPickerOpen])

  const customHexCandidate = customHexDraft.trim().startsWith('#')
    ? customHexDraft.trim()
    : `#${customHexDraft.trim()}`
  const customHexValid = colord(customHexCandidate).isValid()
  const activeCustomColor = (customColor || DEFAULT_CUSTOM_COLOR).toLowerCase()

  // unmount 守卫：async handler 在 await 完成后若组件已卸载，跳过 setState/reset
  // React 18+ 虽不再打印 warning，但显式守卫可避免无意义的渲染与 store 操作
  const mountedRef = useRef(true)
  useEffect(() => {
    // StrictMode 开发环境会模拟一次卸载再重新挂载，这里重新置 true，
    // 否则后续异步 handler 的 mountedRef 守卫会一直为 false
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // 打开设置页时自动检查一次更新（命中 5 分钟缓存则不重复请求；失败不打扰）
  useEffect(() => {
    void checkUpdate()
  }, [checkUpdate])

  const loadDataProtectionStatus = useCallback(async () => {
    if (typeof api.getDataProtectionStatus !== 'function') return
    try {
      const status = await api.getDataProtectionStatus()
      if (mountedRef.current) setDataStatus(status)
    } catch (error) {
      console.warn('读取数据保护状态失败:', error)
    }
  }, [])

  useEffect(() => {
    void loadDataProtectionStatus()
  }, [loadDataProtectionStatus])

  const handleBackupDatabaseNow = useCallback(async () => {
    if (dataBackupBusy) return
    setDataBackupBusy(true)
    try {
      const record = await api.backupDatabaseNow()
      toast.success('数据库备份已生成', {
        description: `${record.file_name} · ${formatBackupSize(record.size_bytes)}`,
        duration: 5000,
      })
      await loadDataProtectionStatus()
    } catch (error) {
      toast.error('备份数据库失败')
      handleError(error, '备份数据库')
    } finally {
      if (mountedRef.current) setDataBackupBusy(false)
    }
  }, [dataBackupBusy, loadDataProtectionStatus])

  const handleOpenBackupFolder = useCallback(async () => {
    if (dataFolderBusy) return
    setDataFolderBusy(true)
    try {
      await api.openDataBackupFolder()
    } catch (error) {
      toast.error('打开备份目录失败')
      handleError(error, '打开备份目录')
    } finally {
      if (mountedRef.current) setDataFolderBusy(false)
    }
  }, [dataFolderBusy])

  const latestDataBackup = dataStatus?.backups?.[0] ?? null

  // 统一的 async handler 收尾：unmount 后无操作
  const finishLoading = useCallback(
    (resetScan: boolean = false) => {
      if (!mountedRef.current) return
      setLoading(false)
      if (resetScan) resetScanProgress()
    },
    [resetScanProgress]
  )

  useEffect(() => {
    let cancelled = false
    const loadSettings = async () => {
      try {
        const [primaryFolder, secondary] = await Promise.all([
          api.getPrimaryMusicFolder(),
          api.getSecondaryFolders(),
        ])
        if (cancelled) return
        setMusicFolder(primaryFolder)
        setSecondaryFolders(secondary)
      } catch (error) {
        if (cancelled) return
        handleError(error, '加载设置')
      }
    }
    loadSettings()
    return () => {
      cancelled = true
    }
  }, [])

  // 加载播放选项 / 系统集成 / 文件夹监听设置
  useEffect(() => {
    let cancelled = false
    const loadDevices = async () => {
      if (typeof api.listOutputDevices !== 'function') return
      try {
        const devices = await api.listOutputDevices()
        if (!cancelled) setOutputDevices(Array.isArray(devices) ? devices : [])
      } catch (error) {
        // 没有可用音频设备 / 查询失败时只保留「系统默认」选项
        if (!cancelled) console.warn('列出输出设备失败:', error)
      }
    }
    const load = async () => {
      if (
        typeof api.getPlaybackSettings !== 'function' ||
        typeof api.getSystemSettings !== 'function' ||
        typeof api.getFolderWatchEnabled !== 'function'
      ) {
        return
      }
      try {
        const [playback, system, watch] = await Promise.all([
          api.getPlaybackSettings(),
          api.getSystemSettings(),
          api.getFolderWatchEnabled(),
        ])
        if (cancelled) return
        if (playback) {
          setGaplessEnabled(Boolean(playback.gapless))
          setReplayGainMode(playback.replay_gain_mode ?? 'off')
          setOutputDevice(playback.output_device ?? '')
        }
        if (system) {
          setCloseToTray(Boolean(system.close_to_tray))
          setAutostart(Boolean(system.autostart))
        }
        setFolderWatch(Boolean(watch))
      } catch (error) {
        if (!cancelled) handleError(error, '加载播放与系统设置')
      }
    }
    void load()
    void loadDevices()
    return () => {
      cancelled = true
    }
  }, [])

  // 统一的日志加载函数：刷新按钮和 useEffect 共用
  // signal 用于在 useEffect cleanup 时丢弃过期响应
  const loadLogs = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const level = logFilter === 'all' ? undefined : logFilter.toUpperCase()
        const data = await api.getLogs(level, APP_CONFIG.ui.logFetchLimit)
        if (signal?.aborted) return
        setLogs(data)
      } catch (error) {
        if (signal?.aborted) return
        handleError(error, '加载日志')
      }
    },
    [logFilter]
  )

  useEffect(() => {
    if (activeTab !== 'logs') return
    const controller = new AbortController()
    void loadLogs(controller.signal)
    void api
      .getLogFilePath()
      .then((path) => {
        if (!controller.signal.aborted) setLogFilePath(path)
      })
      .catch(() => {})
    return () => {
      controller.abort()
    }
  }, [activeTab, loadLogs])

  // Agent 标签页：读取本机控制开关状态与随应用分发的 CLI 完整路径
  useEffect(() => {
    if (activeTab !== 'agent') return
    let cancelled = false
    if (typeof api.getAgentControlStatus === 'function') {
      api
        .getAgentControlStatus()
        .then((status) => {
          if (!cancelled) setAgentControlEnabled(Boolean(status.enabled))
        })
        .catch((error) => {
          if (!cancelled) handleError(error, '加载 Agent 控制状态')
        })
    }
    if (typeof api.getAgentCliInfo === 'function') {
      api
        .getAgentCliInfo()
        .then((info) => {
          if (!cancelled) setAgentCliInfo(info)
        })
        .catch((error) => {
          if (!cancelled) handleError(error, '加载 Agent CLI 路径')
        })
    }
    return () => {
      cancelled = true
    }
  }, [activeTab])

  const handleCopyAgentSkill = async () => {
    let cliPath = agentCliInfo?.path
    // 用户刚进 Agent 页就点复制时，先确保拿到完整路径，避免复制出不含路径的旧模板
    if (!cliPath && typeof api.getAgentCliInfo === 'function') {
      try {
        const info = await api.getAgentCliInfo()
        cliPath = info.path
        setAgentCliInfo(info)
      } catch {
        // 读取路径失败仍允许复制（回落为 jlocal-cli 命令名），不阻塞按钮
      }
    }
    const ok = await copyTextToClipboard(buildAgentSkillText(cliPath))
    if (ok) {
      setAgentSkillCopied(true)
      toast.success('Agent Skill 已复制到剪贴板')
    } else {
      toast.error('复制失败')
    }
  }

  const handleToggleAgentControl = async () => {
    if (typeof api.setAgentControlEnabled !== 'function' || agentControlBusy) return
    setAgentControlBusy(true)
    try {
      const next = !agentControlEnabled
      await api.setAgentControlEnabled(next)
      setAgentControlEnabled(next)
      toast.success(next ? '已开启本机 Agent 控制' : '已关闭本机 Agent 控制')
    } catch (error) {
      toast.error('切换 Agent 控制失败')
      handleError(error, '切换 Agent 控制')
    } finally {
      setAgentControlBusy(false)
    }
  }

  const handleCopyLogs = async () => {
    try {
      const text = await api.getLogsAsText()
      await navigator.clipboard.writeText(text)
      toast.success('日志已复制到剪贴板')
    } catch (error) {
      toast.error('复制失败')
      handleError(error, '复制日志')
    }
  }

  const handleExportDiagnostics = async () => {
    setExportingDiagnostics(true)
    try {
      const operationLogs = useOperationLogStore.getState().getAll()
      const filePath = await api.exportDiagnostics(operationLogs)
      toast.success('诊断信息已导出到桌面', { description: filePath, duration: 6000 })
    } catch (error) {
      toast.error('导出诊断信息失败')
      handleError(error, '导出诊断信息')
    } finally {
      setExportingDiagnostics(false)
    }
  }

  const handleClearLogs = async () => {
    if (!(await confirmDialog({ title: '清空所有日志？', variant: 'danger', confirmText: '清空' })))
      return
    setLoading(true)
    try {
      const count = await api.clearLogs()
      toast.success(`已清空 ${count} 条日志`)
      await loadLogs()
    } catch (error) {
      toast.error('清空失败')
      handleError(error, '清空日志')
    } finally {
      finishLoading()
    }
  }

  const getLogIcon = (level: string) => {
    switch (level.toLowerCase()) {
      case 'error':
        return <AlertCircle size={14} className="text-red-400" />
      default:
        return <CheckCircle size={14} className="text-blue-400" />
    }
  }

  const getLogColor = (level: string) => {
    switch (level.toLowerCase()) {
      case 'error':
        return 'text-red-400'
      default:
        return 'text-blue-400'
    }
  }

  const handleClearPlayHistory = async () => {
    if (
      !(await confirmDialog({
        title: '清空播放历史？',
        description: '播放历史与播放次数都会被清零，此操作不可恢复。',
        variant: 'danger',
        confirmText: '清空',
      }))
    )
      return
    setLoading(true)
    try {
      await api.clearPlayHistory()
      // 清空历史会同时清掉 play_counts，前端次数同步归零，避免本地列表残留旧次数
      await fetchPlayCounts()
      toast.success('已清空播放历史')
    } catch (error) {
      toast.error('清空失败')
      handleError(error, '清空历史')
    } finally {
      finishLoading()
    }
  }

  /** 格式化扫描结果消息：显示发现/入库数、跳过未变数与失败数 */
  const formatScanMessage = (
    prefix: string,
    result: {
      normal: number
      encrypted: number
      skipped?: number
      save_failed?: number
      metadata_errors?: number
    }
  ) => {
    const total = result.normal + result.encrypted
    const skipped = result.skipped || 0
    const parts =
      skipped > 0 ? [`发现 ${total} 首`, `跳过 ${skipped} 首未变`] : [`发现 ${total} 首`]
    if (result.save_failed) parts.push(`${result.save_failed} 首写库失败`)
    if (result.metadata_errors) parts.push(`${result.metadata_errors} 首元数据异常`)
    return `${prefix}${parts.join('，')}`
  }

  // ==================== 播放选项 / 系统集成 / 曲库维护 ====================

  const applyPlaybackOptions = async (
    nextGapless: boolean,
    nextMode: 'off' | 'track' | 'album'
  ) => {
    setPlaybackBusy(true)
    try {
      await api.setPlaybackOptions(nextGapless, nextMode)
      setGaplessEnabled(nextGapless)
      setReplayGainMode(nextMode)
      // 让正在播放的 store 立刻同步 Gapless 开关并重新预解码下一首
      void usePlayerStore.getState().refreshPlaybackSettings()
      toast.success('播放设置已保存')
    } catch (error) {
      toast.error('保存播放设置失败')
      handleError(error, '保存播放设置')
    } finally {
      setPlaybackBusy(false)
    }
  }

  const handleToggleGapless = () => {
    if (playbackBusy) return
    void applyPlaybackOptions(!gaplessEnabled, replayGainMode)
  }

  const handleChangeReplayGain = (mode: 'off' | 'track' | 'album') => {
    if (playbackBusy || mode === replayGainMode) return
    void applyPlaybackOptions(gaplessEnabled, mode)
  }

  const handleChangeOutputDevice = async (value: string) => {
    if (playbackBusy) return
    const prev = outputDevice
    setOutputDevice(value)
    setPlaybackBusy(true)
    try {
      await api.setOutputDevice(value || null)
      // 切换设备会重建后端预解码 / 调度状态，通知 playerStore 重新预解码下一首
      void usePlayerStore.getState().refreshPlaybackSettings()
      toast.success(value ? '已切换音频输出设备' : '已切换为系统默认输出设备')
    } catch (error) {
      setOutputDevice(prev)
      toast.error('切换输出设备失败')
      handleError(error, '切换输出设备')
    } finally {
      setPlaybackBusy(false)
    }
  }

  const handleRefreshOutputDevices = async () => {
    try {
      const devices = await api.listOutputDevices()
      setOutputDevices(devices)
    } catch (error) {
      toast.error('刷新输出设备失败')
      handleError(error, '刷新输出设备')
    }
  }

  const handleToggleCloseToTray = async () => {
    if (systemBusy) return
    const next = !closeToTray
    setSystemBusy('tray')
    try {
      await api.setCloseToTray(next)
      setCloseToTray(next)
      toast.success(next ? '已开启：关闭窗口时最小化到托盘' : '已关闭：关闭窗口直接退出')
    } catch (error) {
      toast.error('保存托盘设置失败')
      handleError(error, '保存托盘设置')
    } finally {
      setSystemBusy(null)
    }
  }

  const handleToggleAutostart = async () => {
    if (systemBusy) return
    const next = !autostart
    setSystemBusy('autostart')
    try {
      const actual = await api.setAutostart(next)
      setAutostart(actual)
      if (actual === next) {
        toast.success(next ? '已开启开机自启' : '已关闭开机自启')
      } else {
        toast.warning('开机自启状态未能按预期修改，请检查系统权限')
      }
    } catch (error) {
      toast.error('设置开机自启失败')
      handleError(error, '设置开机自启')
    } finally {
      setSystemBusy(null)
    }
  }

  const handleToggleFolderWatch = async () => {
    if (systemBusy) return
    const next = !folderWatch
    setSystemBusy('watch')
    try {
      await api.setFolderWatchEnabled(next)
      setFolderWatch(next)
      toast.success(next ? '已开启音乐文件夹自动监听' : '已关闭音乐文件夹自动监听')
    } catch (error) {
      toast.error('保存文件夹监听设置失败')
      handleError(error, '保存文件夹监听设置')
    } finally {
      setSystemBusy(null)
    }
  }

  const refreshLibraryAfterRestore = async () => {
    await Promise.all([
      fetchSongsAfterScan(),
      fetchLikedPaths(),
      fetchHiddenPaths(),
      fetchPlayCounts(),
    ])
  }

  const handleExportBackup = async () => {
    setBackupBusy(true)
    try {
      const path = await api.exportLibraryBackup()
      if (path) {
        toast.success('曲库备份已导出', { description: path, duration: 6000 })
      }
    } catch (error) {
      toast.error('导出备份失败')
      handleError(error, '导出曲库备份')
    } finally {
      setBackupBusy(false)
    }
  }

  const normalizeFolderForCompare = (value: string) =>
    value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

  /** 选择备份文件后先展示预览，让用户手动指定新机器上的主 / 副文件夹 */
  const handlePickBackup = async () => {
    setBackupBusy(true)
    try {
      const preview = await api.pickLibraryBackupFile()
      if (!preview) return
      setBackupPreview(preview)
      setRestorePrimary(preview.current_primary_music_folder || preview.music_folder || '')
      setRestoreSecondaries(
        preview.secondary_folders.map((folder) => {
          const current = preview.current_secondary_folders.find(
            (item) =>
              item.name === folder.name ||
              (folder.target &&
                normalizeFolderForCompare(item.target) === normalizeFolderForCompare(folder.target))
          )
          return {
            name: folder.name,
            oldTarget: folder.target,
            target: current?.target ?? '',
          }
        })
      )
    } catch (error) {
      toast.error('读取备份失败')
      handleError(error, '选择备份文件')
    } finally {
      setBackupBusy(false)
    }
  }

  const handlePickRestorePrimary = async () => {
    try {
      const picked = await api.selectFolder()
      if (picked) setRestorePrimary(picked)
    } catch (error) {
      toast.error('选择主文件夹失败')
      handleError(error, '选择恢复主文件夹')
    }
  }

  const handlePickRestoreSecondary = async (index: number) => {
    try {
      const picked = await api.selectFolder()
      if (picked) {
        setRestoreSecondaries((prev) =>
          prev.map((item, i) => (i === index ? { ...item, target: picked } : item))
        )
      }
    } catch (error) {
      toast.error('选择副文件夹失败')
      handleError(error, '选择恢复副文件夹')
    }
  }

  const closeBackupPreview = () => {
    setBackupPreview(null)
    setRestoreSecondaries([])
  }

  const handleConfirmRestore = async () => {
    if (!backupPreview) return
    if (!restorePrimary.trim()) {
      toast.error('请先选择新的主文件夹')
      return
    }
    const skipped = restoreSecondaries.filter((item) => !item.target.trim())
    const skippedHint =
      skipped.length > 0
        ? `\n未选择新位置的副文件夹（${skipped.map((item) => item.name).join('、')}）里的歌曲将无法匹配。`
        : ''
    if (
      !(await confirmDialog({
        title: '开始恢复曲库数据？',
        description:
          '将覆盖当前歌单、喜欢、隐藏、播放次数与播放历史等数据；歌曲文件本身不会被修改。' +
          skippedHint +
          '\n恢复时会先扫描所选文件夹，再按相对路径重新关联歌曲。',
        variant: 'danger',
        confirmText: '开始恢复',
      }))
    ) {
      return
    }
    setBackupBusy(true)
    try {
      const stats = await api.restoreLibraryBackupFromFile(
        backupPreview.file_path,
        restorePrimary.trim(),
        restoreSecondaries.map((item) => ({ name: item.name, target: item.target.trim() }))
      )
      await refreshLibraryAfterRestore()
      setMusicFolder(restorePrimary.trim())
      try {
        setSecondaryFolders(await api.getSecondaryFolders())
      } catch {
        // 刷新副文件夹列表失败不影响恢复结果
      }
      closeBackupPreview()
      const unmatchedHint = stats.unmatched.length > 0 ? `，${stats.unmatched.length} 首未匹配` : ''
      toast.success(
        `已恢复曲库数据：匹配 ${stats.matched_songs}/${stats.total_songs} 首${unmatchedHint}`,
        {
          description: `歌单 ${stats.playlists} 个 · 喜欢 ${stats.liked} 首 · 历史 ${stats.play_history} 条`,
          duration: 7000,
        }
      )
    } catch (error) {
      toast.error('恢复备份失败')
      handleError(error, '恢复曲库备份')
    } finally {
      setBackupBusy(false)
    }
  }

  const isScanCancelledError = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error ?? '')
    return /scan cancelled|扫描已取消/i.test(message)
  }

  const handleCancelScan = async () => {
    if (cancellingScan) return
    setCancellingScan(true)
    try {
      await api.cancelScan()
    } catch (error) {
      setCancellingScan(false)
      handleError(error, '取消扫描')
    }
  }

  const handleScanFailure = async (error: unknown, action: string, fallback = '扫描失败') => {
    if (isScanCancelledError(error)) {
      toast('已取消扫描')
      resetScanProgress()
      await fetchSongsAfterScan()
      return
    }
    toast.error(fallback)
    handleError(error, action)
  }

  const handleCheckMissingSongs = async () => {
    setMissingBusy(true)
    try {
      const list = await api.getMissingSongs()
      setMissingSongs(list)
      if (list.length === 0) {
        toast.success('曲库检查完成：没有缺失的歌曲文件')
      } else {
        toast.warning(`发现 ${list.length} 首缺失歌曲，可选择新位置重新定位`)
      }
    } catch (error) {
      toast.error('检查缺失歌曲失败')
      handleError(error, '检查缺失歌曲')
    } finally {
      setMissingBusy(false)
    }
  }

  const handleRelocateMissingSongs = async () => {
    if (missingBusy) return
    try {
      setMissingBusy(true)
      const folder = await api.pickRelocationFolder()
      if (!folder) return
      const report = await api.relocateMissingSongs(folder)
      await refreshLibraryAfterRestore()
      const remaining = await api.getMissingSongs()
      setMissingSongs(remaining)
      if (report.relocated.length === 0 && report.skipped.length === 0) {
        toast.info('没有需要重新定位的缺失歌曲')
      } else {
        toast.success(`已重新定位 ${report.relocated.length} 首歌曲`, {
          description:
            report.skipped.length > 0
              ? `${report.skipped.length} 首未匹配（${report.skipped[0].reason}）`
              : folder,
          duration: 7000,
        })
      }
    } catch (error) {
      toast.error('重新定位缺失歌曲失败')
      handleError(error, '重新定位缺失歌曲')
    } finally {
      setMissingBusy(false)
    }
  }

  const handleClearAllData = async () => {
    if (
      !(await confirmDialog({
        title: '清除全部历史数据？',
        description: '这将清空播放历史、喜欢列表、隐藏列表、操作日志。\n此操作不可恢复！',
        variant: 'danger',
        confirmText: '清除全部',
      }))
    )
      return
    setLoading(true)
    try {
      await api.clearPlayHistory()
      await api.clearLikedSongs()
      await api.clearHiddenSongs()
      clearOperationLogs()
      await fetchLikedPaths()
      await fetchHiddenPaths()
      await fetchPlayCounts()
      await fetchSongs()
      const result = await api.scanFolder(musicFolder)
      toast.success(formatScanMessage('已清除全部历史数据，重新扫描', result))
      await fetchSongsAfterScan()
    } catch (error) {
      await handleScanFailure(error, '清除全部数据', '清除失败')
    } finally {
      finishLoading(true)
      setCancellingScan(false)
    }
  }

  const handleClearHiddenSongs = async () => {
    if (!(await confirmDialog({ title: '清空隐藏列表？', variant: 'danger', confirmText: '清空' })))
      return
    setLoading(true)
    try {
      const count = await api.clearHiddenSongs()
      toast.success(`已清空 ${count} 首隐藏歌曲`)
      await fetchHiddenPaths()
      await fetchSongs()
    } catch (error) {
      toast.error('清空失败')
      handleError(error, '清空隐藏列表')
    } finally {
      finishLoading()
    }
  }

  const copyDebugLogs = () => {
    const logs = useOperationLogStore.getState().getAll()
    navigator.clipboard
      .writeText(logs.join('\n'))
      .then(() => toast.success('操作日志已复制'))
      .catch((e) => {
        toast.error('复制失败')
        handleError(e, '复制操作日志')
      })
  }

  const clearDebugLogs = () => {
    clearOperationLogs()
  }

  const handleSelectPrimaryFolder = async () => {
    setLoading(true)
    try {
      const selected = await api.selectFolder()
      if (selected && selected !== musicFolder) {
        // 换音乐文件夹会清掉旧目录的曲库记录（否则那些歌会留在列表中但所有操作
        // 都被「路径越权」拒绝，成为点不动的幽灵条目）。清理由后端 set_setting 完成，
        // 需要让用户事先知情，因为喜欢/播放历史会一并删除且不可恢复。
        const confirmed = await confirmDialog({
          title: '更换音乐文件夹？',
          description:
            '旧文件夹的歌曲记录将被移出曲库，其「喜欢」与「播放历史」会一并删除，此操作不可恢复。',
          variant: 'danger',
          confirmText: '更换',
        })
        if (!confirmed) return

        setMusicFolder(selected)
        await api.setSetting('music_folder', selected)
        const result = await api.scanFolder(selected)
        toast.success(formatScanMessage('主文件夹已更新，', result))
        await fetchSongsAfterScan()
      }
    } catch (error) {
      await handleScanFailure(error, '选择主文件夹', '选择文件夹失败')
    } finally {
      finishLoading(true)
      setCancellingScan(false)
    }
  }

  const handleAddSecondaryFolder = async () => {
    setLoading(true)
    try {
      const selected = await api.selectFolder()
      if (selected) {
        await api.addSecondaryFolder(selected)
        // 重新拉取完整链接列表，拿到后端生成的真实链接名（重名时会加 _1 后缀）
        setSecondaryFolders(await api.getSecondaryFolders())
        toast.success('已添加副文件夹')
        const result = await api.scanFolder(musicFolder)
        toast.success(formatScanMessage('扫描完成！', result))
        await fetchSongsAfterScan()
      }
    } catch (error) {
      await handleScanFailure(error, '选择二级文件夹', '选择文件夹失败')
    } finally {
      finishLoading(true)
      setCancellingScan(false)
    }
  }

  const handleRemoveSecondaryFolder = async (index: number) => {
    if (
      !(await confirmDialog({
        title: '删除这个副文件夹？',
        description: '歌曲会从列表中移除，但不会删除文件。',
        variant: 'danger',
        confirmText: '删除',
      }))
    )
      return
    setLoading(true)
    try {
      const folderToRemove = secondaryFolders[index]
      if (!folderToRemove) {
        toast.error('未找到指定的副文件夹')
        return
      }
      // 按链接名（相对主目录的组件路径）删除，唯一且支持深层链接
      await api.removeSecondaryFolder(folderToRemove.name)
      setSecondaryFolders((prev) => prev.filter((_, i) => i !== index))
      const result = await api.scanFolder(musicFolder)
      toast.success(formatScanMessage('已删除副文件夹，扫描完成！', result))
      await fetchSongsAfterScan()
    } catch (error) {
      await handleScanFailure(error, '删除副文件夹', '删除失败')
    } finally {
      finishLoading(true)
      setCancellingScan(false)
    }
  }

  const handleRescan = async () => {
    setLoading(true)
    try {
      const result = await api.scanFolder(musicFolder)
      toast.success(formatScanMessage('扫描完成！', result))
      await fetchSongsAfterScan()
    } catch (error) {
      await handleScanFailure(error, '重新扫描')
    } finally {
      finishLoading(true)
      setCancellingScan(false)
    }
  }

  const sectionTitleClass =
    'text-[16px] font-semibold text-white mb-4 flex items-center gap-2 tracking-[-0.01em]'
  // M3 Expressive 按钮：全圆角胶囊 + 状态层
  const buttonPrimaryClass = cn(
    'm3-state gravity-press-soft flex items-center gap-2 px-5 h-10 rounded-full text-[13px] font-semibold active:scale-[0.98]'
  )
  const buttonSecondaryClass = cn(
    'm3-state gravity-press-soft flex flex-shrink-0 items-center gap-2 whitespace-nowrap px-4 h-10 rounded-full text-[13px] font-medium',
    'bg-white/[0.06] text-zinc-200 hover:text-white'
  )
  const buttonDangerClass = cn(
    // 与次要按钮同一套盒模型：横向 flex + 不换行 + 不收缩，避免窄容器里图标和文字上下堆叠
    'm3-state gravity-press-soft flex flex-shrink-0 items-center justify-center gap-2 whitespace-nowrap px-4 h-10 rounded-full text-[13px] font-medium bg-red-500/10 text-red-400'
  )

  return (
    <div className="h-full flex flex-col select-none">
      {/* 头部 */}
      <div
        className="view-settings-header window-controls-safe px-6 py-5 flex items-center justify-between hairline-b"
        data-drag-region
      >
        <div className="flex items-center gap-5">
          <h2 className="text-2xl font-bold text-white tracking-[-0.03em]">设置</h2>
          <div className="flex gap-1 p-1 rounded-full bg-[var(--surface-2)] border border-[color:var(--hairline)]">
            <TabButton
              active={activeTab === 'general'}
              onClick={() => setActiveTab('general')}
              primaryColor={primaryColor}
            >
              通用
            </TabButton>
            <TabButton
              active={activeTab === 'agent'}
              onClick={() => setActiveTab('agent')}
              primaryColor={primaryColor}
            >
              Agent
            </TabButton>
            <TabButton
              active={activeTab === 'guide'}
              onClick={() => setActiveTab('guide')}
              primaryColor={primaryColor}
            >
              介绍
            </TabButton>
            <TabButton
              active={activeTab === 'logs'}
              onClick={() => setActiveTab('logs')}
              primaryColor={primaryColor}
            >
              日志
            </TabButton>
            <TabButton
              active={activeTab === 'debug'}
              onClick={() => setActiveTab('debug')}
              primaryColor={primaryColor}
            >
              调试
            </TabButton>
          </div>
        </div>
      </div>

      {/* 设置内容 */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-2xl space-y-6">
          <AnimatePresence mode="wait">
            {activeTab === 'general' && (
              <motion.div
                key="general"
                initial={{ opacity: 0, y: 12, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                className="space-y-6"
              >
                {/* 音乐文件夹（主文件夹 + 副文件夹） */}
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <Folder size={20} style={{ color: primaryColor }} />
                      音乐文件夹
                    </h3>
                    <div className="space-y-3">
                      <SettingRow title={musicFolder || '未设置'} description="主音乐文件夹">
                        <span
                          className="text-xs px-2 py-1 rounded-md font-medium"
                          style={{
                            backgroundColor: hexToRgba(primaryColor, 0.15),
                            color: primaryColor,
                          }}
                        >
                          当前使用
                        </span>
                      </SettingRow>
                      {secondaryFolders.map((folder, index) => (
                        <SettingRow
                          key={folder.name}
                          title={folder.target}
                          description={`副文件夹 ${index + 1}`}
                        >
                          <Tooltip label="移除这个副文件夹" side="top" align="right">
                            <button
                              onClick={() => handleRemoveSecondaryFolder(index)}
                              disabled={loading}
                              className={cn(
                                buttonDangerClass,
                                'px-3 hover:scale-105 active:scale-95'
                              )}
                              aria-label={`删除副文件夹 ${folder.target}`}
                            >
                              <Minus size={16} />
                            </button>
                          </Tooltip>
                        </SettingRow>
                      ))}
                    </div>
                    <p className="text-[11px] text-zinc-600 mt-3">
                      副文件夹的歌曲会合并到本地音乐中，移除后歌曲从列表消失但不会删除文件。
                    </p>
                    <div className="flex flex-wrap gap-2 mt-4">
                      <button
                        onClick={handleSelectPrimaryFolder}
                        className={buttonPrimaryClass}
                        style={{
                          backgroundColor: primaryColor,
                          color: getOnPrimary(primaryColor),
                        }}
                      >
                        <Edit2 size={14} />
                        更改主文件夹
                      </button>
                      <button
                        onClick={handleAddSecondaryFolder}
                        disabled={loading}
                        className={buttonSecondaryClass}
                      >
                        <Plus size={14} />
                        添加副文件夹
                      </button>
                      <button
                        onClick={handleRescan}
                        disabled={loading}
                        className={buttonSecondaryClass}
                      >
                        <RefreshCw size={14} className={cn(loading && 'animate-spin')} />
                        重新扫描
                      </button>
                    </div>
                    {loading && progressText && (
                      <div className="mt-4 space-y-2">
                        <div className="flex items-center justify-between gap-3 text-xs text-zinc-400">
                          <span className="min-w-0 flex-1 truncate">{progressText}</span>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            {percent > 0 && (
                              <span className="text-zinc-500 tabular-nums">{percent}%</span>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleCancelScan()}
                              disabled={cancellingScan}
                              className="m3-state gravity-press-soft px-2.5 h-6 rounded-full text-[11px] bg-white/[0.08] text-zinc-300 hover:text-white disabled:opacity-50"
                            >
                              {cancellingScan ? '正在取消…' : '取消扫描'}
                            </button>
                          </div>
                        </div>
                        <ExpressiveProgress percent={percent > 0 ? percent : undefined} />
                      </div>
                    )}
                  </div>
                </SettingCard>

                {/* 主题色 */}
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <Palette size={20} style={{ color: primaryColor }} />
                      主题色
                    </h3>
                    <div className="flex items-center gap-3">
                      {THEME_ORDER.map((id: ThemeId, index) => {
                        const theme = THEMES[id]
                        const isSelected = currentThemeId === id
                        return (
                          <Tooltip
                            key={id}
                            label={THEME_HINTS[id]}
                            side="bottom"
                            // 第一个色块靠左，提示框比按钮宽，居中会溢出卡片被裁掉
                            align={index === 0 ? 'left' : 'center'}
                          >
                            <button
                              type="button"
                              onClick={() => setTheme(id)}
                              aria-label={theme.name}
                              aria-pressed={isSelected}
                              className={cn(
                                'm3-state gravity-press-soft w-9 h-9 rounded-full transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                                'hover:scale-110 active:scale-95',
                                isSelected
                                  ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)]'
                                  : 'opacity-85 hover:opacity-100'
                              )}
                              style={{ backgroundColor: theme.primary }}
                            />
                          </Tooltip>
                        )
                      })}
                      {/* 自定义：点一下立刻应用当前自定义色，并在按钮旁弹出内置色板浮层 */}
                      <Tooltip label={CUSTOM_THEME_HINT} side="bottom">
                        <button
                          ref={customPickerBtnRef}
                          type="button"
                          onClick={handleToggleCustomPicker}
                          aria-label="自定义主题色"
                          aria-haspopup="dialog"
                          aria-expanded={customPickerOpen}
                          className={cn(
                            'm3-state gravity-press-soft relative w-9 h-9 rounded-full cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                            'hover:scale-110 active:scale-95 flex items-center justify-center',
                            currentThemeId === CUSTOM_THEME_ID
                              ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)]'
                              : 'opacity-85 hover:opacity-100'
                          )}
                          style={{ backgroundColor: customColor || DEFAULT_CUSTOM_COLOR }}
                        >
                          <Pipette
                            size={15}
                            style={{ color: getOnPrimary(customColor || DEFAULT_CUSTOM_COLOR) }}
                          />
                        </button>
                      </Tooltip>
                      {/* 随专辑：主题色跟着当前歌曲封面的主色走，没有封面时回退蓝色 */}
                      <Tooltip label={ADAPTIVE_THEME_HINT} side="bottom" align="right">
                        {(() => {
                          const accent = adaptiveColor ?? THEMES[DEFAULT_THEME_ID].primary
                          return (
                            <button
                              type="button"
                              onClick={() => setTheme(ADAPTIVE_THEME_ID)}
                              aria-label="随专辑变色"
                              aria-pressed={currentThemeId === ADAPTIVE_THEME_ID}
                              className={cn(
                                'm3-state gravity-press-soft w-9 h-9 rounded-full transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                                'hover:scale-110 active:scale-95 flex items-center justify-center',
                                currentThemeId === ADAPTIVE_THEME_ID
                                  ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)]'
                                  : 'opacity-85 hover:opacity-100'
                              )}
                              style={{ backgroundColor: accent }}
                            >
                              <Sparkles size={15} style={{ color: getOnPrimary(accent) }} />
                            </button>
                          )
                        })()}
                      </Tooltip>
                    </div>
                  </div>
                </SettingCard>

                <BackgroundSettingsCard />

                {/* 界面缩放 */}
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <Scaling size={20} style={{ color: primaryColor }} />
                      界面缩放
                    </h3>
                    <div className="flex items-center gap-3">
                      {UI_SCALE_ORDER.map((id, index) => {
                        const cfg = UI_SCALE_CONFIG[id]
                        const isSelected = uiScale === id
                        return (
                          <Tooltip
                            key={id}
                            label={`${cfg.label} · ${cfg.description}`}
                            side="bottom"
                            align={
                              index === 0
                                ? 'left'
                                : index === UI_SCALE_ORDER.length - 1
                                  ? 'right'
                                  : 'center'
                            }
                          >
                            <button
                              type="button"
                              onClick={() => setUiScale(id)}
                              aria-label={`界面缩放 ${cfg.label}`}
                              aria-pressed={isSelected}
                              className={cn(
                                'm3-state gravity-press-soft w-9 h-9 rounded-full flex items-center justify-center',
                                'bg-[var(--surface-2)] transition-transform duration-300 ease-[cubic-bezier(0.34,1.32,0.64,1)]',
                                'hover:scale-110 active:scale-95',
                                isSelected
                                  ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--surface-1)]'
                                  : 'opacity-85 hover:opacity-100'
                              )}
                            >
                              <span
                                className="font-bold leading-none"
                                style={{
                                  color: isSelected ? primaryColor : '#a1a1aa',
                                  fontSize: `${Math.round(16 * cfg.zoom)}px`,
                                }}
                              >
                                A
                              </span>
                            </button>
                          </Tooltip>
                        )
                      })}
                      <span className="ml-1 text-xs text-zinc-500">
                        {UI_SCALE_CONFIG[uiScale].label} · {UI_SCALE_CONFIG[uiScale].description}
                      </span>
                    </div>
                  </div>
                </SettingCard>

                {/* 语言：英语模式先占位，功能尚未开发；悬停停留后给一句调侃提示 */}
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <Languages size={20} style={{ color: primaryColor }} />
                      语言
                    </h3>
                    <SettingRow title="英语模式" description="English mode · 暂未开放，先占个位">
                      <Tooltip
                        label="这么装 你也要学English？"
                        side="top"
                        align="right"
                        delay={900}
                        className="p-2 -m-2"
                      >
                        <button
                          type="button"
                          aria-label="英语模式（暂未开放）"
                          aria-disabled="true"
                          onClick={() => toast('英语模式还没开发，先占个位')}
                          className={cn(
                            buttonSecondaryClass,
                            '!h-9 !px-3.5 !text-xs opacity-75 hover:opacity-100'
                          )}
                        >
                          <span className="font-semibold tracking-[0.02em]">English</span>
                          <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] text-zinc-400">
                            即将推出
                          </span>
                        </button>
                      </Tooltip>
                    </SettingRow>
                  </div>
                </SettingCard>

                {/* 播放选项：Gapless / ReplayGain / 输出设备 */}
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <Volume2 size={20} style={{ color: primaryColor }} />
                      播放
                    </h3>
                    <div className="space-y-3">
                      <SettingRow
                        title="无缝播放（Gapless）"
                        description="下一首提前解码并在当前曲目结束时无缝接上；暂停后恢复会自动重新预解码"
                      >
                        <ToggleSwitch
                          checked={gaplessEnabled}
                          onChange={handleToggleGapless}
                          disabled={playbackBusy}
                          color={primaryColor}
                          label="无缝播放"
                        />
                      </SettingRow>
                      <SettingRow
                        title="ReplayGain 响度对齐"
                        description="读取歌曲的 ReplayGain 标签自动修正音量差异（无标签的歌曲保持原音量）"
                      >
                        <div className="flex items-center gap-1.5">
                          {(['off', 'track', 'album'] as const).map((mode) => {
                            const active = replayGainMode === mode
                            const label =
                              mode === 'off' ? '关闭' : mode === 'track' ? '按曲目' : '按专辑'
                            return (
                              <button
                                key={mode}
                                type="button"
                                disabled={playbackBusy}
                                aria-pressed={active}
                                onClick={() => handleChangeReplayGain(mode)}
                                className={cn(
                                  'm3-state gravity-press-soft px-3 h-7 rounded-full text-xs transition-colors',
                                  active
                                    ? 'font-semibold'
                                    : 'bg-[var(--surface-1)] text-zinc-400 border border-[color:var(--hairline)] hover:text-white'
                                )}
                                style={
                                  active
                                    ? {
                                        backgroundColor: primaryColor,
                                        color: getOnPrimary(primaryColor),
                                      }
                                    : undefined
                                }
                              >
                                {label}
                              </button>
                            )
                          })}
                        </div>
                      </SettingRow>
                      <SettingRow
                        title="音频输出设备"
                        description="切换后正在播放的歌曲会从当前位置在新设备上继续"
                      >
                        <div className="flex items-center gap-2">
                          <select
                            aria-label="音频输出设备"
                            value={outputDevice}
                            disabled={playbackBusy}
                            onChange={(e) => void handleChangeOutputDevice(e.target.value)}
                            className="bg-[var(--surface-1)] text-white text-xs rounded-[10px] border border-[color:var(--hairline)] px-2.5 py-1.5 max-w-[190px] outline-none focus:border-white/30 disabled:opacity-50"
                          >
                            <option value="">系统默认</option>
                            {outputDevices.map((device) => (
                              <option key={device.id} value={device.id}>
                                {device.name}
                                {device.is_default ? '（默认）' : ''}
                              </option>
                            ))}
                          </select>
                          <Tooltip label="刷新输出设备列表" side="top" align="right">
                            <button
                              type="button"
                              onClick={() => void handleRefreshOutputDevices()}
                              disabled={playbackBusy}
                              aria-label="刷新输出设备列表"
                              className={cn(
                                buttonSecondaryClass,
                                '!px-2.5 !py-1.5 hover:scale-105 active:scale-95'
                              )}
                            >
                              <RefreshCw size={14} />
                            </button>
                          </Tooltip>
                        </div>
                      </SettingRow>
                    </div>
                  </div>
                </SettingCard>

                {/* 系统集成：托盘 / 开机自启 */}
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <Monitor size={20} style={{ color: primaryColor }} />
                      系统集成
                    </h3>
                    <div className="space-y-3">
                      <SettingRow
                        title="关闭窗口时最小化到托盘"
                        description="开启后点关闭按钮只隐藏主窗口；从系统托盘菜单可重新显示、控制播放或彻底退出"
                      >
                        <ToggleSwitch
                          checked={closeToTray}
                          onChange={() => void handleToggleCloseToTray()}
                          disabled={systemBusy !== null}
                          color={primaryColor}
                          label="关闭到托盘"
                        />
                      </SettingRow>
                      <SettingRow
                        title="开机自动启动"
                        description="登录系统后自动启动 JlocalMusic（macOS 写入用户 LaunchAgents，Windows 写入当前用户启动项）"
                      >
                        <ToggleSwitch
                          checked={autostart}
                          onChange={() => void handleToggleAutostart()}
                          disabled={systemBusy !== null}
                          color={primaryColor}
                          label="开机自启"
                        />
                      </SettingRow>
                      <p className="text-[11px] text-zinc-600 flex items-center gap-1.5">
                        <Power size={12} />
                        系统媒体键（播放 / 暂停、上一首、下一首）与锁屏 /
                        控制中心「正在播放」默认开启
                      </p>
                    </div>
                  </div>
                </SettingCard>

                {/* 曲库维护：备份恢复、缺失歌曲、文件夹监听 */}
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <Library size={20} style={{ color: primaryColor }} />
                      曲库维护
                    </h3>
                    <div className="space-y-3">
                      <SettingRow
                        title="自动监听音乐文件夹"
                        description="每 10 秒轻量检查文件夹变化，新增或删除音频后自动刷新曲库（不常驻全量扫描）"
                      >
                        <ToggleSwitch
                          checked={folderWatch}
                          onChange={() => void handleToggleFolderWatch()}
                          disabled={systemBusy !== null}
                          color={primaryColor}
                          label="自动监听音乐文件夹"
                        />
                      </SettingRow>
                      <SettingRow
                        title="曲库备份 / 恢复"
                        description="导出歌单、喜欢、隐藏、播放次数与历史为 JSON；恢复时可手动指定主文件夹与副文件夹，支持 Windows ↔ macOS 迁移"
                      >
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleExportBackup()}
                            disabled={backupBusy}
                            className={cn(
                              buttonSecondaryClass,
                              '!px-3 !py-1.5 hover:scale-105 active:scale-95'
                            )}
                          >
                            <Save size={14} />
                            导出备份
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePickBackup()}
                            disabled={backupBusy}
                            className={cn(
                              buttonSecondaryClass,
                              '!px-3 !py-1.5 hover:scale-105 active:scale-95'
                            )}
                          >
                            <Upload size={14} />
                            恢复备份
                          </button>
                        </div>
                      </SettingRow>
                      {backupPreview && (
                        <div
                          data-testid="backup-restore-panel"
                          className="rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-0)] p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white">
                                恢复备份 v{backupPreview.app_version}
                              </p>
                              <p className="text-[11px] text-zinc-500 mt-1 break-all">
                                {backupPreview.total_songs} 首歌曲 · 歌单{' '}
                                {backupPreview.playlist_count} 个 · 喜欢 {backupPreview.liked_count}{' '}
                                首
                                {backupPreview.exported_at
                                  ? ` · 导出于 ${new Date(backupPreview.exported_at).toLocaleString('zh-CN')}`
                                  : ''}
                              </p>
                              <p
                                className="text-[11px] text-zinc-600 mt-0.5 truncate"
                                title={backupPreview.music_folder}
                              >
                                旧主文件夹：{backupPreview.music_folder || '未知'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={closeBackupPreview}
                              disabled={backupBusy}
                              aria-label="取消恢复"
                              className="m3-state gravity-press w-7 h-7 rounded-full flex items-center justify-center text-zinc-500 hover:text-white bg-white/[0.06] flex-shrink-0"
                            >
                              <X size={14} />
                            </button>
                          </div>

                          <div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-xs text-zinc-300">新主文件夹（必选）</span>
                              <button
                                type="button"
                                onClick={() => void handlePickRestorePrimary()}
                                disabled={backupBusy}
                                className="m3-state gravity-press-soft px-2.5 h-7 rounded-full text-[11px] bg-white/[0.06] text-zinc-300 hover:text-white flex-shrink-0"
                              >
                                <Folder size={12} className="inline mr-1 -mt-0.5" />
                                手动选择
                              </button>
                            </div>
                            <p
                              className={cn(
                                'mt-1.5 text-[12px] px-3 py-2 rounded-[10px] bg-[var(--surface-1)] border border-[color:var(--hairline)] break-all',
                                restorePrimary ? 'text-zinc-200' : 'text-zinc-600'
                              )}
                              title={restorePrimary}
                            >
                              {restorePrimary || '尚未选择主文件夹'}
                            </p>
                          </div>

                          {restoreSecondaries.length > 0 && (
                            <div className="space-y-2">
                              <p className="text-xs text-zinc-300">
                                副文件夹（按备份记录逐个手动找）
                              </p>
                              {restoreSecondaries.map((item, index) => (
                                <div
                                  key={`${item.name}-${index}`}
                                  className="rounded-[10px] bg-[var(--surface-1)] border border-[color:var(--hairline)] p-2.5"
                                >
                                  <div className="flex items-center justify-between gap-3">
                                    <div className="min-w-0">
                                      <p className="text-[12px] text-zinc-200 truncate">
                                        副文件夹「{item.name}」
                                      </p>
                                      <p
                                        className="text-[10px] text-zinc-600 truncate mt-0.5"
                                        title={item.oldTarget}
                                      >
                                        旧位置：{item.oldTarget || '未知'}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => void handlePickRestoreSecondary(index)}
                                      disabled={backupBusy}
                                      className="m3-state gravity-press-soft px-2.5 h-7 rounded-full text-[11px] bg-white/[0.06] text-zinc-300 hover:text-white flex-shrink-0"
                                    >
                                      选择新位置
                                    </button>
                                  </div>
                                  <p
                                    className={cn(
                                      'mt-2 text-[11px] break-all',
                                      item.target ? 'text-zinc-300' : 'text-amber-400/80'
                                    )}
                                    title={item.target}
                                  >
                                    {item.target || '未选择（对应歌曲将无法匹配）'}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-3">
                            <p className="text-[10px] text-zinc-600 leading-relaxed">
                              恢复时会扫描所选文件夹，并按相对路径重新关联喜欢 / 歌单 / 播放次数 /
                              历史；当前曲库数据会被覆盖。
                            </p>
                            <button
                              type="button"
                              onClick={() => void handleConfirmRestore()}
                              disabled={backupBusy || !restorePrimary.trim()}
                              className={cn(
                                buttonPrimaryClass,
                                '!px-3 !py-1.5 hover:scale-105 active:scale-95 flex-shrink-0 disabled:opacity-40'
                              )}
                              style={{
                                backgroundColor: primaryColor,
                                color: getOnPrimary(primaryColor),
                              }}
                            >
                              {backupBusy ? '恢复中…' : '开始恢复'}
                            </button>
                          </div>
                        </div>
                      )}
                      <SettingRow
                        title="缺失歌曲重定位"
                        description={
                          missingSongs === null
                            ? '检查曲库中已不在磁盘上的歌曲，可在新目录中重新匹配并保留喜欢 / 歌单 / 播放次数与历史'
                            : missingSongs.length === 0
                              ? '未发现缺失歌曲'
                              : `发现 ${missingSongs.length} 首缺失歌曲（如「${missingSongs[0].title}」），可选择新位置重新匹配`
                        }
                      >
                        <div className="flex items-center gap-2">
                          {missingSongs !== null && missingSongs.length > 0 && (
                            <button
                              type="button"
                              onClick={() => void handleRelocateMissingSongs()}
                              disabled={missingBusy || backupBusy}
                              className={cn(
                                buttonPrimaryClass,
                                '!px-3 !py-1.5 hover:scale-105 active:scale-95'
                              )}
                              style={{
                                backgroundColor: primaryColor,
                                color: getOnPrimary(primaryColor),
                              }}
                            >
                              <Search size={14} />
                              重新定位…
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleCheckMissingSongs()}
                            disabled={missingBusy || backupBusy}
                            className={cn(
                              buttonSecondaryClass,
                              '!px-3 !py-1.5 hover:scale-105 active:scale-95'
                            )}
                          >
                            <Search size={14} className={cn(missingBusy && 'animate-pulse')} />
                            {missingSongs === null ? '检查' : '重新检查'}
                          </button>
                        </div>
                      </SettingRow>
                      <SettingRow title="播放历史" description="清空所有播放记录">
                        <button
                          onClick={handleClearPlayHistory}
                          disabled={loading}
                          className={buttonDangerClass}
                        >
                          清空
                        </button>
                      </SettingRow>
                      <SettingRow title="隐藏列表" description="恢复所有隐藏的歌曲">
                        <button
                          onClick={handleClearHiddenSongs}
                          disabled={loading}
                          className={buttonDangerClass}
                        >
                          清空
                        </button>
                      </SettingRow>
                    </div>
                  </div>
                </SettingCard>

                {/* 关于 */}
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <Info size={20} className="text-blue-400" />
                      关于
                    </h3>
                    <div className="space-y-3 text-sm">
                      <div className="flex gap-2">
                        <span className="text-zinc-600 w-20">应用名称</span>
                        <span className="text-white font-medium">JlocalMusic</span>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-zinc-600 w-20">版本</span>
                        <span className="text-white">v{APP_CONFIG.version}</span>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-zinc-600 w-20">技术栈</span>
                        <span className="text-white">Rust + Tauri 2 + React 19</span>
                      </div>

                      {/* 项目地址 */}
                      <div className="pt-2">
                        <a
                          href={APP_CONFIG.repository}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="m3-state inline-flex items-center gap-2 px-4 h-10 rounded-full bg-white/[0.06] text-zinc-300 hover:text-white text-sm"
                        >
                          <Github size={16} />
                          <span>GitHub 项目主页</span>
                          <ExternalLink size={12} />
                        </a>
                      </div>

                      {/* 检查更新 */}
                      <div className="pt-1" data-testid="update-section">
                        {!updateInfo ? (
                          <button
                            onClick={() => checkUpdate(true)}
                            disabled={isChecking}
                            className={cn(
                              'inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all',
                              'bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white'
                            )}
                          >
                            <RefreshCw size={16} className={cn(isChecking && 'animate-spin')} />
                            {isChecking ? '检查中...' : '检查更新'}
                          </button>
                        ) : updateInfo.hasUpdate ? (
                          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <Sparkles size={16} className="text-yellow-400" />
                              <span className="text-white font-medium">
                                发现新版本 v{updateInfo.latestVersion}
                              </span>
                              <span className="text-zinc-600">
                                (当前 v{updateInfo.currentVersion})
                              </span>
                              {updateInfo.isPrerelease && (
                                <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300">
                                  预发布
                                </span>
                              )}
                              {updateInfo.source === 'tag' && (
                                <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10 text-zinc-400">
                                  Git Tag
                                </span>
                              )}
                            </div>
                            {updateInfo.releaseNotes && (
                              <div className="max-h-28 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-[var(--surface-0)] px-3 py-2 text-xs leading-relaxed text-zinc-400">
                                {updateInfo.releaseNotes}
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              <a
                                href={updateInfo.releaseUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={cn(
                                  'm3-state inline-flex items-center gap-2 px-5 h-10 rounded-full text-[13px] font-semibold active:scale-[0.98]'
                                )}
                                style={{
                                  backgroundColor: primaryColor,
                                  color: getOnPrimary(primaryColor),
                                }}
                              >
                                <Download size={16} />
                                前往下载
                              </a>
                              <button
                                onClick={() => checkUpdate(true)}
                                disabled={isChecking}
                                className="m3-state inline-flex items-center gap-2 px-4 h-10 rounded-full text-sm text-zinc-400 hover:text-white bg-white/[0.06]"
                              >
                                <RefreshCw size={14} className={cn(isChecking && 'animate-spin')} />
                                {isChecking ? '检查中...' : '重新检查'}
                              </button>
                              <button
                                onClick={clearUpdateInfo}
                                className="m3-state inline-flex items-center gap-2 px-4 h-10 rounded-full text-sm text-zinc-400 hover:text-white bg-white/[0.06]"
                              >
                                忽略
                              </button>
                            </div>
                            {updateInfo.publishedAt && (
                              <p className="text-xs text-zinc-600">
                                发布于{' '}
                                {new Date(updateInfo.publishedAt).toLocaleDateString('zh-CN')}
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-500">
                            <CheckCircle size={16} className="text-green-400" />
                            <span>已是最新版本 v{updateInfo.currentVersion}</span>
                            <button
                              onClick={() => checkUpdate(true)}
                              disabled={isChecking}
                              className="inline-flex items-center gap-1 text-xs text-zinc-600 hover:text-zinc-400 ml-2 disabled:opacity-50"
                            >
                              <RefreshCw size={12} className={cn(isChecking && 'animate-spin')} />
                              {isChecking ? '检查中...' : '重新检查'}
                            </button>
                          </div>
                        )}
                        {updateError && (
                          <p className="text-xs text-red-400 mt-1">检查更新失败：{updateError}</p>
                        )}
                      </div>

                      <p className="text-zinc-600 pt-2">
                        本地音乐播放器，支持歌词、mini 模式与 AI 白名单控制。
                      </p>
                    </div>
                  </div>
                </SettingCard>

                {/* 更新与数据保护 */}
                <SettingCard>
                  <div className="p-6" data-testid="data-protection-card">
                    <h3 className={sectionTitleClass}>
                      <ShieldCheck size={20} className="text-emerald-400" />
                      更新与数据保护
                    </h3>
                    <div className="space-y-3 text-sm">
                      <p className="text-zinc-400 leading-relaxed">
                        检测到新版本时只提示、不自动安装。安装新版本（版本号变化或有数据库结构迁移）前，会先自动备份现有曲库数据；如果迁移失败，会隔离异常数据库并尝试恢复最近一份自动备份。
                      </p>
                      <div className="flex gap-2">
                        <span className="text-zinc-600 w-20 shrink-0">备份位置</span>
                        <span className="text-zinc-400 break-all">
                          {dataStatus?.backup_dir ?? '音乐文件夹/.jlocal/backups'}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-zinc-600 w-20 shrink-0">最近备份</span>
                        <span className="text-zinc-400 break-all">
                          {latestDataBackup
                            ? `${latestDataBackup.file_name}（${formatBackupSize(latestDataBackup.size_bytes)}，${latestDataBackup.created_at}）`
                            : '暂无备份'}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-600">
                        {dataStatus?.auto_backup_enabled === false
                          ? '自动备份未开启'
                          : `升级前自动备份已开启 · 自动保留最近 ${dataStatus?.keep_count ?? 8} 份 · 手动备份不参与轮转`}
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          onClick={handleBackupDatabaseNow}
                          disabled={dataBackupBusy}
                          className="m3-state inline-flex items-center gap-2 px-4 h-9 rounded-full bg-white/[0.06] text-zinc-300 hover:text-white text-sm disabled:opacity-50"
                        >
                          <Save size={15} />
                          {dataBackupBusy ? '备份中...' : '立即备份'}
                        </button>
                        <button
                          onClick={handleOpenBackupFolder}
                          disabled={dataFolderBusy}
                          className="m3-state inline-flex items-center gap-2 px-4 h-9 rounded-full bg-white/[0.06] text-zinc-300 hover:text-white text-sm disabled:opacity-50"
                        >
                          <FolderOpen size={15} />
                          打开备份目录
                        </button>
                      </div>
                    </div>
                  </div>
                </SettingCard>

                {/* 版本历史 */}
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <FileText size={20} className="text-green-400" />
                      版本历史
                    </h3>
                    <div className="space-y-4 text-sm max-h-80 overflow-y-auto">
                      {VERSION_HISTORY.map((entry) => (
                        <div
                          key={entry.version}
                          className="border-l-2 pl-4"
                          style={{ borderLeftColor: primaryColor }}
                        >
                          <p className="text-white font-medium">{entry.version}</p>
                          <p className="text-xs text-zinc-600 mb-2">{entry.date}</p>
                          <ul className="space-y-1 text-zinc-500">
                            {entry.changes.map((change, i) => (
                              <li key={i}>{change}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                      {BRIEF_VERSION_HISTORY.map((entry) => (
                        <div
                          key={entry.version}
                          className="border-l-2 border-[color:var(--hairline)] pl-3"
                        >
                          <span className="text-zinc-500 text-xs">{entry.version}</span>
                          <span className="text-zinc-700 text-xs ml-2">— {entry.description}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </SettingCard>
              </motion.div>
            )}

            {activeTab === 'logs' && (
              <motion.div
                key="logs"
                initial={{ opacity: 0, y: 12, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                className="space-y-6"
              >
                <SettingCard>
                  <div className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className={sectionTitleClass}>
                        <FileText size={20} className="text-blue-400" />
                        日志管理
                      </h3>
                      <div className="flex flex-wrap justify-end gap-2">
                        <Tooltip
                          label="导出当前日志 + 持久化日志 + 最近崩溃报告到桌面，遇到问题发给助手即可定位"
                          side="bottom"
                          align="center"
                        >
                          <button
                            onClick={handleExportDiagnostics}
                            disabled={exportingDiagnostics}
                            className={buttonSecondaryClass}
                          >
                            <Download size={14} />
                            {exportingDiagnostics ? '导出中...' : '导出诊断'}
                          </button>
                        </Tooltip>
                        <button onClick={handleCopyLogs} className={buttonSecondaryClass}>
                          <Copy size={14} />
                          复制
                        </button>
                        <button onClick={() => loadLogs()} className={buttonSecondaryClass}>
                          <RefreshCw size={14} />
                          刷新
                        </button>
                        <button
                          onClick={handleClearLogs}
                          disabled={loading}
                          className={buttonDangerClass}
                        >
                          <Trash2 size={14} />
                          清空
                        </button>
                      </div>
                    </div>
                    <div className="flex gap-1 p-1 rounded-full bg-[var(--surface-2)] border border-[color:var(--hairline)] mb-4 w-fit">
                      {(['all', 'info', 'error'] as const).map((filter) => (
                        <button
                          key={filter}
                          onClick={() => setLogFilter(filter)}
                          className={cn(
                            'm3-state px-4 h-8 rounded-full text-[12px] font-medium',
                            logFilter === filter
                              ? 'font-semibold'
                              : 'text-zinc-400 hover:text-white'
                          )}
                          aria-pressed={logFilter === filter}
                          style={
                            logFilter === filter
                              ? {
                                  backgroundColor: primaryColor,
                                  color: getOnPrimary(primaryColor),
                                }
                              : undefined
                          }
                        >
                          {filter === 'all' ? '全部' : filter === 'info' ? '信息' : '错误'}
                        </button>
                      ))}
                    </div>
                    {logFilePath && (
                      <p className="text-[11px] text-zinc-500 mb-3 break-all">
                        日志文件：{logFilePath}（重启/崩溃后仍保留，最多轮转一份 5MB 备份）
                      </p>
                    )}
                    <div className="bg-[var(--surface-0)] rounded-lg p-4 max-h-96 overflow-y-auto border border-[color:var(--hairline)]">
                      {logs.length === 0 ? (
                        <div className="text-center py-8 text-zinc-600">暂无日志</div>
                      ) : (
                        <div className="space-y-2">
                          {logs.map((log) => (
                            <div
                              key={log.id}
                              className="flex items-start gap-3 p-3 bg-[var(--surface-2)] rounded-md border border-[color:var(--hairline)]"
                            >
                              <div className="mt-0.5">{getLogIcon(log.level)}</div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1">
                                  <span
                                    className={cn('text-xs font-medium', getLogColor(log.level))}
                                  >
                                    {log.level}
                                  </span>
                                  <span className="text-xs text-zinc-600">
                                    {new Date(log.created_at).toLocaleString('zh-CN')}
                                  </span>
                                </div>
                                <p className="text-sm text-zinc-400 break-words">{log.message}</p>
                                {log.target && (
                                  <p className="text-xs text-zinc-600 mt-1">目标: {log.target}</p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </SettingCard>
              </motion.div>
            )}

            {activeTab === 'debug' && (
              <motion.div
                key="debug"
                initial={{ opacity: 0, y: 12, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                className="space-y-6"
              >
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <Trash2 size={20} className="text-red-400" />
                      数据清除
                    </h3>
                    <p className="text-xs text-zinc-600 mb-4">
                      清除所有历史数据，包括播放历史、喜欢列表、隐藏列表等
                    </p>
                    <div className="space-y-3">
                      <SettingRow
                        title="清除全部历史数据"
                        description="清空播放历史、喜欢列表、隐藏列表、操作日志"
                      >
                        <button
                          onClick={handleClearAllData}
                          disabled={loading}
                          className={cn(
                            buttonDangerClass,
                            'bg-red-500 hover:bg-red-600 text-white'
                          )}
                        >
                          清除全部
                        </button>
                      </SettingRow>
                      <SettingRow title="仅清除播放历史" description="保留喜欢列表和隐藏列表">
                        <button
                          onClick={handleClearPlayHistory}
                          disabled={loading}
                          className={buttonDangerClass}
                        >
                          清除
                        </button>
                      </SettingRow>
                    </div>
                  </div>
                </SettingCard>

                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <AlertCircle size={20} className="text-yellow-400" />
                      操作日志
                    </h3>
                    <p className="text-xs text-zinc-600 mb-4">
                      记录用户操作和后台执行情况，便于排查问题
                    </p>
                    <div className="bg-[var(--surface-0)] rounded-lg p-4 max-h-96 overflow-y-auto border border-[color:var(--hairline)]">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm text-zinc-500">日志记录</span>
                        <div className="flex gap-2">
                          <button
                            onClick={copyDebugLogs}
                            className="m3-state text-xs px-3 h-7 rounded-full bg-white/[0.06] text-zinc-300"
                          >
                            复制
                          </button>
                          <button
                            onClick={clearDebugLogs}
                            className="m3-state text-xs px-3 h-7 rounded-full bg-white/[0.06] text-zinc-300"
                          >
                            清空
                          </button>
                        </div>
                      </div>
                      {operationLogs.length === 0 ? (
                        <div className="text-center py-4 text-zinc-600 text-sm">暂无操作记录</div>
                      ) : (
                        <div className="space-y-1 font-mono text-xs">
                          {operationLogs.map((log, index) => (
                            <div key={index} className="text-zinc-500">
                              [{log.timestamp}] {log.action}
                              {log.detail ? ` - ${log.detail}` : ''}
                              {log.error ? ` [错误: ${log.error}]` : ''}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </SettingCard>
              </motion.div>
            )}

            {activeTab === 'guide' && (
              <motion.div
                key="guide"
                initial={{ opacity: 0, y: 12, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                className="space-y-6"
              >
                {GUIDE_SECTIONS.map((section, index) => (
                  <SettingCard key={section.title}>
                    <div className="p-6">
                      <h3 className={sectionTitleClass}>
                        {index === 0 ? (
                          <BookOpen size={20} style={{ color: primaryColor }} />
                        ) : (
                          <Sparkles size={20} style={{ color: primaryColor }} />
                        )}
                        {section.title}
                      </h3>
                      <ul className="space-y-3.5">
                        {section.items.map((item) => (
                          <li key={item.title} className="flex gap-3">
                            <span
                              className="mt-[7px] h-1.5 w-1.5 rounded-full flex-shrink-0"
                              style={{ backgroundColor: primaryColor }}
                            />
                            <div className="min-w-0">
                              <p className="text-[13px] font-medium text-zinc-200">{item.title}</p>
                              <p className="text-[12px] text-zinc-500 leading-relaxed mt-0.5">
                                {item.desc}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </SettingCard>
                ))}

                <p className="px-1 text-[12px] text-zinc-600">
                  完整的键盘快捷键：按 {MOD_KEY_LABEL} / 打开快捷键帮助。
                </p>
              </motion.div>
            )}

            {activeTab === 'agent' && (
              <motion.div
                key="agent"
                initial={{ opacity: 0, y: 12, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: -8,
                  transition: { duration: 0.16, ease: GRAVITY_IN_EASE },
                }}
                transition={{ duration: 0.34, ease: GRAVITY_EASE }}
                className="space-y-6"
              >
                <SettingCard>
                  <div className="p-6">
                    <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                      <div className="min-w-0">
                        <h3 className={cn(sectionTitleClass, 'mb-1.5')}>
                          <Bot size={20} style={{ color: primaryColor }} />
                          Agent 控制
                        </h3>
                        <p className="text-[12px] text-zinc-500 leading-relaxed">
                          复制下方 Skill 交给 AI，让 AI 通过随软件提供的{' '}
                          <code className="font-mono text-[11px] text-zinc-400">jlocal-cli</code>{' '}
                          控制 JlocalMusic。Skill 已写入本机 CLI 完整路径，应用启动时会自动把 CLI
                          注册到用户 PATH；应用未启动时 CLI
                          会自动唤起并等待界面就绪后再执行命令，代码层只接受固定白名单命令。
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyAgentSkill()}
                        aria-label="复制 Agent Skill"
                        data-agent-skill-copy
                        className={cn(buttonPrimaryClass, 'flex-shrink-0')}
                        style={{
                          backgroundColor: primaryColor,
                          color: getOnPrimary(primaryColor),
                        }}
                      >
                        {agentSkillCopied ? <Check size={15} /> : <Copy size={15} />}
                        {agentSkillCopied ? '已复制' : '复制 Skill'}
                      </button>
                    </div>

                    {agentCliInfo && (
                      <div
                        data-agent-cli-info
                        className="mb-4 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-zinc-500">CLI 可执行文件</span>
                          <span
                            className={cn(
                              'text-[11px]',
                              agentCliInfo.in_path ? 'text-emerald-400' : 'text-amber-400'
                            )}
                          >
                            {agentCliInfo.in_path ? '已注册到 PATH' : '未注册 PATH（使用完整路径）'}
                          </span>
                        </div>
                        <code
                          data-agent-cli-path
                          className="block break-all font-mono text-[11px] text-zinc-300"
                        >
                          {agentCliInfo.path || '未找到随应用分发的 jlocal-cli'}
                        </code>
                        {agentCliInfo.path_entry && (
                          <p className="mt-1 break-all text-[10px] text-zinc-500">
                            PATH 入口：{agentCliInfo.path_entry}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="mb-4 flex items-center justify-between gap-3 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-zinc-200">允许本机 Agent 控制</p>
                        <p className="text-[11px] text-zinc-500 leading-relaxed mt-0.5">
                          开启后仅接受代码层白名单内的 jlocal-cli 命令；关闭后所有控制请求直接拒绝。
                        </p>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className="text-[11px] text-zinc-500">
                          {agentControlEnabled ? '已开启' : '已关闭'}
                        </span>
                        <ToggleSwitch
                          checked={agentControlEnabled}
                          onChange={() => void handleToggleAgentControl()}
                          disabled={agentControlBusy}
                          color={primaryColor}
                          label="允许本机 Agent 控制"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 mb-4">
                      {[
                        '只读查询',
                        '全界面导航 / 歌手 / 专辑 / 歌单',
                        '侧栏 / 队列 / 静音 / 定位',
                        '自动唤起应用',
                        '基础播放控制',
                        '音量 / 进度控制',
                        '播放模式切换',
                        '歌词 / mini 模式',
                        '禁止删除与写入',
                        '不触碰文件与代码',
                        '代码层白名单',
                      ].map((label) => (
                        <span
                          key={label}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--hairline)] bg-[var(--surface-2)] px-3 py-1 text-[11px] text-zinc-300"
                        >
                          <ShieldCheck size={12} style={{ color: primaryColor }} />
                          {label}
                        </span>
                      ))}
                    </div>

                    <div className="rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-0)] p-4 max-h-[360px] overflow-y-auto">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold tracking-[0.08em] text-zinc-500">
                          {AGENT_SKILL_TITLE}
                        </span>
                        <span className="text-[10px] text-zinc-600">SKILL.md</span>
                      </div>
                      <pre
                        data-agent-skill-preview
                        className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-zinc-300 select-text"
                      >
                        {buildAgentSkillText(agentCliInfo?.path)}
                      </pre>
                    </div>

                    <p className="mt-3 text-[11px] text-zinc-600 leading-relaxed">
                      权限范围：只允许打开 / 唤起应用（不关闭、不重启）/
                      查看歌单、搜索、查看歌手与专辑 /
                      切换喜欢、播放历史、本地、专辑、歌手、歌单、已隐藏、设置界面 /
                      进入歌单、歌手或专辑详情 / 播放指定歌曲、歌单、歌手全部歌曲、整张专辑 /
                      播放暂停 / 切歌 / 音量与进度控制（含快进后退） /
                      切换顺序、单曲循环、随机、随机热播模式 / 打开歌词与切换歌词1、歌词2、歌词3 /
                      开关 mini 模式；进入设置界面仅作展示，不能修改任何设置；删除、写入、文件访问、
                      系统命令及其他未列出的操作均在代码层直接拒绝。
                    </p>
                  </div>
                </SettingCard>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* 自定义主题色备选色板：fixed 挂 body，位置紧贴自定义按钮（正下方居中，空间不足翻到正上方） */}
      {customPickerOpen &&
        createPortal(
          <div
            ref={customPickerPanelRef}
            role="dialog"
            aria-label="自定义主题色取色"
            data-no-drag
            className="fixed z-[140] w-[264px] rounded-[20px] border border-white/15 bg-[var(--surface-3)] p-3.5 text-white shadow-[0_24px_60px_-18px_rgba(0,0,0,0.9)] backdrop-blur-xl animate-menu-in"
            style={{ left: customPickerPos.left, top: customPickerPos.top }}
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">自定义主题色</span>
              <span className="flex items-center gap-1.5 text-[11px] tabular-nums text-zinc-400">
                <span
                  aria-hidden="true"
                  className="h-3 w-3 rounded-full border border-white/25"
                  style={{ backgroundColor: customColor || DEFAULT_CUSTOM_COLOR }}
                />
                {(customColor || DEFAULT_CUSTOM_COLOR).toUpperCase()}
              </span>
            </div>
            <div className="grid grid-cols-6 gap-2">
              {CUSTOM_COLOR_PRESETS.map((preset) => {
                const selected = activeCustomColor === preset.value.toLowerCase()
                return (
                  <button
                    key={preset.value}
                    type="button"
                    aria-label={`${preset.name} ${preset.value.toUpperCase()}`}
                    aria-pressed={selected}
                    title={`${preset.name} ${preset.value.toUpperCase()}`}
                    onClick={() => applyCustomThemeColor(preset.value)}
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-full transition-transform duration-200 ease-[cubic-bezier(0.34,1.32,0.64,1)] hover:scale-115 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70',
                      selected && 'ring-2 ring-white ring-offset-2 ring-offset-[#1c1c22]'
                    )}
                    style={{ backgroundColor: preset.value }}
                  >
                    {selected && (
                      <Check
                        size={13}
                        strokeWidth={3}
                        style={{ color: getOnPrimary(preset.value) }}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                )
              })}
            </div>
            <form
              className="mt-3 flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (customHexValid) applyCustomThemeColor(customHexDraft)
              }}
            >
              <input
                type="text"
                value={customHexDraft}
                onChange={(e) => setCustomHexDraft(e.target.value.toUpperCase())}
                maxLength={7}
                spellCheck={false}
                aria-label="自定义主题色十六进制值"
                aria-invalid={!customHexValid}
                placeholder="#8B5CF6"
                className={cn(
                  'h-9 min-w-0 flex-1 rounded-xl border bg-[var(--surface-2)] px-3 text-xs tabular-nums text-white outline-none transition-colors placeholder:text-zinc-600 focus:border-white/50',
                  customHexValid ? 'border-white/15' : 'border-red-400/60'
                )}
              />
              <button
                type="submit"
                disabled={!customHexValid}
                className="h-9 flex-shrink-0 rounded-xl bg-white/12 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:cursor-default disabled:opacity-40"
              >
                应用
              </button>
            </form>
          </div>,
          document.body
        )}
    </div>
  )
}
