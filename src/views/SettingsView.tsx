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
} from 'lucide-react'
import { useState, useEffect, useCallback, useRef } from 'react'
import * as api from '../api/modules'
import { useLibraryStore } from '../stores/libraryStore'
import { confirmDialog } from '../stores/dialogStore'
import { useOperationLogStore, type OperationLog } from '../stores/operationLogStore'
import { useThemeStore, selectPrimaryColor } from '../stores/themeStore'
import { useUiStore, UI_SCALE_CONFIG, UI_SCALE_ORDER, type UiScale } from '../stores/uiStore'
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

/** 主题色块 hover 时的文字简介（色块本身不带文字标签） */
const THEME_HINTS: Record<ThemeId, string> = {
  blue: '蓝色 · 默认配色，清爽耐看',
  orange: '橙色 · 暖一点，长时间听不刺眼',
  neonGreen: '荧光绿 · 对比最强，晚上很跳',
}
const CUSTOM_THEME_HINT = '自定义 · 点一下弹出取色器，颜色随你选'
const ADAPTIVE_THEME_HINT = '随专辑 · 主色跟着当前歌曲封面的主色变，没封面时回退蓝色'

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
        desc: '行内的爱心收藏到「我喜欢」，眼睛图标把歌曲隐藏起来 —— 隐藏的歌曲不出现在任何列表里。',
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
        title: '歌词',
        desc: '点底栏左下角的封面进歌词页，点歌词行可以跳转；点左侧空白处或按 Esc 退出。底栏也会显示当前唱到的那一句。',
      },
      {
        title: 'mini 模式',
        desc: '点左上角的 JLocal 图标，窗口缩成一张悬浮的专辑图，同时显示三行歌词（上一句 / 当前句 / 下一句），长歌词自动换行；鼠标移上去浮出播放控制（含顺序播放 / 单曲循环 / 随机播放三档循环切换，与主界面一致），双击封面或点右上角按钮回来；两种模式切换带淡出缩小 + 专辑图弹性落位的小动画。',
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

interface BriefVersionEntry {
  version: string
  description: string
}

// 发布约定：每次版本更新必须在此数组顶部追加/更新本版本条目，
// 同步写入用户可见的更新内容；pre-push 钩子会校验当前版本条目是否存在。
const VERSION_HISTORY: VersionEntry[] = [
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
      'Windows 适配：独立的 Windows 窗口配置（原生深色标题栏、非透明窗口 + NSIS 当前用户安装包配置）；Segoe UI / 微软雅黑字体栈、滚动条去箭头、Ctrl / Shift 快捷键文案、Windows 路径文件名解析、转换工具 PATH 查找补齐 .exe/.cmd/.bat、.ico 应用图标；mini 模式全平台统一通过 resize 兜底保持 1:1 正方形（移除 macOS NSWindow.setAspectRatio，修复退出原生全屏时 AppKit 因 NaN frame 崩溃的问题）',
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

export default function SettingsView({ onClose }: SettingsViewProps) {
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<'general' | 'logs' | 'debug' | 'guide'>('general')
  const [logs, setLogs] = useState<AppLog[]>([])
  const [logFilter, setLogFilter] = useState<'all' | 'info' | 'error'>('all')
  const [logFilePath, setLogFilePath] = useState('')
  const [exportingDiagnostics, setExportingDiagnostics] = useState(false)
  const [musicFolder, setMusicFolder] = useState<string>('')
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

  // unmount 守卫：async handler 在 await 完成后若组件已卸载，跳过 setState/reset
  // React 18+ 虽不再打印 warning，但显式守卫可避免无意义的渲染与 store 操作
  const mountedRef = useRef(true)
  useEffect(() => {
    return () => {
      mountedRef.current = false
    }
  }, [])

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
      toast.error('清除失败')
      handleError(error, '清除全部数据')
    } finally {
      finishLoading(true)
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
      toast.error('选择文件夹失败')
      handleError(error, '选择主文件夹')
    } finally {
      finishLoading(true)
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
      toast.error('选择文件夹失败')
      handleError(error, '选择二级文件夹')
    } finally {
      finishLoading(true)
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
      toast.error('删除失败')
      handleError(error, '删除副文件夹')
    } finally {
      finishLoading(true)
    }
  }

  const handleRescan = async () => {
    setLoading(true)
    try {
      const result = await api.scanFolder(musicFolder)
      toast.success(formatScanMessage('扫描完成！', result))
      await fetchSongsAfterScan()
    } catch (error) {
      toast.error('扫描失败')
      handleError(error, '重新扫描')
    } finally {
      finishLoading(true)
    }
  }

  const sectionTitleClass =
    'text-[16px] font-semibold text-white mb-4 flex items-center gap-2 tracking-[-0.01em]'
  // M3 Expressive 按钮：全圆角胶囊 + 状态层
  const buttonPrimaryClass = cn(
    'm3-state gravity-press-soft flex items-center gap-2 px-5 h-10 rounded-full text-[13px] font-semibold active:scale-[0.98]'
  )
  const buttonSecondaryClass = cn(
    'm3-state gravity-press-soft flex items-center gap-2 px-4 h-10 rounded-full text-[13px] font-medium',
    'bg-white/[0.06] text-zinc-200 hover:text-white'
  )
  const buttonDangerClass = cn(
    'm3-state gravity-press-soft px-4 h-9 rounded-full text-[13px] font-medium bg-red-500/10 text-red-400'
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
                        <div className="flex items-center justify-between text-xs text-zinc-400">
                          <span>{progressText}</span>
                          {percent > 0 && (
                            <span className="text-zinc-500 tabular-nums">{percent}%</span>
                          )}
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
                      {/* 自定义：点一下立刻应用当前自定义色并弹出取色器 */}
                      <Tooltip label={CUSTOM_THEME_HINT} side="bottom">
                        <label
                          aria-label="自定义主题色"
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
                          <input
                            type="color"
                            value={customColor || DEFAULT_CUSTOM_COLOR}
                            onClick={() => setCustomColor(customColor || DEFAULT_CUSTOM_COLOR)}
                            onChange={(e) => setCustomColor(e.target.value)}
                            className="sr-only"
                            aria-label="选择自定义主题色"
                          />
                        </label>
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
                    <p className="text-[12px] text-zinc-500 mb-4">
                      调整整体字体与 UI 大小，适配不同分辨率 / DPI 屏幕
                    </p>
                    <div className="grid grid-cols-5 gap-2">
                      {UI_SCALE_ORDER.map((id) => {
                        const cfg = UI_SCALE_CONFIG[id]
                        const isSelected = uiScale === id
                        return (
                          <button
                            key={id}
                            onClick={() => setUiScale(id as UiScale)}
                            className={cn(
                              'm3-state p-2.5 rounded-[16px] border',
                              isSelected
                                ? 'border-white/25 bg-white/[0.06]'
                                : 'border-transparent bg-[var(--surface-2)]'
                            )}
                            aria-pressed={isSelected}
                          >
                            <div
                              className="mx-auto mb-1.5 flex items-center justify-center font-bold text-white"
                              style={{
                                color: isSelected ? primaryColor : undefined,
                                fontSize: `${Math.round(16 * cfg.zoom)}px`,
                              }}
                            >
                              A
                            </div>
                            <p
                              className={cn(
                                'text-xs text-center mb-0.5',
                                isSelected ? 'text-white font-medium' : 'text-zinc-500'
                              )}
                            >
                              {cfg.label}
                            </p>
                            <p className="text-[10px] text-center text-zinc-600 leading-tight">
                              {cfg.description}
                            </p>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </SettingCard>

                {/* 数据管理 */}
                <SettingCard>
                  <div className="p-6">
                    <h3 className={sectionTitleClass}>
                      <Trash2 size={20} className="text-red-400" />
                      数据管理
                    </h3>
                    <div className="space-y-3">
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
                      <div className="pt-1">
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
                          <div className="space-y-2">
                            <div className="flex items-center gap-2 text-sm">
                              <Sparkles size={16} className="text-yellow-400" />
                              <span className="text-white">
                                发现新版本 v{updateInfo.latestVersion}
                              </span>
                              <span className="text-zinc-600">
                                (当前 v{updateInfo.currentVersion})
                              </span>
                            </div>
                            <div className="flex gap-2">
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
                          <div className="flex items-center gap-2 text-sm text-zinc-500">
                            <CheckCircle size={16} className="text-green-400" />
                            <span>已是最新版本 v{updateInfo.currentVersion}</span>
                            <button
                              onClick={clearUpdateInfo}
                              className="text-xs text-zinc-600 hover:text-zinc-400 ml-2"
                            >
                              重新检查
                            </button>
                          </div>
                        )}
                        {updateError && <p className="text-xs text-red-400 mt-1">{updateError}</p>}
                      </div>

                      <p className="text-zinc-600 pt-2">
                        本地音乐播放器，支持 MP3、FLAC、WAV 等格式。
                      </p>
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
                        <div key={entry.version} className="border-l-2 border-zinc-800 pl-3">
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
                      <div className="flex gap-2">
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
    </div>
  )
}
