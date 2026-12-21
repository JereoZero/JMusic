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
import { cn } from '../utils/cn'
import { SettingCard, SettingRow, TabButton } from '../components/settings'
import Tooltip from '../components/Tooltip'
import ExpressiveProgress from '../components/ExpressiveProgress'
import { motion, AnimatePresence } from 'framer-motion'
import { GRAVITY_EASE, GRAVITY_IN_EASE } from '../utils/motion'
import { MOD_KEY_LABEL, SHIFT_KEY_LABEL } from '../utils/platform'

interface SettingsViewProps {
  onClose: () => void
}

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
        desc: '在「通用 → 音乐文件夹」里指定主文件夹，可以再挂多个副文件夹；点「重新扫描」把歌曲读进曲库。扫描不限目录层数。',
      },
      {
        title: '播放',
        desc: `单击列表里的任意歌曲开始播放。空格播放 / 暂停，${MOD_KEY_LABEL} ← / ${MOD_KEY_LABEL} → 切歌，← → 快退快进 5 秒，↑ ↓ 调音量；本地音乐列表的「播放次数」列会显示每首歌累计播放次数。`,
      },
      {
        title: '多选与批量操作',
        desc: `点列表左上角「多选」进入多选模式，整行点击即勾选；也可悬停歌曲行点行首复选框，或 ${MOD_KEY_LABEL} 点击单选、${SHIFT_KEY_LABEL} 点击范围多选。选中后可批量喜欢、隐藏、加入歌单或播放队列；加入歌单第一项可直接加入「我喜欢」。`,
      },
      {
        title: '喜欢 / 隐藏',
        desc: '行内的爱心收藏到「我喜欢」，眼睛图标把歌曲隐藏起来 —— 隐藏的歌曲会从本地、我喜欢、历史、歌单、专辑 / 歌手详情中过滤，也不会被加入新的播放队列；可在「已隐藏」里随时取消隐藏。',
      },
      {
        title: '歌单',
        desc: '在「歌单」里新建，点行内的加号或右键菜单把歌曲加进去；歌单详情里可以单首或批量移出。',
      },
      {
        title: '专辑与歌手',
        desc: '「专辑」页顶部可以切换歌手 / 专辑两种浏览方式，每次打开默认优先显示歌手（歌手排在专辑前），并按歌曲数从多到少排序；专辑同歌曲数先按歌手名、再按专辑名排序，点封面进详情。歌曲列表表头可按标题、歌手名、专辑排序；任意列表里点专辑名、歌手名都能直接跳过去，合唱歌曲每位歌手各自可点。',
      },
      {
        title: '拼音搜索',
        desc: '本地、我喜欢、隐藏、历史、专辑 / 歌手和歌单搜索框都支持拼音：输入全拼（如 qingtian）、带空格全拼（qing tian）或首字母（qt / zjl）都能匹配中文歌名、歌手与专辑，原有的中文、英文子串搜索保持不变。',
      },
      {
        title: '歌词',
        desc: '点底栏左下角的封面进歌词页，点歌词行可以跳转；点左侧空白处或按 Esc 退出。底栏也会显示当前唱到的那一句。',
      },
      {
        title: 'mini 模式',
        desc: '点左上角的 JLocal 图标，窗口缩成一张悬浮的专辑图，同时显示三行歌词（上一句 / 当前句 / 下一句），长歌词自动换行；鼠标移上去浮出播放控制（含顺序播放 / 列表循环 / 单曲循环 / 随机热播四档循环切换，与主界面一致），双击封面或点右上角按钮回来；两种模式切换带淡出缩小 + 专辑图弹性落位的小动画。',
      },
    ],
  },
  {
    title: '特色功能',
    items: [
      {
        title: '主题色随专辑变',
        desc: '主题色选「随专辑」后，主色跟着当前歌曲封面的主色走，切歌自动换色；没有封面时回退蓝色。',
      },
      {
        title: '数据存在音乐文件夹里',
        desc: '设置、歌单、喜欢都写在音乐文件夹下的 .jlocal 目录里，软件更新或重装后照样读得到；旧数据首次启动会自动搬过去，原库保留作备份。',
      },
      {
        title: '曲库备份与迁移',
        desc: '设置 → 曲库维护可一键导出 / 恢复歌单、喜欢、隐藏、播放次数与历史；跨 Windows / macOS 恢复时可先预览备份，再手动选择新主文件夹与每个副文件夹的位置，按相对路径重新关联喜欢 / 歌单 / 播放次数 / 历史；音乐文件夹整体搬家后也可用「缺失歌曲重定位」；开启「自动监听音乐文件夹」后新增或删除音频会自动刷新曲库。',
      },
      {
        title: '播放增强',
        desc: '设置 → 播放可开关无缝播放（Gapless：下一首提前解码无缝衔接）、ReplayGain 响度对齐（关闭 / 按曲目 / 按专辑）以及切换音频输出设备（正在播放的歌曲会从当前位置在新设备继续）。',
      },
      {
        title: '系统集成',
        desc: '支持系统媒体键与锁屏 / 控制中心「正在播放」；可开启关闭窗口最小化到托盘、开机自启；把音频文件交给 JlocalMusic 打开（文件关联）会直接播放曲库外的文件。',
      },
      {
        title: '不用先点一下软件',
        desc: '窗口没激活时，鼠标移到按钮上照样有悬停反馈，不用先点一下窗口把焦点抢回来（macOS）。',
      },
      {
        title: '封面按用途分三档清晰度',
        desc: '列表行 112px、播放器 200px、专辑与歌词页 512px，大图不再被拉伸发糊。',
      },
      {
        title: '加密格式直接播',
        desc: '网易云 NCM 不用先转换，内置解密后直接播放并正常读取封面与标签。',
      },
      {
        title: '整窗可拖',
        desc: '侧栏空白、歌词页、mini 卡片都能拖动窗口；可滚动的长列表仍然优先滚动，不会被拖动抢走手势。',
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

// 发布约定：每次版本更新必须在此数组顶部追加/更新本版本条目，
// 同步写入用户可见的更新内容；pre-push 钩子会校验当前版本条目是否存在。
const VERSION_HISTORY: VersionEntry[] = [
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
      '版本号标记为 v1.0.2，重新构建 macOS 桌面 app',
      '1.0.2 追加：侧栏导航与底部按钮之间的空白区域悬停时显示「右键切换菜单栏状态」提示，收起 / 展开状态均可用',
      '1.0.2 追加：底栏左下角拆成独立可点击的封面与歌曲信息两块，封面保留缩放 / 脉冲互动，右侧信息点击进入歌词',
      '1.0.2 追加：添加到歌单浮层、正在播放按钮、顶部与详情页搜索框统一参考底栏专辑色深度；歌词右键字号菜单改为平面纯色，不再使用玻璃效果',
      '1.0.2 追加：文件级右键菜单新增在访达 / 资源管理器中显示、歌曲属性（格式 / 码率 / 路径）、复制歌名-歌手与复制路径；拖放导入歌曲时若不在主目录会自动把所在文件夹添加为副文件夹',
      '1.0.2 追加：歌曲可拖到歌单 / 播放队列 / 下一首播放；歌单支持拖拽排序、复制、M3U 导入导出；移除歌曲、隐藏歌曲、清空队列（含清空接下来 / 仅保留当前）均支持撤销，队列支持筛选',
      '1.0.2 追加：歌曲列表支持方向键 / Home / End / PageUp / PageDown / Shift 扩选 / Enter 播放 / Cmd(Ctrl)+A / Shift+F10 右键菜单；「播放全部」拆分按钮支持 Shift 点击或菜单从头按顺序播放',
      '1.0.2 追加：搜索框支持一键清空与最近搜索；新增 Cmd(Ctrl)+K 全局搜索面板（歌曲 / 专辑 / 歌手 / 歌单）；侧栏新增可见折叠按钮、Ctrl+1–6 切视图、Cmd+, 设置、Cmd+L 歌词、Cmd+Shift+M mini、Alt+←/→ 与鼠标侧键返回前进历史',
      '1.0.2 追加：歌曲 / 歌单 / 歌手右键菜单底色跟随底边栏专辑色（切歌平滑过渡）',
      '1.0.2 追加：清理 1.0.0 之前的版本记录与临时文档，只保留 v1.0.0 及之后版本；Windows 应用图标各尺寸增加圆角透明边角',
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
        !checked && 'bg-zinc-700'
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

export default function SettingsView({ onClose }: SettingsViewProps) {
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<'general' | 'logs' | 'debug' | 'guide'>('general')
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
      <div className="px-6 py-5 flex items-center justify-between hairline-b" data-drag-region>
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
            <TabButton
              active={activeTab === 'guide'}
              onClick={() => setActiveTab('guide')}
              primaryColor={primaryColor}
            >
              介绍
            </TabButton>
          </div>
        </div>
        <Tooltip label="关闭设置" side="bottom" align="right">
          <button
            onClick={onClose}
            className="m3-state p-2.5 rounded-full text-zinc-400 hover:text-white"
            aria-label="关闭设置"
          >
            <X size={20} />
          </button>
        </Tooltip>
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
                              <div className="max-h-28 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-black/20 px-3 py-2 text-xs leading-relaxed text-zinc-400">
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
                        本地音乐播放器，支持 MP3、FLAC、WAV 等格式。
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
            className="fixed z-[140] w-[264px] rounded-[20px] border border-white/15 bg-[#1c1c22]/95 p-3.5 text-white shadow-[0_24px_60px_-18px_rgba(0,0,0,0.9)] backdrop-blur-xl animate-menu-in"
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
                  'h-9 min-w-0 flex-1 rounded-xl border bg-black/30 px-3 text-xs tabular-nums text-white outline-none transition-colors placeholder:text-zinc-600 focus:border-white/50',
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
