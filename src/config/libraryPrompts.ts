/**
 * 设置 → 通用 → 歌曲管理 → 初次使用 里的提示词。
 *
 * 该栏位对老用户同样常驻展示，便于随时复制给 AI：
 * - repair：交给能执行本机文件/网络操作的 AI，处理 FixBox / JfixMusic 覆盖不了的长尾资料问题。
 * - features：交给普通聊天 AI，用来了解 JlocalMusic 的功能与限制。
 *
 * 长期维护约定：
 * 不必每个小版本都改；每累计若干版本，或当软件新增/调整功能、默认设置、支持格式、
 * 目录结构或修复流程时，发版前统一校对并同步更新这两段提示词与设置页说明。
 * Agent 控制 / CLI / Skill 当前临时停用（见 src/config/agentFeature.ts），维护本文件时
 * 不需要再同步 Agent Skill 或为 CLI 兼容补文案。
 * 维护任务记录在任务列表「046 歌曲管理提示词长线维护」与 docs/PROJECT.md「已知待办项」。
 */
import { APP_CONFIG } from './index'
import { IS_PRO_EDITION } from './edition'
import { AGENT_CONTROL_ENABLED } from './agentFeature'
import { IMMERSIVE_STYLE_RANGE_LABEL } from '../utils/lyricsStyle'

export interface LibraryPromptItem {
  id: 'repair' | 'features'
  title: string
  description: string
  prompt: string
}

export interface LibraryPromptContext {
  /** 当前主音乐文件夹；设置页尚未加载完成时为空 */
  primaryFolder?: string
  /** 当前副文件夹（链接名 + 目标路径） */
  secondaryFolders?: ReadonlyArray<{ name: string; target: string }>
}

const EDITION_LABEL = IS_PRO_EDITION ? 'Pro 版' : '普通版'

function joinDataPath(primaryFolder: string): string {
  const trimmed = primaryFolder.replace(/[\\/]+$/, '')
  const separator = trimmed.includes('\\') && !trimmed.includes('/') ? '\\' : '/'
  return `${trimmed}${separator}JlocalData`
}

function buildLibraryLocationSection(context?: LibraryPromptContext): string {
  const primary = context?.primaryFolder?.trim()
  const secondaries = context?.secondaryFolders ?? []
  if (!primary) {
    return `【曲库位置】
设置页尚未提供主音乐文件夹路径。不要猜测路径：先只读查看 JlocalMusic 应用数据目录（identifier com.jlocalmusic.app）下的 library-root 指针文件，或只读查看 <主音乐文件夹>/.jlocal/music.db 的 settings 表 music_folder；副文件夹可通过设置页或 get_secondary_folders 查看。不要修改数据库。`
  }
  const secondaryLines = secondaries.length
    ? secondaries
        .map(
          (folder) =>
            `- 副文件夹 ${folder.name} → ${folder.target}（JlocalData 按主文件夹内链接名「${folder.name}」的路径镜像）`
        )
        .join('\n')
    : '- 副文件夹：无（只处理主音乐文件夹）'
  return `【曲库位置】
- 主音乐文件夹：${primary}
${secondaryLines}
- 权威资料目录：${joinDataPath(primary)}（内含 lyrics/、album_covers/、artist_avatars/）`
}

function buildRepairPrompt(context?: LibraryPromptContext): string {
  return `请帮我修复 JlocalMusic（Windows / macOS 本地音乐播放器）曲库中的长尾资料问题，包括缺少歌词、缺少专辑封面、缺少歌手头像，以及音频或歌词格式异常。

【定位与优先级】
- JlocalMusic 是长期常驻的本地播放器，软件本身不修改歌曲文件，也不依赖任何外部修复工具的运行状态；FixBox / JfixMusic 是可选的一次性外部修复插件，JlocalMusic 为主、FixBox 为从。
- 常规问题（约 95%–98%）：先让我用 FixBox / JfixMusic（1.7.18 及以上）一键处理，它默认只写 JlocalData；只有它覆盖不了的长尾问题、或我明确要求你直接处理时，才由你执行。
- 唯一长期资料契约是主音乐文件夹下的 JlocalData；不要读写 FixBox 的缓存、数据库或自定义目录，也不要要求 JlocalMusic 适配额外格式或反向兼容。

${buildLibraryLocationSection(context)}

【JlocalData 资料规范（必须遵守）】
1. 目录结构：<主音乐文件夹>/JlocalData/{lyrics,album_covers,artist_avatars}，按音频相对主音乐文件夹的路径镜像，保留相对目录与文件名主干、去掉音频扩展名，目标扩展名小写。主音乐文件夹内通过符号链接 / Windows junction 挂载的副文件夹，使用主文件夹内的链接名路径，不使用链接目标的真实路径。
2. 歌词：写入 JlocalData/lyrics/<相对目录>/<音频名主干>.lrc，UTF-8 带时间轴 LRC。已有正常歌词不要覆盖；不要写入音频同目录 .lrc。
3. 专辑封面：写入 JlocalData/album_covers/<相对目录>/<音频名主干>.jpg，JPEG。已有正确封面不要覆盖；不要写入同目录 cover.jpg / folder.jpg。
4. 歌手头像：写入 JlocalData/artist_avatars/<md5(归一化歌手名)>.jpg，300×300 JPEG；归一化规则为只保留 Unicode 字母与数字并转小写。仅在我明确要求补齐时处理，不要为了凑头像随意改歌手标签。
5. 保留用户侧数据：JlocalData/lyrics/<相对目录>/<音频名主干>.offset.json 与翻译歌词 <音频名主干>.<suffix>.lrc 不要创建、修改或删除。替换主歌词时如已有偏移或翻译，请在报告中提示「替换后偏移 / 翻译仍会保留生效」。
6. 禁止读写 JlocalData/.cover-sync-state.json；不要手动改 .jlocal/music.db、旧 .jlocal/ 目录或应用缓存。只写上面约定的 JlocalData 文件；需要改音频内嵌标签 / 歌词 / 封面时，单独列为必须确认项并先备份原文件。

【工作流程（必须遵守）】
1. 先只读检查，不修改、移动、删除或覆盖任何文件，也不改音频标签。
2. 按文件夹分类汇总：缺少歌词、缺少专辑封面、缺少歌手头像、格式异常；列出具体歌曲 / 文件名、匹配依据和准备怎么修。无法确认的翻唱、现场版、多版本、多歌手等单独标出；能交给 FixBox 处理的也标出。
3. 先把完整的问题清单和修复方案发给我，等我明确同意后再执行；未确认前不要写任何文件。
4. 只处理我确认同意的部分；执行中出现新的不确定项先停下来问我，不自行扩大范围。
5. 完成后按文件夹汇报实际写入的 JlocalData 路径与数量、哪些没找到或仍需我确认；提醒我在 JlocalMusic 重新扫描 / 刷新，或在下次启动时吸收外部修改。

【修复内容】
1. 缺少歌词：核验歌名、歌手、专辑、时长后匹配带时间轴 LRC，按上面规则写入 JlocalData；已有翻译 / 偏移文件保留并提示。
2. 缺少专辑封面：按上面规则写入 JlocalData/album_covers；不重新编码音频本体；需要写入音频内嵌封面时另行确认并先备份。
3. 缺少歌手头像：仅在我明确要求时按 md5 规则生成 300×300 JPEG，写入 JlocalData/artist_avatars；不要随意改歌手名或标签。
4. 格式异常：检查扩展名与实际编码不符、歌词乱码、损坏或无法正常播放的音频，先列清单和修复方案，不默认转码。当前构建是${EDITION_LABEL}：${IS_PRO_EDITION ? '已包含 WMA / APE / TAK / MPC / WV / TTA 扩展格式回退，并可在「设置 → 调试 → 开发者模式 → Pro 扩展格式」按开关逐个启停这些格式与 MKA、AC-3 / E-AC-3 / DTS / DTS-HD 裸流（实验性，默认关闭），但 WVC、TrueHD（.thd）等格式仍不保证可直接播放' : '不包含 Pro 扩展格式与 FFmpeg 后端，WMA / APE / TAK / MPC / WV / TTA / MKA / AC-3 / E-AC-3 / DTS / DTS-HD 等格式需要 Pro 版或外部转码'}。NCM 等支持内置解密的加密格式会直接显示并播放，不要当作格式异常；其他加密格式若在 JlocalMusic 中显示为不支持，先确认是否需要外部工具处理。需要转码时在报告里写清目标格式、输出位置、是否保留原文件及依赖工具，等我确认后再做；修复或转换前先把原文件备份到音乐文件夹之外或 .jlocal/backups，不要删除原文件。

【安全要求】
- 不删除、不移动原始音频文件；不要改 .jlocal/music.db、.cover-sync-state.json、偏移或翻译文件。
- 修改音频标签、内嵌封面或转换格式前先备份并单独确认；已有且正确的内容不要覆盖。
- 未得到我明确同意前不写入；不确定的匹配一律先问；不要假报写入成功。`
}

function buildFeaturesPrompt(): string {
  return `你是一名熟悉本地音乐播放器 JlocalMusic 的助手。下面是我正在使用的 JlocalMusic ${APP_CONFIG.version}（${EDITION_LABEL}）功能清单。请只根据这份清单回答我「JlocalMusic 有没有 XX 功能 / 能不能做 XX / 该怎么用」：
- 先给结论，再给使用路径或快捷键；
- 清单里没有明确写到的内容，回答「不确定」或「不支持」，不要编造；
- 如果我问的是某种任务，请说明用清单里的哪些功能组合可以实现，以及哪些步骤需要外部工具或执行型 AI 协助。

【软件定位】
JlocalMusic 是用 Tauri 2 编写的 Windows / macOS 本地音乐播放器，不需要账号，界面支持中文 / 英文。主界面为左侧导航（喜欢 / 歌单 / 本地 / 专辑 / 历史 / 隐藏，底部设置）+ 内容区 + 底部播放栏 + 播放队列浮层，支持 React Mini 与 macOS 原生 SwiftUI Mini；普通版与 Pro 版版本号一致、可同机并存，共用同一主音乐文件夹曲库、.jlocal/music.db 与 JlocalData 资料。

【当前构建与版本差异】
- 当前构建是${EDITION_LABEL}，当前版本 ${APP_CONFIG.version}。
- ${
    IS_PRO_EDITION
      ? 'Pro 版在标准版基础上额外开放全屏歌词样式 4 与 Apple 原生歌词样式 7，支持 WMA / APE / TAK / MPC / WV / TTA 等扩展格式回退，并可在「设置 → 调试 → 开发者模式 → Pro 扩展格式」按运行时开关逐个启停上述格式与 MKA、AC-3 / E-AC-3 / DTS / DTS-HD 裸流（实验性，默认关闭），并提供「Mac 液态玻璃」整屏主题与液态玻璃质感开关；普通版保留全屏歌词样式 1–3 与 6，不编译 FFmpeg 后端与 Pro 扩展格式。'
      : '普通版保留全屏歌词样式 1–3 与 6（Apple DOM 扫光），不编译 FFmpeg 后端与 Pro 扩展格式；全屏歌词样式 4、7、扩展格式回退与玻璃背景主题需使用 Pro 版。'
  }两端主体功能与版本号一致，WVC 仍不支持。

【支持的功能】
- 曲库：主音乐文件夹 + 多个副文件夹，支持多选批量导入、重新扫描与可选的音乐文件夹自动监听；「本地」显示可见歌曲与播放次数，「喜欢」「历史」「隐藏」独立成页；支持多选批量喜欢 / 取消喜欢、隐藏 / 恢复、加入歌单与播放队列。
- 音频格式：常见本地音频格式支持 MP3、FLAC、WAV、OGG、OGA、AAC、M4A、ALAC、DSF/DFF/DSD、AIFF、Opus、CAF 等；NCM 支持内置解密，首次导入后会正常显示在曲库中并可直接播放；其他加密格式以及当前构建不支持的格式（普通版的 WMA / APE / TAK / MPC / WV / TTA / MKA / AC-3 / E-AC-3 / DTS / DTS-HD、两版的 WVC 与 TrueHD .thd 等）会进入隐藏列表并在歌名后标注「格式不支持」，需要 Pro 版或外部工具处理。Pro 版的 WMA / APE / TAK / MPC / WV / TTA 默认开启、MKA 与 AC-3 / E-AC-3 / DTS / DTS-HD 裸流默认关闭，可在「设置 → 调试 → 开发者模式 → Pro 扩展格式」中按需调整；关闭某个格式后对应歌曲会按不支持格式处理。
- 播放：四档播放模式（顺序 / 单曲循环 / 随机 / 随机热播）；无缝播放（Gapless）、ReplayGain 响度对齐、音频输出设备切换；统一的播放队列，支持筛选、移除、调整顺序、清空撤销与仅保留当前，歌曲右键可选择「下一首播放」或「加入播放队列」。
- 搜索与快捷键：全局搜索（⌘K / Ctrl+K）覆盖歌曲 / 专辑 / 歌手 / 歌单，各页面搜索框支持中英文、拼音全拼 / 首字母与多关键词；常用快捷键：Space 播放 / 暂停，⌘/Ctrl + ← / → 上一首 / 下一首，← / → 快退 / 快进 5 秒，↑ / ↓ 音量 ±10%，⌘/Ctrl + F 聚焦当前搜索，⌘/Ctrl + L 歌词，⌘/Ctrl + Shift + M 进入 / 退出 mini，⌘/Ctrl + , 打开设置，⌘/Ctrl + / 查看快捷键帮助。
- 歌单：歌单页末尾的虚线占位卡可新建歌单；支持重命名、复制、删除、自定义封面、M3U 导入 / 导出，卡片可按住拖动排序；歌单详情支持搜索、排序、添加与移除歌曲，封面、信息头与左侧列表支持右键基础操作（不含前移 / 后移一位）。
- 专辑与歌手：「专辑」页默认先展示「歌手」，可切换到「专辑」；支持搜索、排序、进入详情、歌手头像匹配、为歌手更换封面；专辑、歌手详情页的封面、信息头与左侧列表支持右键菜单；当前专辑封面主色可作为主题色；专辑封面已做去重与统一缓存路径，减少重复读取与内存占用。
- 歌词：优先读取 JlocalData/lyrics 下的外挂歌词，其次音频同目录同名 .lrc，最后是内嵌歌词；支持翻译歌词与偏移侧车（粗调 0.5 秒 / 细调 0.1 秒，最多 ±5 秒，按歌曲独立记忆）；普通歌词页和全屏歌词样式（${IMMERSIVE_STYLE_RANGE_LABEL}），右键歌词区域可切换样式与调字号，点击歌词行可跳转。
- mini 模式：点左上角 Logo 或按快捷键收成悬浮专辑卡片；Windows / macOS 冷启动默认直接进入 Mini 并恢复上次位置，原生 Mini 不可用时回退 React Mini；悬停显示歌名、播控与进度，专辑框内滚轮可调节播放进度；右键菜单可显示三行歌词或「正在播放列表」（正在播放列表每次进入 mini 默认收起，需要时再显示）、返回主界面等；窗口可在 240–800 范围缩放并记忆尺寸，双击封面或点右上角按钮返回主界面。
- 外观：${
    IS_PRO_EDITION
      ? '六档背景（平面 1/2、渐变 1/2、模糊 1/2）与「Mac 液态玻璃」整屏背景主题，另有独立的液态玻璃质感开关；新用户默认「渐变 1」、液态玻璃关闭、主题色「随专辑」、Logo 跟随主题色开启、界面缩放 1.0×、关闭窗口默认最小化到托盘；主题色支持预设 / 自定义 / 自由选色 / 随专辑，界面缩放九档（0.7×–1.3×），支持中文 / 英文；平面主题默认隐藏，macOS 原生材质与原生 Mini 默认开启，可在「调试 → 开发者模式」的隐藏功能开关中查看和调整（开发者模式只控制开关显示）。'
      : '四档基础背景（渐变 1/2、模糊 1/2）；新用户默认「渐变 1」、主题色「随专辑」、Logo 跟随主题色开启、界面缩放 1.0×、关闭窗口默认最小化到托盘；主题色支持预设 / 自定义 / 自由选色 / 随专辑，界面缩放九档（0.7×–1.3×），支持中文 / 英文；macOS 原生材质与原生 Mini 默认开启。'
  }
${
  IS_PRO_EDITION && AGENT_CONTROL_ENABLED
    ? `- AI 控制（Agent）：在「设置 → Agent」开启本机 Agent 控制并复制 Skill 后，AI 可通过随软件提供的 jlocal-cli 在代码层白名单内查歌单 / 搜索 / 查歌手与专辑、切换页面与详情、播放指定歌曲 / 歌单 / 歌手 / 专辑、播放暂停 / 切歌 / 音量进度 / 四档播放模式、切换歌词 / 全屏歌词样式 ${IMMERSIVE_STYLE_RANGE_LABEL} / mini 歌词 / mini「正在播放列表」/ mini 模式 / 侧栏 / 播放队列 / 定位当前，并对正在播放的单曲喜欢 / 取消喜欢 / 隐藏 / 恢复 / 加入已有歌单；应用未启动时可自动唤起。不支持修改设置、删除歌单、操作本地文件或系统命令。
`
    : ''
}- 数据与系统：曲库数据库存放在主音乐文件夹的 .jlocal/music.db；权威资料目录为主音乐文件夹下的 JlocalData/{lyrics,album_covers,artist_avatars}，扫描 / 刷新时可吸收 FixBox / JfixMusic 或手动写入的外部修改；应用数据目录保存音乐文件夹指针、读取缓存与数据库备份；支持曲库备份 / 恢复 / 跨平台迁移、缺失歌曲重定位；系统媒体控制（Windows SMTC / macOS 控制中心与锁屏）、系统托盘、关闭到托盘、开机自启、音频文件关联；提供诊断日志与导出。

【明确不支持或有限制的功能】
- 没有在线音乐流媒体曲库，不需要账号，也没有云同步或在线搜索 / 下载歌曲。
- 软件本身不能修改音频标签、内嵌封面或歌词内容；缺少歌词 / 封面 / 格式异常优先用 FixBox / JfixMusic 一键处理，长尾问题再交给执行型 AI（可在「设置 → 通用 → 歌曲管理 → 初次使用」复制「修复曲库」提示词）。
${
  IS_PRO_EDITION && AGENT_CONTROL_ENABLED
    ? '- AI 控制不支持删除歌单、修改设置、直接操作本地歌曲文件、批量修改歌曲状态或执行任意系统命令。\n'
    : ''
}- 「隐藏」只是软件内过滤，不删除本地歌曲文件。`
}

export function buildLibraryPromptItems(context?: LibraryPromptContext): LibraryPromptItem[] {
  return [
    {
      id: 'repair',
      title: '修复曲库',
      description:
        '复制给执行型 AI：处理 FixBox / JfixMusic 覆盖不了的长尾歌词、封面、头像和格式问题，遵循 JlocalData 规范。',
      prompt: buildRepairPrompt(context),
    },
    {
      id: 'features',
      title: '了解软件功能',
      description: `复制给普通 AI：了解 JlocalMusic 当前 ${APP_CONFIG.version}（${EDITION_LABEL}）的功能、用法与限制。`,
      prompt: buildFeaturesPrompt(),
    },
  ]
}

export const LIBRARY_PROMPT_ITEMS: readonly LibraryPromptItem[] = buildLibraryPromptItems()

export const REPAIR_PROMPT = LIBRARY_PROMPT_ITEMS[0].prompt
export const FEATURES_PROMPT = LIBRARY_PROMPT_ITEMS[1].prompt
