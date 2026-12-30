<div align="center">
  <img src="src-tauri/icons/icon.png" alt="JlocalMusic Logo" width="120"/>
  <h1>JlocalMusic 音乐播放器</h1>
</div>

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Tauri](https://img.shields.io/badge/Tauri-2.0-blue.svg)](https://tauri.app)
[![React](https://img.shields.io/badge/React-19-61dafb.svg)](https://react.dev)

<div align="right">
  <a href="README.md">🇬🇧 English</a>
</div>

一个基于 Tauri 2 + React 19 的本地音乐播放器，专注于简洁、高效的本地音乐管理体验。

## 📦 下载与发布包

最新安装包发布在 [GitHub Releases](https://github.com/JereoZero/JMusic/releases)：

- **macOS（Apple Silicon）**：`JlocalMusic_<version>_aarch64.dmg`
- **Windows（x64）**：`JlocalMusic_<version>_x64-setup.exe`

本地整理发布包时，统一放到仓库根目录的 `out/`（已加入 `.gitignore`，不提交到源码仓库），仅用于上传 GitHub Releases。安装包需在对应系统上构建：macOS 构建 `.dmg`，Windows 构建 NSIS `.exe`；详细流程见 [CONTRIBUTING.md](CONTRIBUTING.md#-版本发布维护者)。

## 📸 界面预览

> 以下截图来自 macOS 版 **v1.5.1**，保留作界面布局参考；部分界面细节与当前 **v1.16.1** 版本不同。

<div align="center">
  <p><b>🎵 主界面</b></p>
  <table>
    <tr>
      <td><img src="screenshots/liked-view.jpg" alt="我喜欢页：当前歌曲高亮、播放全部与正在播放定位，底栏显示同步歌词" width="420"/></td>
      <td><img src="screenshots/local-library.jpg" alt="本地音乐页：歌曲列表、播放次数、多选与搜索" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>我喜欢</b> — 当前歌曲高亮 · 播放全部 · 正在播放定位</sub></td>
      <td align="center"><sub><b>本地音乐</b> — 播放次数 · 多选 · 搜索</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/albums-view.jpg" alt="专辑页：专辑网格、歌手与专辑切换、排序与搜索" width="420"/></td>
      <td><img src="screenshots/artists-view.jpg" alt="歌手页：歌手头像网格、歌曲与专辑数量" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>专辑</b> — 专辑网格 · 歌手 / 专辑切换 · 排序与搜索</sub></td>
      <td align="center"><sub><b>歌手</b> — 歌手头像 · 歌曲 / 专辑数 · 快捷搜索</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/playlists-view.jpg" alt="歌单页：歌单封面网格、歌曲数量与新建歌单" width="420"/></td>
      <td><img src="screenshots/history-view.jpg" alt="播放历史页：当前歌曲置顶、播放历史列表与搜索" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>歌单</b> — 封面网格 · 歌曲数量 · 新建 / 排序</sub></td>
      <td align="center"><sub><b>播放历史</b> — 当前歌曲置顶 · 播放次数 · 搜索</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/hidden-view.jpg" alt="已隐藏页：隐藏歌曲集中管理，可随时恢复" width="420"/></td>
      <td><img src="screenshots/lyrics-page.jpg" alt="歌词界面：封面、歌曲信息与同步歌词，支持字号缩放" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>已隐藏</b> — 隐藏歌曲集中管理 · 随时恢复</sub></td>
      <td align="center"><sub><b>歌词界面</b> — 封面 + 同步歌词 · − / + 字号缩放</sub></td>
    </tr>
  </table>

  <p><b>📀 详情页</b></p>
  <table>
    <tr>
      <td><img src="screenshots/album-detail.jpg" alt="专辑详情：封面、歌曲数、总时长、已喜欢数与曲目列表" width="280"/></td>
      <td><img src="screenshots/artist-detail.jpg" alt="歌手详情：头像、歌曲数、专辑数、播放全部与歌曲列表" width="280"/></td>
      <td><img src="screenshots/playlist-detail.jpg" alt="歌单详情：添加歌曲、导出、重命名、删除与歌曲列表" width="280"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>专辑详情</b> — 播放全部 · 曲目列表</sub></td>
      <td align="center"><sub><b>歌手详情</b> — 专辑数 · 歌曲列表</sub></td>
      <td align="center"><sub><b>歌单详情</b> — 添加歌曲 · 导出 / 管理</sub></td>
    </tr>
  </table>

  <p><b>🎤 全屏歌词样式 1–4</b></p>
  <table>
    <tr>
      <td><img src="screenshots/lyrics-style-1.jpg" alt="全屏歌词样式 1：原版玻璃舞台、黑胶、信息卡与歌词卡" width="420"/></td>
      <td><img src="screenshots/lyrics-style-2.jpg" alt="全屏歌词样式 2：全屏平面、超大当前句与专辑色底" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>样式 1 · 原版</b> — 玻璃舞台 · 黑胶 · 信息卡</sub></td>
      <td align="center"><sub><b>样式 2 · 全屏平面</b> — 超大当前句 · 专辑色底</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/lyrics-style-3.jpg" alt="全屏歌词样式 3：平面特效、序号歌词、聚光高亮与扫光" width="420"/></td>
      <td><img src="screenshots/lyrics-style-4.jpg" alt="全屏歌词样式 4：狂野平面、超大当前句与少量上下文行" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>样式 3 · 平面特效</b> — 序号歌词 · 聚光高亮</sub></td>
      <td align="center"><sub><b>样式 4 · 狂野平面</b> — 超大当前句 · 更少上下文行</sub></td>
    </tr>
  </table>

  <p>
    <img src="screenshots/lyrics-queue-panel.jpg" alt="歌词界面上叠加的播放队列侧栏" width="860"/><br/>
    <sub><b>📋 播放队列</b> — 侧边队列面板，当前歌曲高亮、队列筛选、清空与快捷移除</sub>
  </p>

  <p><b>🎨 6 档主题（同一歌曲对比）</b></p>
  <table>
    <tr>
      <td><img src="screenshots/theme-plane-1.jpg" alt="平面 1 主题：专辑底色纯色平面" width="420"/></td>
      <td><img src="screenshots/theme-plane-2.jpg" alt="平面 2 主题：比平面 1 略亮，右上压暗" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>平面 1</b> — 专辑底色纯色平面</sub></td>
      <td align="center"><sub><b>平面 2</b> — 略亮，右上压暗</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/theme-gradient-1.jpg" alt="渐变 1 主题：左上近黑，右下极淡专辑色" width="420"/></td>
      <td><img src="screenshots/theme-gradient-2.jpg" alt="渐变 2 主题：左上暗，右下透出专辑色" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>渐变 1</b> — 左上近黑 · 右下极淡专辑色（首次默认）</sub></td>
      <td align="center"><sub><b>渐变 2</b> — 左上暗 · 右下透出专辑色</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/theme-blur-1.jpg" alt="模糊 1 主题：重模糊封面，暗调偏深" width="420"/></td>
      <td><img src="screenshots/theme-blur-2.jpg" alt="模糊 2 主题：轻模糊封面，明亮通透" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>模糊 1</b> — 重模糊封面 · 暗调偏深</sub></td>
      <td align="center"><sub><b>模糊 2</b> — 轻模糊封面 · 明亮通透</sub></td>
    </tr>
  </table>
  <p>
    <img src="screenshots/theme-liquid-glass.jpg" alt="液态玻璃开启后的我喜欢界面：表面与控件保留主题色并带玻璃高光" width="860"/><br/>
    <sub><b>💧 液态玻璃</b> — 独立开关，可叠加在任意主题上并跟随主题色（设置中标注「调试中」）</sub>
  </p>

  <p>
    <img src="screenshots/settings.jpg" alt="设置 → 界面：主题设置置顶，6 档高对比主题预览与液态玻璃标注调试中" width="860"/><br/>
    <sub><b>⚙️ 设置 · 界面</b> — 主题设置置顶（6 档高对比预览与液态玻璃标注「调试中」），其后为主题色与界面缩放；分页为通用 / 界面 / Agent / 介绍 / 调试</sub>
  </p>

  <p><b>🪟 mini 悬浮模式</b></p>
  <table>
    <tr>
      <td><img src="screenshots/mini-cover.png" alt="mini 模式：仅显示专辑封面，悬停浮出歌名与播放控制" width="240"/></td>
      <td><img src="screenshots/mini-lyrics.png" alt="mini 模式：三行同步歌词" width="240"/></td>
    </tr>
    <tr>
      <td align="center"><sub>纯封面（悬停浮出歌名与播放控制）</sub></td>
      <td align="center"><sub>三行同步歌词（右键可开关歌词 / 打开播放队列）</sub></td>
    </tr>
  </table>
</div>

## ✨ 特性

- 🚀 **轻量快速** — 基于 Tauri 2 + React 19 + Rust，包体积小、启动快，macOS 与 Windows 均采用原生深色界面
- 🎵 **本地音乐播放** — 专注本地曲库的原生播放体验，具体格式支持情况请以各版本应用内更新说明为准
- 🎤 **歌词支持** — 支持 LRC 歌词文件与内嵌歌词，自动同步滚动、点击 / 拖动定位、±5 秒偏移微调、字号减 / 加按钮，歌手与专辑名可点击跳转；点击底栏左下整块歌曲信息区域（封面 / 歌名 / 歌手 / 当前歌词）即可进入歌词页
- 🌌 **歌词界面 & 全屏歌词** — 常规歌词页展示封面与同步歌词；右上角全屏键展开全屏歌词，隐藏侧栏与底栏，支持 **样式 1 原版 / 样式 2 全屏平面 / 样式 3 平面特效 / 样式 4 狂野平面** 四套布局切换；右下角 4 个圆点切换样式，全屏歌词右键第一项可直接返回常规界面
- 🪟 **mini 悬浮模式** — 点击左上角 Logo 缩成悬浮专辑图卡片（窗口最大 800×800）；鼠标悬停浮出歌名与播放控制，三行同步歌词自动换行不截断，播放模式与正常模式一致，进出 mini 模式带轻量缩放淡入动效，最大化或全屏时自动退回主界面
- ▶️ **播放模式** — 顺序播放、单曲循环、随机播放、**随机热播**（播放次数 &gt;50 权重 ×2，&gt;200 权重 ×3 封顶）；随机热播按钮悬停 0.5 秒会显示权重说明
- 🎚️ **播放质量** — Gapless 无缝播放（提前预解码下一首并在结尾前精确调度）、ReplayGain 响度对齐（关闭 / 按曲目 / 按专辑）、音频输出设备选择、滚轮调节进度与音量
- ❤️ **曲库管理** — 我喜欢、播放历史（当前歌曲置顶）、隐藏歌曲、本地列表显示播放次数、多文件夹与副文件夹链接、把音频文件或文件夹拖入窗口即可导入（主文件夹外的自动加入副文件夹）、可取消的增量扫描、可选的自适应文件夹监听与自动清理
- 💿 **专辑与歌手** — 专辑页默认优先显示歌手；按「专辑 + 歌手」聚合，支持按歌曲数 / 名称排序与搜索；进入详情可查看曲目、定位正在播放、一键播放整张专辑或该歌手全部歌曲
- 🧑‍🎤 **歌手头像** — 头像缓存到 `<主音乐文件夹>/.jlocal/artist_avatars/`；缺图（未匹配 / 未知歌手）时优先回退到之前的专辑封面，再没有才显示主题色占位图标；支持右键歌手卡片或歌手详情头像「更换歌手头像封面…」，按该歌手的专辑选封面替换头像，并可恢复默认，选择结果保存在曲库数据库
- 📚 **歌单** — 自建持久化歌单：新建 / 重命名 / 复制 / 删除，可拖动卡片或右键前移 / 后移调整顺序、右键更换封面；加入歌单浮层第一项固定为「我喜欢」，滚轮只滚动歌单选项；歌单内可搜索曲库添加歌曲、单曲或批量移出，**播放全部**按当前播放模式决定起点（顺序播放且当前歌曲在列表内时从第一首开始；随机 / 随机热播 / 单曲循环时随机选起点）
- ✅ **批量选择** — 独立多选模式、行首复选框、⌘/Ctrl 点选与 Shift 连选；支持全选 / 反选 / 清空选择，以及批量喜欢、隐藏、加入队列、加入歌单、移出歌单
- 🔍 **搜索** — 支持拼音与首字母匹配、空格分词多关键词 AND（可跨歌名 / 歌手 / 专辑 / 歌单命中）、命中文字高亮与「匹配 X / 共 Y」计数
- ⌨️ **命令面板与快捷键** — `⌘/Ctrl+K` 打开命令面板，`⌘/Ctrl+/` 查看快捷键帮助；播放、搜索、歌词、mini 模式与设置均有全局快捷键，设置中的「介绍」页汇总常用流程
- 🗂️ **数据与备份** — 曲库数据库与歌手头像缓存存放在 `<主音乐文件夹>/.jlocal/`；支持跨平台（Windows ↔ macOS）备份 / 恢复，包含副文件夹链接，保留喜欢、隐藏、歌单、播放次数与播放历史；支持缺失歌曲重定位到新目录；升级前自动备份数据库并默认保留最近 8 份，也可在设置中手动备份
- 🌐 **中文 / English 界面** — 设置 → 通用 → 语言可即时切换，覆盖导航、列表、菜单、歌词、mini、弹窗与设置，重启后保持选择
- 🎨 **主题与界面** — 主题设置提供 **平面 1 / 平面 2 / 渐变 1 / 渐变 2 / 模糊 1 / 模糊 2** 6 档整屏主题与独立 **液态玻璃** 开关（均标注「调试中」）；蓝 / 橙 / 荧光绿预设、自定义取色、随专辑主题与「Logo 跟随主题色」开关，界面缩放 0.7×–1.3×，Material 3 Expressive 风格，表头图标悬停提示，macOS 原生材质背景（开发者模式可选，异常自动回退），以及列表 / 专辑 / 歌手 / 歌单页的「正在播放」快捷定位按钮
- 🧩 **独立播放队列** — 每个视图（本地 / 专辑 / 歌单 / 我喜欢 / 已隐藏 / 历史）维护自己的队列；点击歌曲行只更新当前索引，不会重新打乱队列
- 🖥️ **系统集成** — Windows / macOS 系统媒体键与「正在播放」系统切歌（详见下方专门说明）、macOS Dock 右键「显示主界面」、系统托盘与可选关闭到托盘、开机自启开关、音频文件关联、单实例锁
- 🩺 **故障排查** — 持久化日志文件、崩溃与前端错误留痕、一键「导出诊断」、错误页「复制错误信息」
- 🔒 **本地优先** — 曲库数据、歌单、播放次数与缓存都保存在本机，无需账号

## ⚡ 性能与响应体验

从 v1.12 / v1.13 的性能基线到 v1.15.4，这几轮优化主要围绕曲库扫描、首屏封面、页面切换和歌词探测这些最容易让人感到“等一下”的路径；多数加载与浏览路径约快 1.5～2.5 倍，其中首屏封面提升最明显。按开发机 Windows 同口径基准粗估：

- **首屏封面更快到位**：首次进入本地、专辑、历史等视图时，首屏封面就绪由约 0.33～0.44 秒缩短到约 0.05～0.12 秒，等待减少约 70%～86%，减少先看到空白卡片再补封面的感觉。
- **切页更跟手、少卡顿**：顶层视图热切换的帧耗时 P95 由约 113～115ms 降到约 53～70ms，掉帧估算由约 18～22 次降到 4～6 次，最长帧间隔由约 56～61ms 降到 33～39ms。
- **大曲库加载和拖动更快**：141 首 FLAC 实测，首次导入扫描 12.22 秒 → 8.16 秒；首屏内容就绪 2.10 秒 → 1.55 秒，首次拖动启动 14.58 秒 → 10.40 秒；旧库空缓存时首屏 9.94～10.67 秒 → 3.91～3.97 秒，首次拖动 7.55～8.19 秒 → 2.59～2.69 秒。
- **效率提升而非堆资源**：增量扫描跳过未变文件、歌词侧车改用目录索引、相同封面只解码一次、只预热新增或变化封面，并配合有界并行与缓存上限；同一 UI 基准中主进程内存峰值由约 174MB 降至 149～163MB。

> 以上为开发机同口径采样与粗略估算，实际速度会因曲库规模、磁盘、缓存状态和机器性能不同而变化。

## 🖥️ 系统切歌与媒体控制（Windows / macOS）

JlocalMusic 在 Windows 与 macOS 上都接入了系统级媒体控制，不需要额外设置，播放歌曲后自动出现在系统媒体面板中：

- **macOS（MediaPlayer）** — 在控制中心、锁屏、耳机线控与键盘媒体键（F7 / F8 / F9）中直接播放 / 暂停、上一首、下一首、停止与拖动进度；同步歌名、歌手、专辑、播放状态、进度与当前专辑封面。
- **Windows（SMTC）** — 通过系统媒体传输控件接入任务栏 / 锁屏媒体面板与键盘媒体键，可直接播放 / 暂停、上一首、下一首与停止；同步歌名、歌手、专辑与播放状态。
- **切换歌曲时的系统反馈** — 在系统面板或使用媒体键切歌后，播放状态与曲目信息会立即回写到系统「正在播放」；macOS 同时刷新专辑封面。

## 🎼 支持格式

具体支持与新增加的音频格式，以应用内「设置 → 关于 → 版本历史」中的各版本更新说明为准。

> 💡 主要在 macOS Apple Silicon 平台开发测试，同时支持 Windows 10/11（自绘无边框窗口控制、SMTC 媒体控制、单实例锁、NSIS 安装包）；不支持 Linux。

## 📦 项目结构

```
Jlocal/
├── src/                    # 前端（React 19 + TypeScript）
│   ├── api/                # 类型化 Tauri invoke 封装
│   ├── app/                # 视图懒加载与应用级视图辅助
│   ├── components/         # 可复用 UI 组件（播放器、设置、歌曲列表等）
│   ├── config/             # 应用配置、主题、快捷键、介绍页与内置版本历史
│   ├── hooks/              # 播放、封面、歌词、导航与 mini 窗口 hooks
│   ├── i18n/               # 中文 / 英文文案
│   ├── stores/             # Zustand 状态管理
│   ├── styles/             # 全局与歌词样式
│   ├── types/              # TypeScript 类型（generated/ 由 ts-rs 从 Rust 同步）
│   ├── utils/              # 搜索、排序、平台与 DOM 工具
│   └── views/              # 本地 / 我喜欢 / 专辑 / 歌单 / 歌词 / mini / 设置等视图
├── src-tauri/              # 后端（Rust）
│   ├── src/
│   │   ├── commands/       # 按领域拆分的 Tauri 命令
│   │   ├── database.rs     # SQLite（sqlx）门面 + database/ 领域模块
│   │   ├── player.rs       # kira 播放：无缝播放、ReplayGain、DSD 与输出设备
│   │   ├── scanner.rs      # 增量扫描与文件夹监听接入
│   │   ├── metadata.rs     # 标签、内嵌歌词 / 封面与 ReplayGain 元数据
│   │   ├── thumbnail.rs    # 封面缩略图与缓存淘汰
│   │   ├── cover_store.rs  # 封面文件缓存
│   │   ├── artist_avatar.rs# 歌手头像缓存
│   │   ├── library_backup.rs # 跨平台曲库备份 / 恢复
│   │   ├── media_controls.rs # 系统媒体控制（macOS MediaPlayer / Windows SMTC）
│   │   ├── folder_watch.rs # 自适应文件夹监听轮询
│   │   ├── tray.rs         # 系统托盘
│   │   ├── app_log.rs      # 持久化日志与崩溃留痕
│   │   ├── native_material.rs # macOS 原生材质背景
│   │   └── window_health.rs# 窗口缩放安全
│   ├── icons/              # 应用图标
│   └── Cargo.toml
├── public/                 # 静态资源
├── screenshots/            # README 截图
├── scripts/                # 类型生成、版本同步、诊断与检查脚本
├── out/                    # 本地发布安装包（已加入 .gitignore）
└── docs/                   # 本地架构 / 功能 / 故障排查文档（已加入 .gitignore）
```


## 🛠️ 技术栈

本项目使用以下开源库：

### 前端
- [React](https://react.dev) - UI 框架 (MIT)
- [TypeScript](https://www.typescriptlang.org) - 编程语言 (Apache 2.0)
- [Tailwind CSS](https://tailwindcss.com) - CSS 框架 (MIT)
- [Zustand](https://zustand-demo.pmnd.rs) - 状态管理 (MIT)
- [Lucide React](https://lucide.dev) - 图标库 (ISC)
- [sonner](https://sonner.emilkowal.ski/) - 通知组件 (MIT)
- [colorthief](https://lokeshdhakar.com/projects/color-thief/) - 专辑封面颜色提取 (MIT)
- [react-hotkeys-hook](https://github.com/JohannesKlauss/react-hotkeys-hook) - 键盘快捷键 (MIT)
- [@tanstack/react-virtual](https://tanstack.com/virtual) - 虚拟列表与网格 (MIT)
- [framer-motion](https://www.framer.com/motion/) - 动效与过渡 (MIT)
- [lrc-file-parser](https://github.com/zhongshangwu/lrc-file-parser) - 歌词解析 (MIT)
- [pinyin-pro](https://github.com/zh-lx/pinyin-pro) - 拼音匹配 (MIT)
- [es-toolkit](https://es-toolkit.slash.page/) - 通用工具 (MIT)
- [Vite](https://vitejs.dev) - 构建工具 (MIT)
- [Vitest](https://vitest.dev) - 测试框架 (MIT)

### 后端
- [Tauri](https://tauri.app) - 桌面应用框架 (MIT/APACHE-2.0)
- [Rust](https://www.rust-lang.org) - 编程语言 (MIT/APACHE-2.0)
- [kira](https://docs.rs/kira/) - 音频播放引擎 (MIT)
- [Symphonia](https://github.com/M0Rf30/Symphonia) - 音频解码（支持 DSD 的 fork）(MPL 2.0)
- [cpal](https://github.com/RustAudio/cpal) - 音频输出与设备枚举 (Apache-2.0)
- [lofty](https://docs.rs/lofty/) - 音频元数据 (MIT)
- [sqlx](https://github.com/launchbadge/sqlx) - 数据库 (MIT/APACHE-2.0)
- [tokio](https://tokio.rs) - 异步运行时 (MIT)
- [walkdir](https://github.com/BurntSushi/walkdir) - 目录遍历 (Unlicense/MIT)
- [rayon](https://github.com/rayon-rs/rayon) - 并行迭代 (MIT/Apache-2.0)
- [image](https://github.com/image-rs/image) - 图片处理 (MIT/Apache-2.0)
- [tracing](https://github.com/tokio-rs/tracing) - 日志 (MIT)
- [chardetng](https://docs.rs/chardetng/) - 编码自动检测 (MIT/APACHE-2.0)

## 🚀 开发

### 前置要求
- Node.js 18+（CI 使用 Node.js 22）与 npm
- Rust stable
- macOS（Apple Silicon）：Xcode Command Line Tools
- Windows 10/11：Visual Studio Build Tools 2022（勾选「使用 C++ 的桌面开发」）+ WebView2

### 本地运行

```bash
# 克隆仓库
git clone https://github.com/JereoZero/JMusic.git
cd JMusic

# 安装依赖
npm install

# 开发模式
npm run tauri:dev

# 构建本平台安装包
# macOS（.dmg + .app）
npm run tauri:build -- --bundles dmg
# Windows（NSIS .exe）
npm run tauri:build
```

### 发布安装包（out/）

发布用安装包统一整理到仓库根目录的 `out/`，该目录已在 `.gitignore` 中排除，不要提交到 Git：

- `out/JlocalMusic_<version>_aarch64.dmg`
- `out/JlocalMusic_<version>_x64-setup.exe`

Tauri 的 macOS 与 Windows 安装包需要在对应系统上分别构建。当前 GitHub Actions 在推送 `v<version>` tag 时只自动构建 macOS arm64 安装包并创建 Draft Release；Windows 安装包需在 Windows 本机执行 `npm run tauri:build` 后复制到 `out/`。完整发版流程见 [CONTRIBUTING.md](CONTRIBUTING.md#-版本发布维护者)。

### 常用命令

```bash
npm run dev           # 前端开发
npm run typecheck     # 类型检查（标准版）
npm run typecheck:pro # 类型检查（Pro 版）
npm run typecheck:all # 三版类型检查（标准 / Pro / Aura）
npm test              # 单次运行全部 Vitest 测试
npm run test:watch    # 交互式监听测试
npm run test:pro      # 以 Pro 模式运行 Vitest
npm run test:aura     # 以 Aura 模式运行 Vitest
npm run test:all      # 依次运行标准 / Pro / Aura 三版测试
npm run lint          # 代码检查
npm run format:check  # Prettier 格式检查
npm run check         # 标准版：typecheck + lint + format:check + 测试
npm run check:pro     # Pro 版：typecheck + 测试（在 check 后运行，或直接 check:both）
npm run check:aura    # Aura 版：typecheck + 测试
npm run check:both    # 标准 + Pro 双版完整检查，共享 lint/format 只跑一次
npm run check:frontend # 标准 / Pro / Aura 三版前端完整检查
npm run check:arch    # 前端生产代码运行时循环依赖检查
npm run check:rust    # Rust fmt / clippy / 测试
npm run check:rust:all # Rust 三版（标准 / Pro / Aura）fmt / clippy / 测试
npm run gen:types     # 从 Rust 重新生成 TypeScript 类型
npm run check:all     # 三版前端 + 架构边界 + 工作流 + Rust 全量检查
```

## 📝 版本历史

### v1.16.1（2026-12-30）

- Windows 小窗液态玻璃：重做折射材质，强化玻璃按钮边缘通透与左上定向弧光；模式键图标改为纯白，喜欢键按主题色调整并补上喜欢动效与按键悬停/按压反馈。
- Windows 小窗歌词与遮罩：去掉歌词文字的大半径投影黑块，补齐多档遮罩测试 HUD；设置「通用」新增临时「小窗遮罩测试」入口。

### v1.16.0（2026-12-30）

- 歌词：标准版全屏歌词样式精简为 1 光场版、12 黑胶测试档、6（Apple 风格）；Pro 保留原有样式并新增 12 黑胶测试档，Agent 也可切换到 12。
- 歌词与封面动效：普通歌词页与全屏歌词、Aura 小窗与全屏歌词补齐封面连续转场，修复普通歌词页大封面飞行发糊；歌曲行悬停操作按钮加入淡入淡出，右键菜单退场后再打开歌单浮层，避免闪切。
- 曲库与封面：侧栏、专辑详情与歌单封面复用已缓存兜底图，过滤不支持格式占位歌曲的封面预热与回退，减少首次加载缺图。
- 设置页：快捷键入口移至「关于与帮助 → 使用指南」并精简为 8 条常用快捷键；「初次使用」两条提示词改为横向并排，「复制给 AI 修复」按钮更醒目；设置项控件统一靠右，播放页「高级」与通用页「高级维护」改为按钮。
- 测试版窗口标题使用「测<编号>-<序号>」便于区分多个测试实例（正式版标题不变）。

### v1.15.8（2026-12-30）

- 设置页改版：左侧目录分为通用 / 界面 / 播放，调试与关于与帮助固定在底部且按钮等宽；语言、快捷键等说明改为鼠标悬停提示，文案整体精简；高级维护收进通用页底部，AutoMix 置顶播放页，响度对齐收进播放页「高级」，无缝播放默认开启。
- 界面与主题：背景主题恢复长条卡片布局；液态玻璃质感标记为 Pre-Alpha，其余四个主题标记为 Beta；AutoMix 标记为 Pre-Alpha。
- Pro AutoMix：升级节拍锁调、结构分析与过渡评分，过渡结束自动恢复原速；档位改用时长与频率直白命名；歌词右键菜单新增制作人模式（Beta）开关。
- 提示外形：标准版 / Pro 右下角提示改为更细长外形，内容与位置不变。

### v1.15.7（2026-12-30）

- 歌词一 P4：优化光场版左侧歌曲信息与主控布局，长标题左栏省略并保留顶部完整歌名，长歌词与多歌手信息不再溢出；上一首/下一首恢复旧版双三角样式。
- 歌词 6：修复专辑封面悬停与播放/暂停缩放冲突，按压时不再缩小，暂停收束与恢复回弹更顺；背景改用预模糊 PNG 与轻噪点层，减轻暗部色带。

### v1.15.6（2026-12-30）

- 设置「软件更新」：关于页下方新增独立的软件更新区，醒目标注当前版本，提供「复制给 AI 更新」主按钮与「检查更新」次要入口；检查更新失败时改为可操作提示，不再显示技术错误。
- 关于页：GitHub 项目地址改为显示网址并提供「复制项目地址」按钮，复制后自行粘贴到浏览器打开。

### v1.15.5（2026-12-30）

- 列表与队列：歌曲列表、封面网格删除与队列清空加入退场残影、剩余项重排和空态淡入，移除过程更连贯。
- 遮罩与浮层：文件拖入导入遮罩加入出入场过渡；歌词字号菜单、队列更多菜单、主题色取色浮层与 Aura 兜底右键菜单统一退场过渡。

### v1.15.4（2026-12-30）

- 综合性能：从 v1.12/v1.13 基线到本版本，多数加载与浏览路径约快 1.5～2.5 倍，首屏封面约快 3～7 倍，切页掉帧减少约七成；141 首曲库首次扫描由约 12.2 秒降至 8.2 秒，旧库空缓存首屏由约 10 秒降至 4 秒左右、首次拖动由约 7.5～8.2 秒降至 2.6～2.7 秒。提升主要来自减少重复扫描/探测、封面合并解码与有界并行，内存峰值未上升。
- 曲库与封面：增量扫描复用目录枚举信息，减少未变文件的重复处理；冷启动与专辑、歌手、歌单页首屏优先预热并等待封面就绪，并行批量读取缩略图，减少封面缺图、低清和加载等待；侧边歌词探测改用目录索引，降低曲库加载开销。
- Aura (Beta)：进一步收敛主界面专用后台能力，精简独立包体，macOS 不再携带未使用的原生 Swift 组件；修复 Mini 紧凑窗口下新建歌单浮层底部被裁切的问题。
- 播放与退出：修复退出应用时音乐末尾可能出现“呲”声或卡碟爆音的问题，退出前平滑淡出当前及待播放音轨并等待缓冲完成。

### v1.15.3（2026-12-30）

- 歌词：全屏歌词一 P4 背景改为随封面专辑色衍生的暖色/强调色双色光场，切歌时背景与文字过渡双层交叉淡入同步衔接。
- 界面动效：加载骨架屏到内容加入短交叉淡入；清空搜索、队列筛选清空、界面缩放与播放模式图标补齐微状态反馈。
- Mini：保留 Windows 仅右下角缩放热区，恢复 macOS 原生 Mini 专属悬停遮罩与歌词暗幕质感。

### v1.15.2（2026-12-29）

- 歌词：全屏歌词一改为 P4 光场主控前置布局，左侧封面与无框主控台集中展示曲名、歌手/专辑、上一首/播放/下一首与进度时间，右侧为歌词玻璃面板。
- 界面动效：设置页签与专辑/歌手页分段控件加入滑动选中指示器；全局搜索、歌曲属性弹窗、右键菜单与歌单浮层补齐统一的入场、退场与拖尾过渡。
- 列表与队列：多选勾选与播放行状态反馈加入过渡，多选工具条收起时保留末帧再退场；播放队列筛选切换加入淡入替换，移除歌曲时保留退场残影与剩余行位移动画。

### v1.15.1（2026-12-29）

- 界面与动效：补齐专辑、歌手、歌单详情切换的连线过渡与共享封面手感，卡片网格加入近邻 hover 联动；「正在播放」长距离定位更顺滑并保留落定时的轻微过冲回弹；播放栏切歌文字、单行歌词与封面进出转场更连贯，减少封面落点二次淡入。
- 播放与歌词：播放栏进度条与歌词界面滚轮支持惯性滑行，非 Windows 端点击歌词行会立即停止惯性；侧边栏滚动时显示悬浮滚动条，并改善逐帧缩放与悬停性能。
- Windows Mini：缩放热区收敛为右下角单热区，避免其他边缘误触缩放。
- 基础格式：修复 Apple AAC（iTunSMPB）无缝播放元数据解析，提升 gapless 播放兼容性。
- macOS：修复主窗口顶部拖动时窗口与鼠标起拖位置跳位；启用 .app 完整 ad-hoc 签名，提升安装包签名完整性。

### v1.15.0（2026-12-29）

- 歌词 6 定稿：6 系列收敛为唯一正式歌词 6（标准版 / Pro 共用），背景行采用 6.8° 轻 3D 后仰，当前行按 3 字连续过渡带逐字扶正，配合 114° 斜扫光与字顶微涌；移除进度条下方字号加减与快捷操作区，旧 6 子档偏好自动迁移为正式样式。
- Windows Mini：修复返回键与喜欢键被缩放热区遮挡的问题，悬停与点击反馈恢复。
- Aura (Beta)：空曲库首次启动时在 Mini 中提供「选择音乐文件夹」入口，选择后自动扫描并播放本地音乐；已有曲库时提供「播放本地音乐」入口；应用显示名统一为「Aura (Beta)」。

### v1.14.8（2026-12-29）

- Mac 原生 Mini：悬停与歌词暗幕同步为 B 稳边方案，中段不再铺遮罩，歌词底部渐变与文字阴影更轻。
- Aura (Beta)：Mini 右键菜单改为两级结构，可直接切换歌单（我喜欢 / 本地音乐 / 自建歌单），或在「设置 ▸ 选择文件夹」中选择主音乐文件夹并静默扫描刷新曲库。

### v1.14.7（2026-12-29）

- 界面与动效：主视图切换加入方向性入场动效；专辑、歌手、歌单列表与二级详情共享封面过渡，并按当前实体精确定位返回位置；详情大封面交互更克制，macOS 原生 Mini 与主窗弹性切换并记住窗口位置。
- Windows Mini 与歌词：Mini 悬停与歌词暗幕收敛为贴边渐变；各歌词页右键菜单与字号按钮统一，菜单按实际高度自适应，避免底部被裁切。
- Aura (Beta)：整理独立入口与版次能力，全屏歌词复用标准版样式与右键菜单；补齐 Mini 右键、操作提示与歌单浮层，修复右键失效、进入歌词黑闪、拖动时圆角丢失；Windows 歌词态显示三键，Mini 保持纯专辑卡片。
- Pro AutoMix：新增 3/4、6/8 拍号与 2/4/8 小节乐句自适应；滤波交接改为双 Deck 独立低通与短重叠入场，并加入 K 加权响度匹配、干声入场预增益、整库后台预热分析与更完整的离线评测。
- 基础格式与封面：支持 RF64/BW64 WAV 及内嵌标签/封面、按内容探测基础格式元数据、有损格式 seek 预卷、Vorbis/AIFF/ADTS 精确时长收尾、Xing/Info MP3 首帧快速扫描；封面前后台请求分槽并恢复失效后全库预热，首屏可见窗口更快启用文件夹封面回退。

### v1.14.6（2026-12-29）

- 更新提示更克制：移除侧栏设置键红点与启动时自动检查提醒，只有主动进入设置页才静默检查，新版本提示点仅显示在设置内「通用」页签。
- 关于与更新：复制按钮改为「复制该段提示词给AI」；提示词要求 AI 先确认电脑系统与架构、核对各产品最新有匹配安装包的版本，再说明是否需要更新并确认安装方式。

### v1.14.5（2026-12-29）

- Aura (Beta)：新增纯听歌端预览，只保留 Mini 小窗与全屏歌词，可与标准版、Pro 版同时安装并共用曲库与 JlocalData。
- 关于与更新：Pro 用户可见名称标记为 `(Beta)`；检查更新发现新版本后改为复制升级提示词，由 AI 说明产品差异、检查本机版本并确认升级或安装方式。
- 歌词体验：歌词右键菜单改为紧凑双栏仪表盘，支持 0.5s / 50ms / 1ms 偏移；统一上一曲、下一曲、播放与字号控件的玻璃圆钮手感。
- Pro AutoMix 与格式：加入自适应人声衰减、按节拍匹配优先的选曲与分析缓存；补齐高采样率 M4A 与 MP3/AAC 无缝播放。
- 性能与修复：改进封面预热与滚动加载，修复 Windows 小窗悬停离开后的亚像素跳变；临时停用 Agent 控制与 CLI（源码保留）。

### v1.14.4（2026-12-29）

- 歌词体验：修复 Apple 歌词 6/7 背景叠层撕裂与快速切歌排队重影；Pro 歌词新增更细的 6-1-1 / 6-1-2 / 7-1 / 7-2 分版选项，标准版歌词收敛为样式 1 与 6-1，并优化样式 1 胶囊与左上角标识。
- Pro 扩展格式：新增实验性 MKA 与 AC-3、E-AC-3、DTS、DTS-HD 裸流支持；相关格式可在设置 → 调试的开发者模式中按需开关。
- Pro AutoMix：降低 3-1 滤波共振与电话音染色；1-1、1-2、1-3 改为先收束再进入的顺序交接，保留原曲尾音与结束感。
- 播放与性能：全曲库封面渐进预热，后台预热改为串行并补齐歌手自定义头像预热，减少切页等待与资源争抢。
- Windows 与 macOS：修复 Windows Pro 安装包图标与升级时强制卸载提示；修复 macOS 主窗口无法拖动的问题，并为 macOS DMG 安装窗口补齐品牌背景 logo（标准版浅蓝、Pro 深蓝）。

### v1.14.3（2026-12-29）

- 性能与体验：优化常驻视图元素复用与壳层重渲染，切换顶层页面更顺畅；扫描或刷新曲库后，仅当歌手头像实际变化时才刷新缓存。
- 界面反馈：清理封面播放键与 Mini 队列的旧按压缩放，收敛侧栏收起展开动效，Windows 小窗扩大箭头更新为 B9 加粗样式。
- Mac 原生小窗：优化 B5 扩大键、返回轻弹与缩放交互，封面改用独立图层渲染，减少闪烁与撕裂。
- Pro AutoMix：新增 1-4、3-3、2-3、2-4、4-2 档位，改善过渡听感，并加入主轨前瞻限幅以减少峰值与削波。

### v1.14.2（2026-12-28）

- 歌词样式 6：新增 6-1 / 6-2 逐字上浮动效预设，并同步支持字号菜单与样式记忆。
- 歌词样式 6/7：完善全屏背景、退出键与播控按钮反馈，调整播控按钮外圈尺寸、扫光背景板与逐字行波动效。
- 歌词界面：统一播控、退出键与「回到当前播放」的悬停按压反馈，并修正按钮定位与全屏切换图标几何。

### v1.14.1（2026-12-28）

- Windows Pro：修复 Pro 版启动失败的问题，窗口标题正确显示为 JlocalMusic Pro。
- Windows Mini 小窗：优化进度条显示层级与悬停光感，柔化上下暗幕与歌词遮罩，并收小上一首/下一首的缩放反馈。
- 播放器与歌词：修复封面悬停放大回缩时的抖动，底栏与歌词页封面过渡更平顺。
- 封面缓存：扫描或刷新曲库后仅刷新实际变化的封面，减少当前封面与列表封面闪空重载。

### v1.14.0（2026-12-28）

- Pro 扩展格式：新增 APE、TAK、MPC 格式的播放与元数据支持，截断或异常文件会明确提示播放失败。
- Windows Mini 小窗：优化点击、双击、边缘缩放与扩大反馈，调整热区避免误触。
- 界面交互：统一对话框与弹层按钮的悬停放大与按压回弹反馈。
- Pro AutoMix：扩展为柔滑、节拍、滤波、切点四类过渡家族与多档细分档位，可按歌曲风格选择。
- 性能与体验：优化顶层视图首次进入与设置页渲染，视图切换更顺滑，减少重复加载与画面开销。

### v1.13.7（2026-12-28）

- 兼容性与稳定性：完善兼容性校验与目录刷新逻辑，保持现有功能与界面不变。

### v1.13.6（2026-12-28）

- 日志与诊断：设置页日志与诊断精简为仅保留「复制日志」按钮，点击即可复制系统日志、持久化日志、操作日志与最近崩溃报告，便于反馈问题。
- 歌单界面：统一歌单新建占位卡的悬停放大与按压回弹反馈。

### v1.13.5（2026-12-28）

- Windows Mini 小窗：重做小窗玻璃质感与悬停反馈，控制键布局更统一；播放队列支持平滑滚动并自动居中当前曲目，进出小窗时清理残留提示。
- 歌词与队列修复：修复无歌词结果被缓存后新增歌词不生效的问题；修复暂停态撤销清空队列时短暂出声的问题；修正队列移除日志记录错误，并清理 Mini 窗口尺寸持久化残留。

### v1.13.4（2026-12-28）

- 播放队列体验：优化队列持久化方式，切歌时只更新轻量会话快照，减少高频写入；重启后继续恢复队列与当前歌曲，旧版队列快照自动迁移。
### v1.13.3（2026-12-28）

- 专辑浏览反馈：歌手详情可点击统计胶囊统一悬停放大与按压回弹；浏览方式、歌手排序与专辑排序分段筛选统一为柔和按压反馈；清除歌手筛选按钮统一悬停与按压缩放。
### v1.13.2（2026-12-28）

- 悬停反馈：歌词页与歌词菜单按钮、歌单/歌手封面选择器缩略图、队列与各页面清空搜索/筛选按钮统一悬停放大与按压回弹。
- 控件手感修复：修复自定义缩放倍率被默认值覆盖，设置页标签、Apple 歌词播控、Mini 播放器与封面卡片等既有控件恢复各自设定的悬停/按压反馈。
### v1.13.1（2026-12-28）

- Apple 歌词样式：新增样式 6（标准版与 Pro 版均可用）和样式 7（Pro 版专属，支持增强 LRC 逐词显示），并补齐播放/暂停弹动与封面联动、切歌淡出淡入、播放模式、喜欢、字号、退出和扫光过渡。
- 歌词体验修复：样式 6/7 上一曲/下一曲滚动只作用于被点击按钮；极低进度条保留圆角最小宽度；歌词全屏“加入歌单”图标居中校正；样式 6/7 播放键图标放大居中并消除悬停细缝。
- 文案同步：Agent 提示词与界面说明更新标准版 / Pro 版的歌词样式范围。

### v1.13.0（2026-12-28）

- 封面与头像：封面回退按专辑归属歌手匹配并同步同专辑状态，清理已删除的歌手头像缓存，支持损坏封面自愈并扩大局部刷新后的缓存失效范围。
- Pro 版：Agent 控制与 Agent CLI 仅保留在 Pro 版，标准版不再提供相关入口。

### v1.12.5（2026-12-28）

- 封面与头像：封面回退按专辑归属歌手匹配并归一化候选，同步同专辑状态、统一批量回退顺序；清理已删除的歌手头像缓存，支持损坏封面自愈并扩大局部刷新后的缓存失效范围。
- 标准版：Agent 控制与 Agent CLI 仅保留在 Pro 版，标准版不再提供相关入口。

### v1.12.4（2026-12-27）

- 主题与界面：主背景取色完成后平滑过渡，主容器、侧栏与底栏底色随之统一；歌单浮层仅保留内部列表滚动，底部操作区固定显示。
- 无障碍与动效：系统开启「减少动态效果」或「降低透明度」时立即生效，无需重启。
- 播放与歌词：播放失败事件与当前操作正确对应，避免过期错误干扰；支持读取 TXXX:LYRICS 与 SYLT 内嵌歌词，提升无 BOM UTF-16 中文歌词识别，仅存在翻译歌词文件时自动作为主歌词展示；无时间轴歌词改为静态文本展示，无法解析时给出明确原因。
- 封面与头像：统一 Mini 专辑代表封面并刷新已挂载歌手头像；优化头像迁移落盘与缓存去重，缩略图失效同步清理内存缓存；运行时优先读取资料目录权威封面并保护封面同步状态。
- 设置：标准版设置页将介绍并入通用并隐藏调试页签。

### v1.12.3（2026-12-27）

- 启动与主题：启动即进入 Mini 时同步主色并加载初始封面取色；切歌待取色期间共享上一首封面色，避免背景闪回默认色；低性能模式下悬停不再叠加模糊。
- 播放与无缝播放：修复切歌或加载期间误触发自动下一首、未加载时拖动进度条位置错乱，以及预解码失败后残留下一首调度的问题；完善输出设备切换与无缝播放调度失败的恢复。
- 格式与曲库：标准版支持多声道 Opus 下混播放；修复单页 Ogg Opus 时长计算偏差与 Pro 版 WMA / TTA 尾帧补齐、内嵌封面读取；提升曲库扫描与封面写入效率。
- 系统媒体与稳定性：系统媒体封面按需更新，播放错误不再重复提示；Agent 控制缺少内置 CLI 时跳过启动并给出明确提示。

### v1.12.2（2026-12-27）

- Mini 小窗：悬停提示统一为「双击返回 | 滚轮调整进度条」；修复 Windows 右键弹窗透明圆角浮层；修复 macOS 原生 Mini 首次悬停时的封面错位与撕裂。
- 播放与曲库：提升慢文件加载、连续切换播放暂停与输出故障时的稳定性，修正播放历史时长；完善 Pro 版格式元数据与转换兼容、M3U 中文路径导入及单曲刷新恢复。
- 歌词体验：新增 0.1 秒精细偏移，优化外部翻译 LRC 对齐与时间戳容错；扩大内嵌歌词扫描范围，并为超大歌词文件提供明确提示。
- 主题与动效：优化歌词与背景配色过渡，收敛 macOS 原生玻璃与液态玻璃观感；统一按钮、封面与设置页的悬停缩放反馈。
- Windows 稳定性：开发 / 测试构建使用独立数据目录与单实例锁，可与正式版同时运行，并在正式版启动前清理旧版残留进程。

更早版本的更新记录见 [CHANGELOG.md](CHANGELOG.md)。

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

请查看 [CONTRIBUTING.md](CONTRIBUTING.md) 了解详情。

## 📄 License

[MIT License](LICENSE)

---

*Made with ❤️ using Tauri + React*
