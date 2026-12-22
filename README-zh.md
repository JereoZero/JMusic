<div align="center">
  <img src="logo/Jlogo.PNG" alt="JlocalMusic Logo" width="120"/>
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

<div align="center">
  <p><b>🎵 本地音乐</b></p>
  <table>
    <tr>
      <td><img src="screenshots/local-library.jpg" alt="本地音乐页：歌曲列表、多选、搜索、播放次数与正在播放定位" width="420"/></td>
      <td><img src="screenshots/local-playing.jpg" alt="本地音乐页：当前歌曲高亮与底栏同步歌词" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub>本地曲库 · 搜索 / 多选 / 播放次数</sub></td>
      <td align="center"><sub>正在播放高亮 · 底栏同步歌词</sub></td>
    </tr>
  </table>
  <p>
    <img src="screenshots/albums-view.jpg" alt="专辑页：专辑网格、排序、正在播放定位与搜索" width="860"/><br/>
    <sub><b>💿 专辑</b> — 歌手 / 专辑切换，歌曲数 / 名称排序，正在播放定位与快捷搜索</sub>
  </p>
  <p>
    <img src="screenshots/playlists-view.jpg" alt="歌单页：歌单封面网格、歌曲数量、新建歌单与搜索" width="860"/><br/>
    <sub><b>📚 歌单</b> — 封面网格、歌曲数量、新建歌单与快捷搜索</sub>
  </p>
  <p><b>🎤 标准歌词界面</b></p>
  <table>
    <tr>
      <td><img src="screenshots/lyrics-standard-1.jpg" alt="标准歌词界面：封面、歌曲信息与同步歌词" width="420"/></td>
      <td><img src="screenshots/lyrics-standard-2.jpg" alt="标准歌词界面：歌词高亮与字号加减" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub>封面 + 同步歌词</sub></td>
      <td align="center"><sub>歌手 / 专辑可点击 · − / + 字号缩放</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/lyrics-standard-blue.jpg" alt="标准歌词界面：蓝色主题与同步歌词高亮" width="420"/></td>
      <td><img src="screenshots/lyrics-standard-3.jpg" alt="标准歌词界面：红色专辑主题" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub>蓝色主题 · 同步歌词高亮</sub></td>
      <td align="center"><sub>跟随专辑配色</sub></td>
    </tr>
  </table>
  <p><b>🌌 沉浸式歌词</b></p>
  <table>
    <tr>
      <td><img src="screenshots/immersive-lyrics-1.jpg" alt="原版沉浸式歌词：模糊放大的专辑封面背景、玻璃面板与红色主题" width="430"/></td>
      <td><img src="screenshots/immersive-lyrics-2.jpg" alt="原版沉浸式歌词：黄色专辑主题与玻璃歌词面板" width="430"/></td>
    </tr>
    <tr>
      <td align="center"><sub>原版布局 · 模糊专辑背景 · 玻璃面板</sub></td>
      <td align="center"><sub>原版布局 · 专辑配色互动</sub></td>
    </tr>
  </table>
  <p>
    <img src="screenshots/immersive-lyrics-win.jpg" alt="Win 版沉浸式歌词：封面、信息卡与简洁歌词面板" width="760"/><br/>
    <sub><b>Win 版布局</b> — 适配 Windows 原生标题栏的简洁歌词面板</sub>
  </p>
  <p>
    <img src="screenshots/lyrics-queue-panel.jpg" alt="歌词界面上叠加的播放队列侧栏" width="760"/><br/>
    <sub><b>📋 播放队列</b> — 侧边队列面板，当前歌曲高亮、序号与快捷移除</sub>
  </p>
  <p><b>🪟 mini 悬浮模式</b></p>
  <table>
    <tr>
      <td><img src="screenshots/mini-cover.png" alt="mini 模式：仅显示专辑封面" width="220"/></td>
      <td><img src="screenshots/mini-controls.png" alt="mini 模式：歌名、播放控制与播放模式" width="220"/></td>
      <td><img src="screenshots/mini-lyrics.png" alt="mini 模式：三行同步歌词" width="220"/></td>
    </tr>
    <tr>
      <td align="center"><sub>纯封面</sub></td>
      <td align="center"><sub>歌名 + 播放控制</sub></td>
      <td align="center"><sub>三行同步歌词</sub></td>
    </tr>
  </table>
  <p>
    <img src="screenshots/settings.jpg" alt="设置页：主题色、界面缩放、播放选项与音频输出设备" width="760"/><br/>
    <sub><b>⚙️ 设置</b> — 主题色、界面缩放、无缝播放、ReplayGain 响度对齐与音频输出设备</sub>
  </p>
</div>

## ✨ 特性

- 🚀 **轻量快速** — 基于 Tauri 2 + React 19 + Rust，包体积小、启动快，macOS 与 Windows 均采用原生深色界面
- 🎵 **格式丰富** — 支持 MP3、FLAC、WAV、OGG、AAC、M4A、ALAC、DSF/DFF/DSD 等，内置 NCM 解密播放
- 🎤 **歌词支持** — 支持 LRC 歌词文件与内嵌歌词，自动同步滚动、点击 / 拖动定位、±5 秒偏移微调、字号减 / 加按钮，歌手与专辑名可点击跳转；点击底栏左下整块歌曲信息区域（封面 / 歌名 / 歌手 / 当前歌词）即可进入歌词页
- 🌌 **标准 & 沉浸式歌词** — 标准歌词页展示封面与同步歌词；右上角全屏键展开沉浸式歌词，隐藏侧栏与底栏，使用模糊放大的专辑封面背景与跟随专辑配色的玻璃面板，并支持 **原版 / Win 版** 两套布局切换（Win 版适配 Windows 原生标题栏）
- 🪟 **mini 悬浮模式** — 点击左上角 Logo 缩成悬浮专辑图卡片；鼠标悬停浮出歌名与播放控制，三行同步歌词自动换行不截断，播放模式与正常模式一致，进出 mini 模式带轻量缩放淡入动效
- ▶️ **播放模式** — 顺序播放、单曲循环、随机播放、**随机热播**（播放次数 &gt;50 权重 ×2，&gt;200 权重 ×3 封顶）；随机热播按钮悬停 0.5 秒会显示权重说明
- 🎚️ **播放质量** — Gapless 无缝播放（提前预解码下一首并在结尾前精确调度）、ReplayGain 响度对齐（关闭 / 按曲目 / 按专辑）、音频输出设备选择、滚轮调节进度与音量
- ❤️ **曲库管理** — 我喜欢、播放历史（当前歌曲置顶）、隐藏歌曲、本地列表显示播放次数、多文件夹与副文件夹链接、可取消的增量扫描、可选文件夹监听与自动清理
- 💿 **专辑与歌手** — 专辑页默认优先显示歌手；按「专辑 + 歌手」聚合，支持按歌曲数 / 名称排序与搜索；进入详情可查看曲目、定位正在播放、一键播放整张专辑或该歌手全部歌曲
- 🧑‍🎤 **歌手头像** — 按归一化歌手名 / 别名匹配网易云音乐公开搜索的歌手图，缓存到 `<主音乐文件夹>/.jlocal/artist_avatars/`；在线图缺失（离线 / 未匹配 / 未知歌手）时优先回退到之前的专辑封面，再没有才显示主题色占位图标；支持右键歌手卡片或歌手详情头像「更换歌手头像封面…」，按该歌手的专辑选封面替换头像，并可恢复默认，选择结果保存在曲库数据库
- 📚 **歌单** — 自建持久化歌单：新建 / 重命名 / 删除；加入歌单浮层第一项固定为「我喜欢」，滚轮只滚动歌单选项；歌单内可搜索曲库添加歌曲、单曲或批量移出，**播放全部**从歌单中随机选一首作为起点
- ✅ **批量选择** — 独立多选模式、行首复选框、⌘/Ctrl 点选与 Shift 连选；支持全选 / 反选 / 清空选择，以及批量喜欢、隐藏、加入队列、加入歌单、移出歌单
- 🔍 **搜索** — 支持拼音与首字母匹配、空格分词多关键词 AND（可跨歌名 / 歌手 / 专辑 / 歌单命中）、命中文字高亮与「匹配 X / 共 Y」计数
- 🗂️ **数据与备份** — 曲库数据库与歌手头像缓存存放在 `<主音乐文件夹>/.jlocal/`；支持跨平台（Windows ↔ macOS）备份 / 恢复，包含副文件夹链接，保留喜欢、隐藏、歌单、播放次数与播放历史；支持缺失歌曲重定位到新目录
- 🎨 **主题与界面** — 蓝 / 橙 / 荧光绿预设、自定义取色、随专辑主题，界面缩放 0.7×–1.3×，Material 3 Expressive 风格，表头图标悬停提示，以及列表 / 专辑 / 歌手 / 歌单页的「正在播放」快捷定位按钮
- 🧩 **独立播放队列** — 每个视图（本地 / 专辑 / 歌单 / 我喜欢 / 已隐藏 / 历史）维护自己的队列；点击歌曲行只更新当前索引，不会重新打乱队列
- 🖥️ **系统集成** — 系统媒体键与「正在播放」（macOS MediaPlayer / Windows SMTC）、系统托盘与可选关闭到托盘、开机自启开关、音频文件关联、单实例锁
- 🩺 **故障排查** — 持久化日志文件、崩溃与前端错误留痕、一键「导出诊断」、错误页「复制错误信息」
- 🔒 **本地优先** — 曲库数据、歌单、播放次数与缓存都保存在本机，无需账号；只有在线歌手头像会请求网易云音乐公开搜索并缓存到本地

## 🎼 支持格式

| 格式 | 扩展名 | 状态 |
|------|--------|------|
| MP3 | .mp3 | ✅ 完整支持 |
| FLAC | .flac | ✅ 完整支持 |
| WAV | .wav | ✅ 完整支持 |
| DSF/DSD | .dsf, .dff, .dsd | ✅ 完整支持 |
| OGG Vorbis | .ogg, .oga | ✅ 完整支持 |
| AAC/M4A/ALAC | .aac, .m4a, .alac | ✅ 完整支持 |
| NCM | .ncm | ✅ 内置解密播放，元数据/封面自动入库 |
| QMC/MFLAC/MGG | .qmc*, .mflac*, .mgg* | ⚠️ 仅底层 `um` 转换，界面无入口 |
| APE/WMA/WV/TTA | .ape, .wma, .wv, .tta | ❌ 暂不支持 |

> 💡 主要在 macOS Apple Silicon 平台开发测试，同时支持 Windows 10/11（自绘无边框窗口控制、SMTC 媒体控制、单实例锁、NSIS 安装包）；不支持 Linux。
> 🔒 加密格式能力只在底层处理，界面不提供解锁入口；NCM 无需外部工具。

## 🛠️ 技术栈

本项目使用以下开源库：

### 前端
- [React](https://react.dev) - UI 框架 (MIT)
- [TypeScript](https://www.typescriptlang.org) - 编程语言 (Apache 2.0)
- [Tailwind CSS](https://tailwindcss.com) - CSS 框架 (MIT)
- [Zustand](https://zustand-demo.pmnd.rs) - 状态管理 (MIT)
- [Lucide React](https://lucide.dev) - 图标库 (ISC)
- [Vite](https://vitejs.dev) - 构建工具 (MIT)
- [Vitest](https://vitest.dev) - 测试框架 (MIT)
- [sonner](https://sonner.emilkowal.ski/) - 通知组件 (MIT)
- [colorthief](https://lokeshdhakar.com/projects/color-thief/) - 专辑封面颜色提取 (MIT)
- [react-hotkeys-hook](https://github.com/JohannesKlauss/react-hotkeys-hook) - 键盘快捷键 (MIT)
- [es-toolkit](https://es-toolkit.slash.page/) - 防抖/节流工具 (MIT)

### 后端
- [Tauri](https://tauri.app) - 桌面应用框架 (MIT/APACHE-2.0)
- [Rust](https://www.rust-lang.org) - 编程语言 (MIT/APACHE-2.0)
- [kira](https://docs.rs/kira/) - 音频播放引擎 (MIT)
- [Symphonia](https://github.com/pcherten/Symphonia) - 音频解码 (MPL 2.0)
- [ncm2mp3-core](https://docs.rs/ncm2mp3-core/) - NCM 解密 (Apache-2.0)
- [lofty](https://docs.rs/lofty/) - 音频元数据 (MIT)
- [sqlx](https://github.com/launchbadge/sqlx) - 数据库 (MIT/APACHE-2.0)
- [tokio](https://tokio.rs) - 异步运行时 (MIT)
- [chardetng](https://docs.rs/chardetng) - 编码自动检测 (MIT/APACHE-2.0)

## 🚀 开发

### 前置要求
- Node.js 18+（CI 使用 Node.js 22）
- Rust stable
- macOS (Apple Silicon) 或 Windows 10/11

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
npm run dev          # 前端开发
npm run typecheck    # 类型检查
npm test             # 交互式运行测试
npx vitest run       # 运行全部测试
npm run lint         # 代码检查
npm run check        # typecheck + lint + format:check
```

## 📝 版本历史

### v1.3.1 (2026-12-22)
> 🪟 mini 独立记住位置 / 尺寸 / 歌词与正在播放列表 + 原生右键菜单 + 底部队列抽屉；🎤 三套沉浸歌词微调；🖥️ Windows 顶栏上移与方块三键；🖱️ 歌单 / 歌手 / 专辑右键批量操作
- 🪟 **mini 状态与主界面解耦** — 独立记住窗口尺寸、停靠位置、歌词开关与正在播放列表开关；退出时先把主界面移回原位置再放大，不再因小窗在右侧而把大窗口挤到左边
- 🪟 **mini 原生右键菜单与正在播放列表** — 右键在鼠标处弹出系统菜单，可超出 mini 窗口边界；专辑底部新增半透明「正在播放」抽屉，点击行即可切歌
- 🎤 **沉浸歌词调整** — 样式 1 去掉上下装饰条与左侧竖条，扩大歌词区，暂停时黑胶带非线性动画向右滑出；样式 2 加入可暂停的动态氛围背景；样式 3 去掉与系统按钮冲突的顶部栏，控件悬浮右上角
- 🖥️ **Windows 顶栏上移** — 主界面顶栏整体上移收紧顶部空白，右上角最小化 / 最大化 / 关闭改为方块按钮并上移对齐
- 🖱️ **歌单 / 歌手 / 专辑右键菜单** — 歌单、歌手、专辑均支持「播放整个」「添加到播放列表」；歌手和专辑还支持「加入歌单…」「隐藏全部歌曲」（复用单曲隐藏逻辑，可逐首恢复）
### v1.3.0 (2026-12-22)
> 🎨 切歌封面过渡不闪占位图 + 🪟 mini 最大尺寸调整为 800×800
- 🎨 **切歌封面过渡不再闪「无专辑图」** — mini 界面与主界面左下角在新歌封面加载完成前保留上一张，封面到达后淡入切换；只有确认新歌没有封面时才显示占位图标
- 🪟 **mini 模式最大 800×800** — 窗口上限从 1000×1000 收紧为 800×800，拖拽缩放、系统封顶与记住的窗口边长同步生效
### v1.2.5 (2026-12-22)
> 💿 专辑分组修复 + ☑️ 批量工具栏两行对齐与多选右键补全 + ↕️ 「本地 / 我喜欢」回到顶部
- 💿 **修复 Mac 端专辑识别** — 改按专辑歌手（ALBUMARTIST / TPE2 / aART）聚合，缺失时回退歌曲歌手，并合并版本后缀与标点差异，合作歌曲不再被拆成独立专辑
- ↕️ **「本地 / 我喜欢」不再跳到当前歌曲** — 点击侧栏回到列表顶部，不再自动定位并锁定正在播放的歌曲
- ☑️ **多选批量工具栏两行布局** — 操作按钮与表头图标列上下对齐：加入队列 / 加入歌单、喜欢 / 取消喜欢、隐藏 / 恢复
- 🖱️ **多选右键菜单补全** — 选中多首时提供独立的 喜欢 / 取消喜欢 / 隐藏 / 恢复（带「N 首」）
### v1.2.4 (2026-12-22)
> 🖱️ 底栏歌曲右键菜单 + ⚙️ 设置页整理 + 🖥️ Windows 2K 字体加粗优化
- 🖱️ **底栏左下角歌曲右键菜单** — 在封面 / 歌曲信息上右键改为弹出与歌曲列表一致的菜单（加入歌单、喜欢 / 取消喜欢、隐藏 / 取消隐藏等），不再出现系统「将图像另存为 / 复制图像」菜单
- ⚙️ **设置页整理** — 去掉右上角关闭 X，标签顺序调整为 通用 / Agent / 介绍 / 日志 / 调试
- 🖥️ **Windows 2K 小字号加粗优化** — 播放全部、侧栏选中项、底栏歌名等小字号加粗中文改用更适合小字号的字重，不再因笔画拥挤而发虚
### v1.2.3 (2026-12-22)
> 🏷️ 筛选标签更紧凑 + 🎤 多歌手识别修复 + 🪟 Windows mini 标题栏与右键菜单 + 📖 介绍页精简
- 🏷️ **筛选标签更紧凑** — 缩小「歌手：xxx」胶囊高度 / 字号 / 关闭按钮，并收掉筛选栏上下多余留白，滚动时顶部裁切线不再压得太低，同时保留与顶栏和侧边的间距
- 🎤 **多歌手识别修复** — 支持不带空格 / 全角斜杠分隔的合作歌手（如 `Taylor Swift/Bon Iver`、`薛之谦/刘惜君`、`Charlie Puth/Selena Gomez/Mr. Collipark`），同时保留 `AC/DC` 等斜杠缩写乐队名
- 🪟 **Windows 去掉原生标题栏 + 歌词关闭 X** — 窗口标题栏融入界面，右上角改为自绘的最小化 / 最大化 / 关闭按钮，顶栏自动留出安全间距；普通歌词页移除容易和窗口关闭键混淆的「关闭歌词」X，只保留全屏入口（点侧栏其它界面或按 Esc 即可离开）；mini 模式只保留专辑封面，右键不再弹 WebView 原生菜单，改为歌曲菜单（加入歌单、喜欢 / 取消喜欢、隐藏 / 取消隐藏等），并把「最小化」放进右键菜单
- 📖 **介绍页更新** — 精简基础使用与特色功能说明，补充 AI 控制能力与权限边界介绍
### v1.2.2 (2026-12-22)
> 🎤 歌手专辑快捷入口 + 🏷️ 版本号升级
- 🎤 **歌手详情专辑数可点击** — 点击「N 张专辑」进入专辑界面并筛选该歌手的专辑（含合唱专辑），顶部显示可清除的「歌手：xxx」筛选标签
- 🪟 **完善 Windows 安装后图标缓存刷新** — 安装钩子追加刷新安装目录与开始菜单目录，避免安装目录里的 `jlocal.exe` 文件图标显示为空白
### v1.2.1 (2026-12-21)
> 🚫 取消界面歌曲拖动 + 🪟 修复 Windows 应用图标圆角 + 🔗 CLI 自动注册 PATH
- 🚫 **取消界面内歌曲拖动** — 移除歌曲列表行拖动、拖到侧栏歌单 / 队列按钮、底栏队列按钮投放、队列面板拖入与拖动排序手柄及对应提示；右键菜单与「加入歌单 / 加入队列」按钮、队列移除 / 清空 / 仅保留当前等操作保留；窗口拖动与外部音频文件拖入导入不受影响
- 🪟 **Windows 应用图标圆角** — `icon.png` 等全部应用图标 PNG、`icon.iconset` 全部尺寸、`icon.icns` 与 `icon.ico` 7 个尺寸统一改为约 20% 圆角透明边角，窗口 / 任务栏 / 安装包不再显示方形图标
- 🧹 **修复桌面快捷方式旧方形图标缓存** — Windows 按路径缓存 exe 图标，覆盖升级后手动创建的桌面快捷方式可能继续显示旧方形图标；新增 `src-tauri/nsis-hooks.nsh`（NSIS 安装钩子），安装 / 升级完成时对 `jlocal.exe`、`jlocal-cli.exe` 与快捷方式调用 `SHChangeNotify` 刷新资源管理器图标缓存
- 🔗 **`jlocal-cli` 自动注册到用户 PATH** — 应用启动时把随软件分发的 CLI 链接到 `$HOME/.local/bin`（macOS / Linux，并补 shell PATH）或追加安装目录到用户环境变量（Windows）；新增只读命令 `get_agent_cli_info`，设置页 Agent 标签显示完整路径与注册状态
- 🧭 **Agent Skill 写入 CLI 完整路径** — 生成的 Skill 顶部直接给出 `jlocal-cli` 绝对路径，并把全部命令示例替换为完整路径（含空格自动加引号），首次调用不再需要查找可执行文件或读取源码
- 🖥️ **Windows 2K 字体更清晰** — 入场动画结束后释放长期合成层，恢复 WebView2 ClearType 亚像素抗锯齿，并开启 `optimizeLegibility` 与字偶距；2560×1440 / 125% 下中英文边缘更锐利

### v1.2.0 (2026-12-21)
> 🤖 Agent 自动唤起应用 + 🧭 全界面导航白名单 + 🎛️ 主界面操作 + ⚙️ 设置页版本信息
- 🚀 **Agent 唤起应用** — JlocalMusic 未运行时，直接执行 `jlocal-cli play artist 王嘉尔` 等白名单命令会自动启动应用、等待界面与曲库加载就绪后执行；新增 `jlocal-cli app open` 只打开 / 唤起软件，已运行则不重复启动
- 🧭 **全界面导航** — `view` 支持 `liked / history / local / albums / artists / playlists / hidden / settings`；新增 `playlists open <歌单ID或名称>` 进入并停留在歌单详情；`view albums / artists` 对应专辑 / 歌手切换，`artists open / albums open` 对应点击歌手名 / 专辑名，效果等同点击而非模拟鼠标
- 🎛️ **主界面操作接口** — `sidebar collapse|expand|toggle` 收起 / 展开侧栏，`queue open|close|toggle` 打开 / 关闭播放队列面板（只控制面板显隐、不改队列内容，mini 中打开会先退出 mini），`volume mute|unmute|toggle` 切换静音（与音量条按钮同源），`locate` 触发当前界面的「正在播放」定位（mini / 全屏歌词 / 设置页不可用）；`status` 增加 `is_muted`、`ui.sidebar_collapsed`、`ui.queue_open`
- 🔐 **权限边界不变** — 仍只允许代码层白名单命令；进入设置界面只作展示，不能修改设置，不开放删除 / 写入 / 文件 / 代码 / 系统命令；禁止用 `osascript`、脚本等模拟点击绕过
- ⚙️ **设置页与 Skill 同步** — Agent 标签新增全界面导航与自动唤起标签，权限说明、版本历史与关于页更新至 v1.2.0；复制的 Skill 同步新命令与冷启动说明
- ✅ **验证** — `npm run check` 全绿；前端 67 文件 627 项测试；Rust 216 passed / 1 ignored、`jlocal-cli` 6 passed；`cargo fmt --check` 与 `npm run build` 通过；模拟冷启动验证 CLI 自动拉起并等待就绪后发命令

### v1.1.0 (2026-12-21)
> 🪟 Windows 终端弹窗修复 + 🎨 全局专辑色表面 + 🤖 本机 Agent 白名单控制
- 🪟 **修复 Windows 终端弹窗** — `curl`（歌手头像）、`ffmpeg / ffprobe`、`cmd`（副文件夹 junction）等子进程统一加 `CREATE_NO_WINDOW`，点击歌手 / 正在播放 / 已隐藏等界面不再连续闪出一堆黑框终端
- 🎨 **全界面表面色跟随专辑色** — 新增 `useAlbumSurfaceTheme`，从底栏同源专辑色推导 `--surface-0..3`、`--scrim`、`--scrim-soft` 并 320ms 平滑过渡；分段器、卡片、菜单、对话框、遮罩与已隐藏页说明条不再使用固定黑灰
- 🖼️ **侧栏细节** — 收起态 Logo 放大到 48px，与底栏专辑封面同大小；空白区悬停提示改为「右键切换侧栏状态」
- 🤖 **设置 → Agent 与本机白名单控制** — Agent 标签页提供权限边界标签、`允许本机 Agent 控制` 开关（默认开启）与一键复制 Skill；Rust 仅监听 `127.0.0.1` 随机端口并使用每次运行随机令牌，请求先解析为强类型 `AgentCommand` 白名单，前端再按同一白名单分发。`jlocal-cli` 开放只读查询、基础播放、音量、进度、播放模式、歌词1/2/3与 mini 模式，删除、写入、文件与代码访问及所有未列出命令或多余字段在代码层直接拒绝
- 📈 **验证** — 前端 66 文件 595 项测试通过、`npm run check` 全绿；Rust 216 passed / 1 ignored、`jlocal-cli` 5 passed
- 🪟 **mini 上限与全屏退回主模式** — mini 窗口最大 1000×1000（记住的尺寸、拖拽缩放、resize 校正都会钳制）；mini 期间最大化 / 全屏会自动切回主界面，恢复窗口前先退出全屏 / 最大化；Windows 双击 mini 封面可稳定退出（移动超过 6px 才开始拖动窗口，不再吞掉双击）
- 🖱️ **精简右键菜单** — 歌曲右键移除「复制歌名 - 歌手」「复制文件路径」（歌曲属性弹窗仍可复制路径），歌单卡片右键移除「导出为 M3U…」（详情工具栏导出保留）
- 📌 **加入歌单浮层贴近点击位置** — 按自然高度与上下可用空间决定展开方向；两侧都放不下时贴着按钮并限制最大高度内部滚动，不再甩到视口边缘
- 🎨 **侧栏 / 底栏反馈与收起动画统一** — 底部「收起侧栏 / 快捷键 / 设置」与主导航共用 `NavItem` 的尺寸与收起过渡，图标悬停放大并带柔和光环；侧栏收起时底栏封面平滑滑动，封面与右侧歌词信息入口增加悬停底色、按压与歌词图标反馈
- ▶️ **专辑 / 歌手详情「正在播放」** — 由右上角紧凑图标改为与其他视图一致的大号按钮，放在搜索框左侧
- ⚙️ **设置页说明更新** — 「介绍」页同步歌词入口、mini 上限 / 全屏退回主模式 / Windows 双击退出、整窗拖动说明，版本历史补充本轮条目（版本保持 1.1.0）
- ✅ **本轮追加验证** — `npm run check` 全绿；前端 67 文件 607 项测试；Rust 216 passed / 1 ignored、`jlocal-cli` 5 passed；`cargo fmt --check` 与 `npm run build` 通过

### v1.0.2 (2026-12-21)
> 🔗 专辑 / 歌手 / 歌单联动 + 🪟 mini 与三套歌词切歌动效 + 🎨 配色盘修复
- 🔗 **专辑 / 歌手 / 歌单联动** — 专辑详情歌手名可点击进入歌手详情；歌单详情封面可点击直接播放整张歌单
- 🎲 **「播放全部」随机起点** — 专辑、歌手、歌单、我喜欢的「播放全部」与详情封面点击都随机挑一首作为开头，队列仍为当前排序的全部歌曲
- 🖼️ **修复滚动后封面消失** — 大曲库滚动时全局封面 LRU 缓存淘汰旧条目，已挂载的专辑 / 歌手卡片仍保留当前封面，不再掉回占位图
- 💬 **侧栏空白区悬停提示** — 鼠标停在侧栏导航与底部按钮之间时，右侧提示「右键切换菜单栏状态」（收起 / 展开状态均可用）
- 🎯 **底栏左下角分区互动** — 专辑封面与右侧歌曲信息拆成两个独立点击区域：封面保留缩放 / 点击脉冲 / hover 遮罩，右侧标题、歌手、歌词点击进入歌词页
- 🎨 **统一参考底边栏深度** — “添加到歌单”浮层、正在播放按钮、顶部与详情搜索框、歌词右键菜单的底色都取自底栏同源专辑色 `colors.playerBar`，并随切歌平滑过渡
- 🪟 **歌词右键菜单平面化** — 字号与偏移浮层去掉 `.lg-glass` 玻璃 / 模糊 / 渐变，改为纯色平面面板 + 细描边，与底边栏同深度
- 🪟 **mini 切换不闪不卡** — 等窗口尺寸真正生效后再挂载对应界面，进入 / 退出使用非线性弹性动画
- 🎨 **三套歌词切歌防闪** — 加载新封面 / 取色时保留旧状态，520ms 颜色平滑过渡 + 460ms 封面淡入
- 🎯 **修复** — 「回到当前播放」按钮错位被裁切；设置页自定义主题色改为按钮旁 24 色色板 + 十六进制输入，不再弹到窗口左下角
- 📈 **验证** — 前端 64 文件 574 项测试通过、`npm run check` 全绿

### v1.0.1 (2026-12-21)
> 🖼️ 歌手右键换头像封面 + 🖱️ 底栏左下整块进歌词页 + 🪟 全屏切 mini / 歌词浮层 / 稳定性修复
- 🖼️ **歌手头像自定义封面** — 右键歌手卡片或歌手详情头像 →「更换歌手头像封面…」→ 按该歌手的专辑选择封面（同一专辑只列一项），歌手卡与歌手详情统一替换在线头像；支持恢复默认，所选歌曲删除后自动回退
- 🖱️ **底栏左下整块进入歌词页** — 点击封面、歌名、歌手或当前歌词任意位置都能进入歌词页
- 🪟 **全屏切 mini 自动退出全屏** — 进入 mini 前先退出系统全屏 / 最大化并等待窗口尺寸稳定；歌词字号 / 偏移右键浮层改为跟随专辑 dock 配色的液态玻璃
- 🛡️ **稳定性加固** — 无音频设备静默启动并懒重连、运行日志 5MB 轮转、更新检查 12s 超时、在线歌手头像缓存上限 200
- 🧊 **液态玻璃更接近原生** — 三套放大歌词改为高通透清玻璃 + 镜面棱边 + 细阴影（去掉厚白渐变 / 整圈彩虹描边，压低光斑水滴焦散噪点）；风格切换按钮提示改为「样式1 / 样式2 / 样式3」
- 🎯 **封面点击播放 / 暂停动画** — 三套样式暂停时专辑封面弹性缩小、轻微倾斜、降饱和压暗，恢复播放带回弹（原版黑胶同步停转）
- 🧭 **侧栏与视图切换丝滑化** — 左侧栏右键收起为仅 Logo + 图标圆球的窄栏（持久化，悬停显示 Tooltip）；懒加载视图空闲 / 悬停预加载 + 方向感知淡入滑入过渡
- 📈 **验证** — 前端 53 文件 532 项测试；后端 208 项（1 项联网手动验收 ignored）；tsc / eslint / prettier / cargo fmt 全绿

- **1.0.1 追加（联动与 mini 动效）**：专辑详情歌手名可点击进入歌手详情；歌单详情封面可点击播放全部；进入 mini 等窗口缩好后再挂载迷你界面（预热 chunk、并行窗口 IPC），退出 mini 等窗口恢复后播 560ms 弹簧惯性入场动画，不再与窗口 resize 叠帧或先闪超大专辑图

### v1.0.0 (2026-12-21)
> 🎤 放大歌词细节修复 + 🎨 添加到歌单平面化封面 + 🖼️ 歌单右键选歌换封面
- 🎤 **歌词播放条提亮** — 三套放大歌词的播放主按钮、dock 底色、进度条与上一首 / 下一首图标整体提亮
- 📐 **当前歌词边框防裁切** — 原版歌词行 `px-7`、Win 版当前行 `px-6 py-5`，长歌词或大字号换行都不会再裁掉玻璃边框
- 🖼️ **点小封面返回普通歌词页** — 放大歌词底部播放条左侧的小专辑图改为可点按钮，点击退出全屏回到正常桌面歌词页（大封面仍切换播放 / 暂停）
- ➖ **去掉「下一首播放」** — 放大歌词快捷操作只保留喜欢 / 隐藏 / 加入歌单
- 🎵 **添加到歌单更平面** — 列表图块改为扁平圆角底色，并自动显示歌单页使用的专辑封面（含自定义封面）
- 🎨 **歌单卡片右键切换封面** — 右键歌单 →「切换歌单封面…」→ 从歌单选一首歌作为封面（专辑封面 + 标题 + 歌手，支持恢复默认）；数据库新增 `playlists.cover_song_path`，歌曲被移出时自动回退首曲
- 📈 **验证** — 前端 52 文件 511 项测试；后端 205 项（1 项联网手动验收 ignored）；tsc / eslint / prettier / cargo fmt 全绿

### v0.15.1 (2026-12-20)
> 🖼️ 歌手头像（缺图回退专辑封面）+ 🔃 统一表头排序 + 缓存迁入音乐文件夹
- 🖼️ **歌手头像** — 歌手卡与歌手详情优先使用网易云音乐公开搜索匹配到的歌手图（按归一化歌手名 / 别名匹配），不再一律复用专辑封面；统一处理为 300×300 JPEG
- 📁 **缓存位置** — 头像缓存放在 `<主音乐文件夹>/.jlocal/artist_avatars/`，与 `music.db` 同目录，随曲库一起备份 / 迁移，不占项目目录或应用包体积（开发迭代 0.15.1.2）；旧版应用数据目录缓存首次读取时自动复制
- 🪜 **专辑封面回退** — 在线歌手图优先级最高；未匹配到歌手图（或离线）时回退到之前的专辑封面，再没有才显示主题色占位图标（开发迭代 0.15.1.3）
- 🔃 **排序整理** — 去掉「更多排序」胶囊栏，标题 / 歌手 / 专辑 / 喜欢 / 播放次数 / 时长统一收口为表头排序，时长图标在所有歌曲视图都能点击排序
- 📈 **验证** — 前端 44 个测试文件 / 450 项测试；后端 198 项测试（1 项联网手动验收 ignored）；tsc / eslint / prettier / cargo fmt 全绿

### v0.15.0 (2026-12-20)
> 🔥 随机热播模式 + 🎲 歌单「播放全部」随机起点
- 🔥 **随机热播** — 第四种播放模式（顺序 → 单曲循环 → 随机 → 随机热播）；不放回加权随机：播放次数 &gt;50 权重 ×2、&gt;200 权重 ×3 封顶；当前歌曲固定第一位；mini 模式共用这四种模式
- 💬 **悬停说明** — 随机热播按钮停留 0.5 秒显示「增加高播放次数歌曲的权重」
- 🎲 **歌单播放全部** — 从歌单当前排序中随机选一首作为起点，队列仍保留整张歌单，避免每次都从第一首开始
- 📈 **验证** — 前端 43 个测试文件 / 444 项测试；后端无改动（192 项）

### v0.14.0 (2026-12-20)
> 📍 「正在播放」快捷定位 + 📜 播放历史置顶当前歌曲 + 💬 表头悬停提示 + 🎵 歌词页布局微调
- 🎵 **歌词页专辑区** — 专辑列加宽到 37%（最小 344px，左内边距 40px），小窗口下封面不贴左、不被裁切
- 📍 **正在播放定位** — 标题栏 / 详情页顶部按钮滚动到当前歌曲并短暂高亮：支持本地 / 我喜欢 / 隐藏 / 历史、所属专辑或歌手卡片、包含当前歌曲的歌单
- 📜 **播放历史** — 第一行固定显示正在播放的歌曲，自动剔除同路径旧记录避免重复
- 💬 **表头提示** — 加入歌单、我喜欢、隐藏歌曲、移出歌单、歌曲时长 · 点击排序均有悬停文字反馈；定位目标短暂脉冲高亮
- 📈 **验证** — 前端 41 个测试文件 / 431 项测试；后端 192 项

### v0.13.0 (2026-12-20)
> 🔍 搜索与备份恢复升级 + ✅ 批量操作补全 + 🎤 歌词偏移 + ⚡ 大曲库扫描控制
- 🔍 **搜索增强** — 空格分词多关键词 AND（可跨字段，如「周杰伦 晴天」）、命中文字高亮、单字母拉丁查询按整词匹配、`ü` / `v` 互通、列表显示匹配计数
- ✅ **批量操作** — 新增全选 / 反选 / 清空选择（保留多选模式），与批量喜欢、隐藏、加入队列、加入歌单、移出歌单配合使用
- 💾 **跨平台备份 / 恢复** — 备份 schema 升至 2，包含副文件夹记录；恢复前先预览，手动选择新主文件夹与旧副文件夹的新位置，必要时自动创建符号链接 / Windows junction，按最长旧根优先重映射 Windows ↔ macOS 路径，还原喜欢、隐藏、歌单、播放次数与历史
- 🎤 **歌词偏移** — 底栏、mini 歌词与歌词页共用 ±5 秒偏移（步进 0.5 秒），右键浮层新增提前 / 归零 / 延后
- ⚡ **大曲库优化** — 扫描可取消；缩略图缓存上限 256MB，按最近使用时间淘汰
- 🗂️ **排序补全（部分已迭代）** — 新增表头时长排序、临时「更多排序」胶囊栏（v0.15.1 已移除）、曲目号与最近播放数据
- 📚 **文档** — 新增 `docs/FEATURES_AND_LOGIC.md`，记录基本功能、关键数据流与按版本变更
- 📈 **验证** — 前端 39 个测试文件 / 421 项测试；后端 191 项

### v0.12.0 (2026-12-20)
> 🗂️ 曲库备份与迁移 + 🖥️ 系统媒体键 / 托盘 / 开机自启 / 文件关联 + 🎵 Gapless / ReplayGain / 输出设备选择
- 🗂️ **曲库备份 / 恢复** — 导出歌单、喜欢、隐藏、播放次数、播放历史与取消隐藏覆盖为 JSON；恢复时先扫描当前曲库并按完整路径 → 旧相对路径 → 唯一文件名 / 父目录名重新匹配
- 🧭 **缺失歌曲重定位** — 检查磁盘上已不存在的歌曲，在新目录重新匹配并迁移喜欢、歌单、播放次数与历史；主文件夹外的新目录自动登记为副文件夹链接
- 👀 **可选文件夹监听** — 每 10 秒只哈希目录路径与 mtime（不逐个 stat 文件），变化后去抖 1.5 秒再增量扫描并自动刷新曲库
- 🎛️ **系统媒体键与「正在播放」** — macOS 接入 MediaPlayer（锁屏 / 控制中心 / 耳机线控 / 键盘媒体键），Windows 接入 SMTC；支持播放 / 暂停 / 停止 / 上一首 / 下一首 / 拖动进度
- 🖥️ **系统托盘与关闭到托盘** — 托盘菜单可显示主窗口、播放 / 暂停、上一首、下一首、退出；可选关闭窗口最小化到托盘
- 🚀 **开机自启开关** — macOS 写 LaunchAgents、Windows 写当前用户 Run 项、Linux 写 autostart desktop
- 🔗 **音频文件关联** — 支持从系统用 JlocalMusic 打开 mp3 / flac / wav / m4a / aac / ogg / opus / dff / dsf；曲库外文件走 `play_external_file` 直接播放，不计入曲库次数与历史
- 🎵 **Gapless 无缝播放** — 提前预解码下一首，距结尾 0.8 秒按剩余时长精确调度；暂停 / seek / 切换选项后自动重新预解码，无缝衔接后同步队列、历史、次数与媒体信息
- 🔊 **ReplayGain 响度对齐** — 关闭 / 按曲目 / 按专辑三档，专辑标签缺失回退曲目，无标签保持原音量，增益限制在 [-24, +12] dB
- 🎚️ **音频输出设备选择** — 设置页列出 / 刷新输出设备；切换前先解码再从原位置在新设备恢复；启动时保存的设备不可用自动回退默认
- ⚙️ **设置页** — 新增「播放」「系统集成」「曲库维护」三组卡片；版本号更新至 v0.12.0
- 📈 **验证** — 后端 188、前端 37 文件 387 测试通过；clippy / fmt / tsc / eslint / prettier 全绿（Windows 专属 SMTC / 注册表 / junction 代码未在本机编译验证；未生成安装包）

### v0.11.2 (2026-12-20)
> 🩺 持久化日志 + 前端错误上报 + 一键导出诊断
- 📝 **持久化日志** — 日志写入应用数据目录 `logs/jlocal.log`，启动最早阶段打开；超过 5MB 自动轮转一份备份，单条日志限长
- 🐞 **崩溃与前端错误留痕** — panic hook 记录 panic 位置 / 消息 / backtrace；前端全局错误、ErrorBoundary 崩溃与操作失败自动上报（去重 + 限流）
- 📤 **一键导出诊断** — 设置页日志区点「导出诊断」：内存日志 + 持久化日志 + 前端操作日志 + 最近 3 份 macOS 崩溃报告导出到桌面
- 📋 **复制错误信息** — ErrorBoundary 崩溃页新增「复制错误信息」（错误名、堆栈、组件栈、时间）
- 🛠️ **本机收集脚本** — `npm run diagnostics`（`scripts/collect-diagnostics.sh`）收集系统信息 / 进程 / 应用版本 / 日志 / 崩溃报告并打包 zip
- 📈 **验证** — 后端 167、前端 378 测试通过；clippy / fmt / tsc / eslint / prettier 全绿

### v0.11.1 (2026-12-20)
> 🐛 修复 Windows 多开 / 副文件夹残留 / macOS 缩放卡死 + 🌌 放大歌词新增 Windows 适配版
- 🪟 **修复 Windows 重复多开** — 加入单实例锁，再次启动时唤回并聚焦已有主窗口
- 📁 **修复 Windows 副文件夹显示 unknown 且删不掉** — 只有真正的符号链接 / junction 才算副文件夹，删除时按链接类型处理
- 🪟 **修复 macOS 窗口缩放卡死** — 自动检测并修复 AppKit `resizeIncrements` 损坏；mini 窗口尺寸更新增加有限数校验与竞态保护
- 🌌 **放大歌词双界面** — 字号减 / 加旁新增「原版 / Win 版」切换并记住选择；Win 版为原生标题栏重新设计：顶部信息条 + 左侧大封面与信息卡 + 右侧圆角歌词面板 + 底部内嵌播放条，去掉旋转黑胶 / 斜切玻璃 / 光晕，900×600 不遮挡；Windows 默认 Win 版，macOS 默认原版

### v0.11.0 (2026-12-19)
> 📊 专辑与歌手默认按歌曲数排 + 🧑‍🎤 歌曲列表独立歌手名排序 + ✅ 批量多选 + 🎵 mini 三行歌词
- 📊 **专辑页默认优先显示歌手** — 每次打开先落在「歌手」浏览（页签顺序歌手 > 专辑）；专辑与歌手默认按歌曲数从多到少排序，同数量先按歌手名、再按专辑名排序
- 🧑‍🎤 **歌曲列表新增「歌手名」排序** — 表头独立按钮，升序 / 降序 / 默认循环切换；标题、歌手名、专辑排序互斥
- ✅ **歌曲列表批量选择** — 表头「多选」模式整行勾选，也可用行首复选框、⌘ 单选、Shift 连选；支持批量喜欢、隐藏、加入队列与加入歌单
- 🎵 **mini 模式显示三行歌词** — 上一句 / 当前句 / 下一句，当前句高亮，长歌词自动换行不再截断
- 🎛️ **mini 模式三档播放模式** — 与正常模式一致的顺序播放 / 单曲循环 / 随机播放，点击循环切换
- 🎬 **mini 模式切换动画** — 进出 mini 时旧界面淡出缩小、换层后新界面淡入（专辑图带轻微弹性落位），只动 transform / opacity
- 🔢 **本地列表显示播放次数** — 后端已累计到 `play_counts`，启动时一次性拉取全表，播放成功本地直接 +1，行内显示累计次数
- 📝 **加入歌单浮层更稳定** — 第一项固定为「我喜欢」；滚轮只滚动歌单选项，不带动背后的歌曲列表；无全屏遮罩，成功后用右下角文字提示告知结果
- 🖱️ **可点击的小歌词** — 底栏单行歌词与 mini 小歌词都能点击进入歌词页
- 🌌 **歌词沉浸全屏模式** — 歌词页右上角全屏键一键展开，隐藏左侧栏与底栏；专辑封面放大模糊做背景，叠加双层专辑色呼吸光晕、玻璃白网格 / 斜切玻璃带 / 大圆弧 / 点阵纹理；左侧封面舞台带错位玻璃底座、同心环与缓慢自转的黑胶唱片，配玻璃歌曲信息卡；右侧玻璃歌词卡带 LYRIC FLOW 行数计数、上下渐隐、专辑色高亮胶囊与手势提示，底部播放条含小封面与专辑色进度条；保留字号调节、滚轮、跳转与点击封面播放暂停，右上角胶囊按钮 / Esc 返回正常歌词页，动效只用 transform / opacity
- ➖ **歌词字号减 / 加按钮** — 正常与沉浸歌词界面右下角各提供一个简洁的减号 / 加号胶囊按钮，直接调整并持久化字号（右键调节仍保留）
- 🔗 **歌词页歌手 / 专辑可点击** — 点歌手进入对应歌手详情（合唱歌曲每位歌手分别可点），点专辑进入专辑详情；正常与沉浸歌词界面都支持
- 🪟 **Windows 适配** — 原生深色标题栏 + 非透明窗口配置、Segoe UI / 微软雅黑字体、滚动条去箭头、Ctrl / Shift 快捷键文案、mini 模式 1:1 缩放兜底、多尺寸 `icon.ico`、NSIS 中文安装包配置
- 📈 **验证** — 前端 34 文件 365 测试通过；tsc / eslint / prettier 全绿

### v0.10.2 (2026-12-19)
> 🗂️ 数据存进音乐文件夹 + 🎨 主题「随专辑」 + 🪟 悬浮专辑图 mini 模式 + 🖱️ 交互细节
- 🗂️ **数据存到音乐文件夹** — 设置、歌单、喜欢等改存到音乐文件夹下的 `.jlocal` 目录，软件更新或重装后仍能读到；首次启动自动从旧位置迁移，旧库保留作备份
- 🎨 **主题色「随专辑」** — 主色跟随当前歌曲封面的主色变化，没有封面或封面为灰阶时回退蓝色；色相取自封面，饱和度与亮度对齐预设档位
- 🪟 **mini 模式改为悬浮专辑图** — 窗口缩成一张透明圆角的专辑图，平时只显示封面；鼠标移上去浮出歌名、播放控制与细进度线，双击封面或点展开按钮回到正常模式
- 🎵 **底栏单行歌词** — 底栏显示当前歌词行；左下角封面悬停有轻遮罩反馈，点击进入歌词页
- 🔗 **行内跳转** — 点击歌曲行的专辑名进入专辑详情，点击歌手名查看该歌手的全部歌曲（合唱歌曲每位歌手各自可点）
- 💿 **专辑页新增「歌手」浏览方式** — 合唱歌曲同时归属每位参与歌手；专辑卡片悬停只放大封面
- 🖱️ **交互细节** — 窗口拖动范围扩大到侧栏空白 / 歌词页 / mini 卡片；底栏按钮悬停放大、按下回弹并带主题色脉冲环；macOS 未聚焦窗口也有悬停反馈；播放模式图标更直观（顺序播放三横线、单曲循环带「1」）
- ⚙️ **设置页** — 副文件夹并入「音乐文件夹」卡片；主题色改为一行圆形色块（蓝 / 橙 / 荧光绿 / 自定义取色 / 随专辑）
- 📈 **验证** — 后端 158、前端 305 测试通过；clippy / fmt / tsc / eslint / prettier 全绿

### v0.10.1 (2026-12-19)
> 💿 专辑视图 + 📚 歌单 + 🖼️ 封面清晰度 + 🎨 Material 3 Expressive
- 💿 **专辑视图** — 按「专辑 + 歌手」聚合曲库，封面网格 + 详情页，支持排序、搜索与一键播放整张专辑
- 📚 **歌单功能** — 新建 / 重命名 / 删除，批量加入、单曲与批量移出，数据落库重启后仍在
- 🖼️ **封面不再发糊** — 专辑 / 歌单卡片与歌词页改用 512px 高清封面，列表行内缩略图 56px → 112px
- 🎵 **播放修复** — 进度条约 1/6 速、切歌失败污染队列与历史、清空队列后仍播放、DSD seek 单位、UTF-16 歌词乱码、音量竞态等
- 🎨 **界面** — 整体改用 Material 3 Expressive；圆角收敛到 5 档并修正对齐；底栏改为整条铺满的直角长条
- 📈 **验证** — 后端 158、前端 208 测试通过；clippy / fmt / tsc / eslint / prettier 全绿

### v0.10.0 (2026-12-13)
> 🔴 数据安全 + 🎵 播放竞态 + 🖼️ 元数据守护 + 🖥️ 界面修复
- 🔴 **换曲库不再误删数据** — 等价路径（符号链接、含 `..`、尾斜杠）改为 canonical 比较。此前把曲库改成同一目录的另一种写法会被判成「完全不同」，整库记录连同喜欢/播放历史经外键级联删除且不可恢复
- 🔴 **整目录删除后记录会清理** — 删掉整个专辑目录不再留下「列表可见、播放/收藏/删除却全被拒绝」的僵尸记录；外接盘未挂载、或二级文件夹的符号链接目标不可达时仍严格保留
- 🔴 **换曲库清理与扫描串行** — 清理改在全局扫描锁内执行，旧扫描不会把刚删掉的旧目录歌曲写回
- 🎵 **切歌不再串台** — 加密歌曲解密耗时数秒，期间点别的歌不会被先点击的请求顶掉（新增播放请求序号）
- 🎵 **单击不重置队列** — 同一批歌曲内切歌只更新当前位置与队列来源，shuffle 下不再整队重新洗牌、已播上下文不丢失
- 🎵 **底栏爱心处理隐藏歌曲** — 对正在播放的隐藏歌曲点喜欢时一并取消隐藏，否则「我喜欢」列表过滤后看不到它
- 🖼️ **NCM 元数据不被占位覆盖** — 解析失败只刷新封面与扫描字段，正确的歌手/专辑/时长保留；解密缓存改原子写入并拒绝 0 字节产物
- 🖼️ **封面/歌词/隐藏口径修复** — 缩略图失败不再回退整图（避免几十 MB 的 IPC 放大）、目录封面候选先探测存在性、同目录 `cover.jpg` 与歌词均走 canonical 路径（防符号链接越权与替换窗口）、批量隐藏只写已入库路径
- 🖥️ **界面修复** — 长列表滚动到底不再整片空白（虚拟列表绑定真正的滚动容器）、播放历史不再出现重复行、Esc 可清空搜索框
- 📈 **验证** — 后端 140、前端 152 测试通过；clippy / fmt / tsc / eslint / prettier 全绿

### v0.9.8 (2026-12-03)
> 🎵 NCM 原生播放 + 🏷️ 元数据入库 + 🖱️ 交互修复
- 🎵 **NCM 开箱即用** — 底层内置 `ncm2mp3-core` 解密到应用缓存，不再依赖外部 `um`；界面无任何解锁入口
- 🏷️ **NCM 元数据/封面入库** — 扫描时解析标题、歌手、专辑、时长、封面，去掉「无法播放」「不支持的格式」占位
- 🖱️ **单击播放** — 加密格式不再显示「不支持」；歌曲行单击即播，Cmd/Ctrl/Shift 仍可多选
- 💬 **提示修复** — 右下角提示上移避开播放栏，喜欢/隐藏提示移除 emoji
- 🔒 **底层能力** — `um`/FFmpeg 转换保留但不在 UI 暴露；解密产物只进应用缓存，不污染曲库
- 📈 **验证** — 后端 127、前端 143 测试通过；clippy / fmt / tsc / eslint / build 全绿；5 个真实 NCM 播放验证通过

### v0.9.7 (2026-12-03)
> 🖼️ 封面落盘 + 🔍 扫描单飞 + 🗃️ 数据模型清理 + 🧹 死代码清理
- 🖼️ **封面从 DB 迁到文件缓存** — `songs.cover` 只存 `file:` token，启动后台分批迁移旧 base64；单张封面最大 5MB，大曲库不再把 SQLite 撑到数 GB
- 🔴 **修复离线曲库封面被清空** — 外置盘未挂载时旧逻辑读不到源文件 mtime，会按「无效封面」清空（实测一次清掉 9 张）；改为按内容哈希落盘，仅 base64 损坏才清空
- 🖼️ **列表封面补齐目录回退** — DB 无嵌入封面时读取同目录 `cover.jpg`/`folder.jpg` 并写回缓存，同专辑目录只扫一次
- 🔍 **扫描单飞 + 可取消** — 启动扫描与设置页扫描全局串行；换音乐文件夹时旧扫描在阶段边界退出，避免旧扫描把已清理歌曲写回
- 📉 **扫描不再回传整库** — IPC 只回传 `ScanSummary` 计数（发现/入库/跳过/失败），前端按 `save_failed`/`metadata_errors` 给出提示
- 🗃️ **数据库死列清理** — 迁移 19/20 drop `songs.play_count`、`hidden_songs.is_auto_hidden`、`settings.play_mode`；`Song` 移除 `is_liked`/`play_count`/`cover` 的 IPC 字段，`get_songs` 去掉 liked JOIN
- 🛡️ **健壮性** — 缩略图原子写入 + 解码尺寸上限、歌词 1MB 上限、路径白名单递归补全、播放日志只保留文件名
- 🧹 **死代码清理** — 删除未使用的前端导出/配置/CSS、后端零调用辅助函数与 `ncm.rs`/`qmc.rs`，移除 `@testing-library/user-event`
- 📈 **验证** — 后端 112、前端 143 测试通过；clippy / fmt / tsc / eslint / build 全绿；本地实机播放、Seek、切歌、换目录正常

### v0.9.6 (2026-10-14)
> 🔴 数据安全与功能修复 + 🧹 死代码清理 + ⚡ 构建优化
- 🔴 **清理护栏升级** — 此前只判「新路径是目录」，选错空目录会把整库记录连同喜欢/播放历史**永久删光**；现要求新目录至少含一个音频文件，护栏下沉到唯一删除入口
- 🔴 **日志面板恢复可用** — 设置页日志/复制日志此前永远为空（`app_logs` 表零写入方）；改为 tracing 事件进内存环形缓冲（500 条上限），任意日志自动进面板
- 🔴 **深层符号链接可管理** — 递归列出并删除任意深度的副文件夹链接，修掉中间段为链接时的越界删除漏洞
- 🔴 **D2 漏网点** — `get_lyrics`/批量隐藏改走统一入口，空串配置返回正确语义
- 🧹 **死代码清理** — 删前端 `mock-api.ts`（357 行）、20 个零调用后端命令、FTS5 死索引（迁移 15/16）
- ⚡ **入口包 -44%** — 修复 vite 拆包配置错误（React 本体曾被拆进 icons-vendor），main chunk 429.9 → 240.9 kB（gzip 133.0 → 73.9）
- 📈 **测试** — 后端 109，前端 157；clippy / fmt / tsc / eslint 全绿

### v0.9.5 (2026-09-23)
> 🔴 播放与目录功能失效 + 🟠 后端逻辑 + ⚡ 效率专项
- 🔴 **DSD 不再播成噪声** — 解码器未启用 PCM 抽取模式，输出的是原始 DSD 比特流（2.8224MHz），表现为 8 倍速刺耳噪声
- 🔴 **外接盘未挂载时不再覆盖音乐文件夹配置** — 此前会把不可达路径当作「未配置」并写回默认目录，原配置不可恢复
- 🔴 **删除二级文件夹恢复正常** — 原逻辑要求链接的外部目标位于主文件夹内，而二级文件夹本就是指向外部，导致每次删除必然失败
- 🔴 **首次启动自动显示扫描结果** — 扫描完成后广播事件，界面不再停在「曲库为空」
- 🟠 **扫描实现统一** + 顺带修复「扫描提示永远显示 0 首歌曲」
- 🟠 **元数据损坏的文件不再被丢弃**（改用文件名兜底入库）、**多声道文件不再被当作 0 秒跳过**
- 🟠 **嵌套符号链接不再产生「幽灵歌」**（列表可见但操作全被拒）
- 🟠 **取消隐藏加密歌曲后不再被重新隐藏**（新增 `unhidden_overrides` 表记住用户意愿）
- ⚡ **扫描提速 85%** — 去重从逐文件 `realpath` 改为一次 `stat` 取 `(dev, ino)`：6000 首实测 824ms → 121ms
- ⚡ **列表封面改用 56px 并批量取图**（单图像素量降至 1/12.7、每屏 N 次 IPC 压到 1 次）；**首屏懒加载**（入口包 -8.7%）
- ⚡ **修掉 4 处在此前修复过程中引入的性能回归** — 白名单递归查询无缓存（20ms/次）、批量校验重复解析目录、缩略图回收重复 stat 源文件、取消隐藏逐条写库
- 🐛 **点赞不再清空列表多选**
- 📈 **测试增长** — 后端 88→116，前端 155→157

### v0.9.4 (2026-09-20)
> 🔒 数据安全 + 🐛 扫描正确性 + 🎵 歌词 + 🖼️ 资源占用
- 🔒 **外接盘未挂载时不再误删用户数据** — 清理逻辑会删除所有 `!exists()` 的记录，经 FK 级联连带删掉喜欢/播放历史/播放次数；盘未挂载时整盘用户数据会被永久删除。新增护栏：仅当「文件缺失且**父目录仍存在**」才判定为真实删除
- 🐛 **增量扫描同时校验 file_size** — 仅比 mtime 会漏判 `cp -p`/`rsync -t`/恢复备份等「内容变但 mtime 不变」的场景，元数据永久陈旧
- 🐛 **隐藏目录作扫描根不再被整体过滤** — 音乐文件夹名为 `.music` 时曾静默返回 0 首
- 🐛 **非 UTF-8 文件名不再入库** — `to_string_lossy` 产生的 U+FFFD 路径永远无法打开原文件
- 🎵 **`.lrc` 符号链接越权读取修复** + **UTF-8 歌词不再被误判致乱码**
- 🖼️ **嵌入封面上限 5MB** + **缩略图孤儿缓存回收**（此前随库变更持续累积）
- 📈 **测试增长** — 后端 72→75，前端 155

### v0.9.3 (2026-09-19)
> 🐛 数据一致性修复 + 🎨 界面缩放重做 + 🟠 错误隔离 + 🔧 CI 修复
> （v0.9.2 tag 因 CI 故障未产出 release，以下修复实际随 v0.9.3 首次发布）
- 🐛 **外键约束导致写入失败** — 喜欢/播放历史/播放次数的 `path` 外键指向 `songs(path)`，写入前未校验歌曲已入库 → 播放未入库文件时抛 `FOREIGN KEY constraint failed`（**播放次数静默丢失**）。改用 `INSERT ... SELECT ? WHERE EXISTS (...)` 原子化存在性判断，补 3 个回归测试
- 🐛 **二级文件夹真源错位** — 写入用硬编码 `app_data/jmusic-file`、校验读 DB `music_folder`，形成双真源致路径白名单失效。新增 `paths::resolve_music_folder()` 以 DB 为唯一真源
- 🎨 **界面缩放改用 webview 原生缩放** — 原 `<html>` font-size 方案只覆盖 rem，约 78 处 px（图标/封面/内联 gap）不跟随。改用 `Webview.setZoom()`，px/rem/图标/图片全部等比，并清理三处二次缩放补偿
- 🟠 **视图级 ErrorBoundary** — 单个视图崩溃不再整页白屏（Sidebar/PlayerBar 保持可用），切换视图自动重置错误态
- 🔧 **CI 修复** — 三处连锁故障：`ci` job 由 `ubuntu-22.04` 改 `macos-latest`（Linux 缺 GTK）、`gen:types` 前补 `npx vite build`（缺 `dist/` 致 `generate_context!` panic）、`.prettierignore` 排除 ts-rs 生成物（与类型同步校验互斥）。CI 自 v0.8.20 引入以来**首次全绿**
- 🔒 **TOCTOU 修复** — 播放/元数据读取先校验后用原始路径打开，符号链接可在窗口期被替换绕过；新增 `resolve_path_in_music_folder()` 返回 canonical 路径供打开
- 📈 **测试增长** — 前端 147→155（12 文件），后端 **69 个测试 CI 实测全通过**

### v0.9.0 (2026-06-27)
> 🎵 kira 音频引擎重构
- 🎵 **kira 0.12.1 替换手搓 player_thread** — 563 行手搓（mpsc+thread+RwLock+catch_unwind）重构为 345 行 kira `AudioManager` 实现，删除 `flac_decoder.rs`，净减少 438 行
- 🆕 **DsdDecoder** — 实现 kira `Decoder` trait，用 symphonia 0.6.0 fork 统一解码所有格式（含 DSD/ALAC/AAC），解决 kira 0.5↔0.6 版本冲突
- 🗑️ **移除 rodio 依赖** — 统一解码路径，不再区分格式分支
- 📈 **测试增长** — 后端 47→62（+15：DsdDecoder 6 + player 纯函数 9），前端 147/147

### v0.8.20 (2026-06-27)
> 🔍 深度审查修复 + 🔨 手搓代码替换
- 🔍 **14 批深度审查修复** — 覆盖前端 store、后端 player/database、UI 组件，修复 30+ 项真实 bug 与并发竞态（player_thread catch_unwind、LIKE 转义、seek 上界校验、toggleLike/toggleHidden per-path 串行化、onWheel passive 监听器、HMR 定时器泄漏等）
- 🔨 **3 项手搓代码替换** — `withPathLock`/`finalizePromise`/`useAlbumColor` 手搓缓存+singleflight 替换为 `async-mutex-lite` + `lru-cache`，修复 FIFO≠LRU 语义错误，统一项目缓存方案
- 🛡️ **CI/CD 基础设施** — ts-rs 10 类型生成 + pre-push 钩子类型同步检查 + `ci` 门禁 job 拆分
- 📈 **测试增长** — 前端 142→147，后端 36→47

### v0.8.19 (2026-06-24)
> 🔒 安全修复 + 🚀 后端性能
- 🔒 **path_validator symlink TOCTOU 修复** — 移除 `normalize_path` 回退，改用二级文件夹符号链接白名单，防止符号链接绕过读取任意文件
- 🔒 **统一 `get_music_folder_and_targets`** — 消除所有调用方重复代码
- 🚀 **增量扫描（file_mtime）** — 跳过 mtime 未变文件，避免重复提取元数据；前端显示跳过数
- 🚀 **thumbnail 缓存 mtime 失效** — 文件名含 mtime，文件替换后自动重新生成缩略图

### v0.8.18 (2026-06-24)
> 🛡️ 数据一致性 + 🌐 网络健壮性 + 🚀 后端性能
- 🛡️ **libraryStore 并发保护** — fetchSongs/refreshAll 竞态保护，过时结果丢弃
- 🛡️ **playerStore destroy 补全** — HMR/关闭时保存播放历史，防止数据丢失
- 🌐 **更新检查 API 缓存** — localStorage 5分钟缓存，避免 GitHub API 限流
- 🌐 **invokeApi 超时机制** — 15s 默认超时，长耗时操作可自定义
- 🚀 **thumbnail 滤镜优化** — 小尺寸 Triangle 替代 Lanczos3，快 3-5 倍
- 🧹 **移除 tauri-plugin-log 死依赖**

### v0.8.17 (2026-06-24)
> 🐛 Bug 修复 + 🚀 后端性能大优化 + 🛡️ 安全修复
- 🐛 **`filterSongs` 空值保护** — 后端返回空字段时白屏崩溃修复
- 🐛 **`moveInQueue` 拖拽 bug** — `fromIndex < toIndex` 时 originalQueue 顺序错误
- 🐛 **`useSongCover` 清理死代码** — 递归清理永不执行的逻辑修复
- 🚀 **SQLite PRAGMA 调优** — busy_timeout + synchronous=Normal + 64MB cache
- 🚀 **`upsert_songs` 批量插入** — N+1 逐条改 QueryBuilder 分批，扫描入库提速数倍
- 🚀 **scanner rayon 并行** — 元数据提取多核并行，扫描速度数倍提升
- 🚀 **进度事件 500ms→250ms** — 进度条更新更流畅
- 🎨 **搜索防抖统一** — LikedView/HiddenView/HistoryView 与 LocalView 一致
- 🎨 **`shouldSync` 条件优化** — rAF 为主，后端仅校准，消除进度条抖动
- 🛡️ **`scan_folder` cleanup 限定范围** — 扫描子文件夹不再误删其他文件夹歌曲

### v0.8.16 (2026-06-23)
> 🚀 基础功能深度优化 — 虚拟列表性能 + 颜色提取去重 + async 阻塞修复
- 🚀 **SongItem 移除 `isPlaying`** — 未使用 prop 导致每次 play/pause 重渲染 20-30 个列表项
- 🚀 **useAlbumColor 缓存去重** — 切歌时颜色提取从 3-4 次降为 1 次（模块级 cache + pending 去重）
- 🚀 **HiddenView `onToggleLike` 稳定化** — inline 函数破坏 memo，改为 useCallback
- 🛡️ **后端 spawn_blocking** — 缩略图生成 + 路径校验从 async 线程移至 blocking 线程池
- 🔍 **后端代码质量** — 移除不必要的 clone，补全 seek 错误日志
- 🧹 **前端清理** — useSongCover cleanup 补全，删除 useDebouncedCallback 死代码

### v0.8.15 (2026-06-23)
> 🚀 性能持续优化 — ProgressBar 60fps 消除 + 后端日志补全
- 🚀 **ProgressBar 60fps→10fps** — 与 LyricsView 同类优化，`currentTime` 改用外部 subscribe + 100ms 节流 + CSS transition
- 🔧 **Sidebar navItems memo 化** — 避免每次渲染重建数组
- 🔍 **后端 `.ok()?` 日志补全** — `scanner.rs`/`lyrics.rs`/`thumbnail.rs` 8 处静默吞错改为 `debug!` 日志
- 🔍 **`app_handle.emit` 日志补全** — `player.rs` 5 处 `let _ =` 改为 `warn!`/`debug!` 日志

### v0.8.14 (2026-06-23)
> 🚀 性能大修 — 60fps 重渲染消除 + Panic 修复
- 🛡️ **后端 Panic 修复** — `seek_song` NaN/负数校验，`flac_decoder`/`scanner` 除零保护
- 🚀 **LyricsView 60fps→几次/分钟** — `currentTime` 改用外部 subscribe，仅在歌词行变化时重渲染
- 🚀 **Store 订阅粒度** — 10+ 组件改为 selector 订阅（PlayerBar/SettingsView/themeStore 全局）
- 🐛 **`useUpdateCheck` NaN** — 版本号含非数字段时更新检测失效
- 🐛 **SettingsView key/boundary** — `key={index}` → `key={folder}`，数组越界保护
- 🔒 **后端输入校验** — `add_log` level 白名单，`add_play_history` duration 非负，`limit` 非负

### v0.8.13 (2026-06-23)
> 🚀 深度优化扫描 — 后端批量 SQL、前端 Bug 与性能
- 🚀 **后端批量 SQL** — `cleanup_nonexistent_songs` 5N→2/批，`delete_song` 5→2，`hide/unhide_songs_batch` N+1→批量 IN（利用 FK CASCADE）
- 🚀 **所有权转移** — `Vec<Song>` clone 改为 `std::mem::take`；`spawn_blocking` 包裹同步 fs
- 🐛 **`||` → `??`** — 6 个 API 模块修复 `0`/`false` 被覆盖的 Bug
- 🐛 **除零保护** — `rgbToHsl`、`ProgressBar`、`hexToRgba`
- 🔧 **`SongList.columnConfig` memo 化** — 修复虚拟列表 `React.memo` 失效
- 🔧 **`Promise.all` 并行化** — `SettingsView`/`restoreLastSong`

### v0.8.12 (2026-06-22)
> 🔧 全面代码审查与质量改进 — 安全、性能、可维护性

- 🛡️ **P0 安全修复** — `find_fallback_cover` 目录越权读取漏洞
- 🚀 **后端阻塞 I/O 异步化** — `probe_audio_file`、`get_lyrics`、批量路径校验全部使用 `spawn_blocking`
- 🔒 **数据库外键约束** — 启用 `foreign_keys(true)` + WAL 模式，保证级联删除生效
- 🐛 **前端竞态与泄漏修复** — store selector 订阅、`cancelled` flag、`AbortController`、mediaSession 清理
- 🧩 **统一 API 错误处理** — 新增 `invokeApi`，重构 6 个 API 模块
- ♿ **无障碍改进** — 15+ 按钮 `aria-label`，进度条/音量条 `role="slider"`
- 📐 **常量集中化** — 播放/音量步进、列表限制、行高、主题色归入 `APP_CONFIG`

### v0.8.11 (2026-05-28)
> 🔧 全面代码审查修复 — 性能、安全、错误处理

- 🚀 **同步 I/O 异步化** — 多个 Tauri 命令中的文件操作改为 `spawn_blocking`，避免阻塞 tokio 执行器
- 🛡️ **Tauri 权限收紧** — capabilities 仅保留核心权限，移除未使用插件权限
- 🐛 **未捕获异常处理** — 应用初始化、恢复上次歌曲增加错误处理
- 🚀 **前端渲染优化** — `LyricsView` 歌词行计算改为 `useMemo`
- 🛠️ **文档同步脚本修复** — 修正项目目录结构路径

### v0.8.10 (2026-05-28)
> 🛡️ 安全加固 + Bug 修复 — 16 项代码审查修复

- 🛡️ **4 项路径校验漏洞修复** — `remove_secondary_folder` 路径遍历 / `scan_folder` 任意目录扫描 / `add_secondary_folder` 敏感目录拦截
- 🛡️ **二级文件夹功能修复** — 重构 `is_path_in_music_folder` 恢复符号链接歌曲访问
- 🐛 **7 项 Bug 修复** — 播放历史竞态、喜欢/隐藏乐观更新、音频流故障 UI 同步、HMR 状态泄漏、useEffect 依赖数组、seek 回滚、组件卸载
- 🧹 **4 项代码清理** — 删除 `get_audio_file` 死代码、`get_setting` 白名单校验、`set_volume` 范围校验、thumbnail 目录回退

### v0.8.9 (2026-05-11)
> 🔒 安全加固 + 精细修复 — 5 项修复

- 🛡️ **封面请求安全修正** — 改用 DB 直接读取 `music_folder`，每个路径独立验证
- 🛡️ **批量隐藏安全加固** — 新增路径校验过滤越权路径
- 🐛 **元数据提取容错** — 失败时不再用 "Unknown" 覆盖已有正确数据
- 🔊 **OutputStream 恢复预热** — Sink 重建追加 SineWave 预热

### v0.8.8 (2026-05-11)
> 🔧 代码审查修复 — 9 项修复

- 🔗 **GitHub 仓库地址修正** — `jlocal` → `JMusic`
- ⏳ **启动恢复 await** — `restoreLastSong` 等待完成后再初始化事件监听器
- 🛡️ **路径验证补充** — `get_song_covers_batch`、`get_song_play_count`、`find_fallback_cover` 新增验证
- 🔀 **随机播放 hidden 分支** — `playRandomSong` 支持隐藏歌曲
- 🎯 **竞态保护** — `track_finished` 监听新增 `playOperationId` 检查

### v0.8.7 (2026-05-12)
> 🔒 后端安全审计 — 6 项安全修复

- 🛡️ 路径验证统一 — 提取 `validate_path_in_music_folder()` 辅助函数
- 🛡️ 设置白名单 — `ALLOWED_SETTING_KEYS` 防止前端篡改
- 🛡️ Batch 上限 — `MAX_BATCH_SIZE = 100` 防 DoS
- 📖 PROJECT.md — 696 行项目架构文档

### v0.8.6 (2026-05-12)
> 🔒 安全修复 + 竞态保护 + 代码优化

- 🛡️ **路径遍历防护** — `add_secondary_folder` 增加 `canonicalize()` 解析
- 🛡️ **Panic 消除** — 3 处 `.unwrap()` 改为降级处理
- 🏃 **竞态保护** — `resume()` 函数补充 `playOperationId` 检查
- 🧩 **Clock 组件提取** — 内联组件 → 模块级 `ClockIcon`

### v0.8.5 (2026-05-12)
> 🧹 代码清理与重构

- 🗑️ **死代码清理** — 删除 `SongListHeader.tsx` 和 `styles/tokens.ts`
- 📦 **组件拆分** — SongItem 提取为独立组件，SongList 从 432 行缩减到 220 行

### v0.8.4 (2026-05-12)
> 🎨 UI 重构与列对齐修复

- 📐 **Grid 布局重构** — CSS Grid 替代 flex，列宽统一计算
- 🔧 **列配置管理** — 新增 `songListColumns.ts` 统一列定义
- 🌐 **检查更新** — 基于 GitHub Release API 的版本检测
- 🌍 **项目地址** — 设置页新增 GitHub 地址展示

### v0.8.3 (2026-05-11)
> 🐛 首次播放无声 + 窗口拖拽最终修复

- 🔊 **首次播放无声** — `backendLoaded` 标记区分后端状态
- 🖱️ **窗口拖拽** — 切换为原生 macOS `titleBarStyle: "Visible"`
- 🖤 **macOS 深色标题栏** — objc2 FFI 强制 `NSAppearanceNameDarkAqua`

### v0.8.2 (2026-05-10)
> 🔥 音频引擎重写 — 修复首次播放无声音 + 窗口拖拽

- 🔊 **首次播放无声修复** — SineWave 预热 CoreAudio 管线，永久 Sink 保持全生命周期连接不断开
- 🖱️ **窗口拖拽修复** — 三层保障：`data-tauri-drag-region` + CSS `-webkit-app-region: drag` + inline 样式；移除侧边栏冲突

### v0.8.1 (2026-05-10)
> 🎨 macOS 深色标题栏 + 版本号修复 + 前后端连接优化

- 🖤 **macOS 深色标题栏** — Overlay 透明标题栏模式，标题栏区域融入深色背景
- 🖱️ **窗口拖拽修复** — 顶部区域（边栏/主内容区）支持拖拽移动窗口
- 🔗 **前后端连接优化** — `get_audio_file` 移入 `spawn_blocking` + 50MB 大小限制
- 🚀 **批量封面并发** — `get_song_covers_batch` 20 个并发处理替代串行
- 🔢 **版本号统一** — 修复 APP_CONFIG 版本号未同步问题（0.7.12 → 0.8.1）

### v0.8.0 (2026-05-10)
> 🎨 全新 Logo + 稳定性大修 — 10 项稳定性修复 + 新 Logo + 荧光绿主题

- 🎨 **全新 Logo** — 替换为更简洁现代的新 Logo 设计
- 🟢 **荧光绿主题** — 新增荧光绿 (`#39FF14`) 主题色
- 🛡️ **OutputStream 恢复** — 音频设备失效后自动重试重建，无需重启应用
- ⚡ **阻塞 IO 隔离** — 扫描器/元数据提取移入 `spawn_blocking`，大库扫描不再卡 UI
- 🎯 **竞态防护** — 播放操作引入序列号机制，快速切歌不再状态混乱
- 🎚️ **播放完成检测** — 改用 `sink.empty()` 替代时间估算，切歌更精准
- 🔀 **Shuffle 重构** — Fisher-Yates 预洗牌替代运行时随机选取，保证不重复
- 🗄️ **数据库优化** — `cleanup_nonexistent_songs` 分批事务 + 只查 path 字段
- 🔇 **解码容错** — flac_decoder 连续错误限制 + 日志记录，损坏文件不再静默跳过
- 🧹 **HMR 兼容** — playerStore 增加 `destroy()` 方法，React 严格模式/HMR 不再残留
- 🖼️ **截图更新** — 7 张新版界面截图替换旧截图
- 📘 **README 增强** — 新增「交互操作」章节，文档包含完整界面截图

### v0.7.12 + patch (2026-05-10)
> 🔥 代码审查修复版本 — 修复 15 个问题（3 严重 + 6 重要 + 6 代码质量）+ 7 个发布后修复

**v0.7.12（原始版本）**
- 🐛 **SongListHeader 表头可见** — 移除 `hidden` 类，列标签正常显示
- 🐛 **播放历史修复** — `finalizePlayHistory` 正确 await，切歌不再丢失历史
- 🛡️ **CSP 安全策略** — 从 null 改为限制性安全策略
- 🎨 **专辑色提取** — colorthief Median Cut 算法替代单像素采样
- ⚡ **批量封面请求** — `useSongCovers` 使用单次 RPC 替代 N 次顺序请求
- 📦 **类型去重** — `ViewType`/`PlayMode` 统一在 `types.ts` 定义
- ⚙️ **配置去重** — `PLAYER_CONFIG` 合并到 `APP_CONFIG`，`progressInterval` 值不一致修复
- 🪟 **窗口可调整大小** — 最小 900×600，不再固定 1200×750
- 🔧 **Rust 路径验证去重** — `settings.rs` 中重复函数删除
- 🧹 **清理未使用依赖** — 前端 `clsx`/`tailwind-merge`，Rust `config`/`regex`
- 🔧 **类型转换 hack 修复** — `SortableItem` 接口添加 `path` 字段
- 🔁 **HistoryView 引用稳定** — `loadPlayHistory` 用 `useCallback` 包装
- ⏱️ **音量防抖** — 100ms 防抖减少后端频繁调用
- 🚀 **getLikedSongs SQL JOIN** — 后端 JOIN 查询替代客户端过滤
- 🗑️ **批量取消喜欢** — `clear_liked_songs` RPC 取消循环逐个操作

**v0.7.12-patch（发布后修复）**
- 🐛 **Windows 构建** — `lto = true` → `lto = "thin"` 修复 MSVC 链接器兼容性
- 🐛 **播放器 sink 生命周期** — `sink.take()` 现在正确停止 sink 并清理状态
- 🐛 **`get_song_play_count` 类型修复** — `fetch_optional` + `?` 替代错误的 `unwrap_or(0)`
- 🎚️ **ProgressBar 闭包陈旧** — `displayTimeRef` 保持最新值供 `handleMouseUp` 使用
- 🔇 **`scan_folder` 错误处理** — 显式 `match` 替代静默的 `unwrap_or((0,0))`
- ⚡ **播放器 CPU 占用** — `recv_timeout(50ms)` → `100ms` 降低空闲 CPU
- 📝 **阻塞 IO 注释** — `get_duration_from_symphonia` 同步文件 I/O 添加重构提示

### v0.7.11
> 🔧 CI 构建修复 + BUGS.md 归档 — 21 个 CODEX 精简为汇总表

- 🔧 **CI 修复** — `npm install --legacy-peer-deps` 解决 GitHub Actions 中 peer dependency 冲突
- 📝 **BUGS.md 归档** — 21 个已修复 CODEX 从详细描述压缩为紧凑汇总表，完整记录移至 BUGS_HISTORY.md

### v0.7.10
> 🎯 CODEX 审查终局 — 全部 P1 缺陷清零，3 轮审查完成

- 🎯 **同步格式探测** — `probe_audio_file()` 入队前验证 Symphonia/Rodio 可解码
- 📁 **启动持久化** — 首次启动自动扫描写入 `music_folder` 到 DB
- 🛡️ **歌词路径保护** — 配置缺失/越权返回明确错误
- 🖼️ **封面缓存保护** — `upsert_songs` 保留已有封面

### v0.7.9
> ⚡ 性能与代码质量优化 — Rust 和 React 共 9 项改进

- 🔧 **日志级别修正** — player.rs 7 处错误场景 `info!` → `warn!`/`error!`
- 🔇 **扫描日志降噪** — 每首歌扫描日志降为 `debug!`
- 📦 **Vec 容量预分配** — 扫描器 Vector `with_capacity` 减少重分配
- ⚛️ **useCallback memo 化** — App.tsx 视图切换函数避免 Sidebar 重渲染
- 🧹 **内联箭头清理** — LocalView/LikedView 移除不必要的包裹
- 🏪 **useShallow selector** — 5 组件优化避免连锁重渲染
- 💾 **排序状态持久化** — sessionStorage 保存排序偏好，切换视图不丢失
- 🎵 **DSD 播放支持** — 从不可播放列表移除（Symphonia 已原生支持）
- 🧪 **142 测试/11 文件** — 全通过，cargo check + tsc 零错误

### v0.7.8
> 🎨 主题系统重构 + 6 项大规模重构替换，净减少约 216 行代码

- 🎨 **主题色全面同步** - 所有播放按钮、徽章、边框、筛选标签跟随主题色变化
- ♻️ **Toast → sonner** - 删除 3 个文件 (-115行)，替换为业界标准
- 🎨 **颜色 → colorthief** - Median Cut 色彩量化算法替代单像素采样
- 🎹 **快捷键 → react-hotkeys-hook** - 支持 Scope 隔离，删除死代码
- 🛠️ **防抖 → es-toolkit** - 比 lodash 快 2 倍，treeshaken ~3kB
- 🔤 **编码 → chardetng** - Firefox 同款编码检测，自动识别中日韩编码
- 🔗 **Rust 常量统一** - SYMPHONIA_EXTENSIONS 3 个文件共享
- ▶️ **我喜欢·播放全部** - 一键播放我喜欢歌单
- 🎯 **独立播放队列** - 各视图独立队列互不干扰
- 🧪 **142 项测试，11 个文件** - 全部通过

### v0.7.7
> 🐛 大规模 Bug 修复版本 — 修复 19 个问题，净减 190 行代码

- 🐛 播放进度平滑：消除双路进度更新竞争导致的视觉回跳
- ✨ 音频格式扩展：新增 AIFF/Opus/CAF 格式支持，统一前后端常量定义
- 🐛 Shuffle 队列修复：`removeFromQueue` 改为按 `path` 查找，避免删除错误歌曲
- 🐛 错误处理增强：消除空 catch 块，19 处 console.error 统一为 toast 通知
- 🐛 内存泄漏修复：timeout 管理改为单例模式，组件卸载时正确清理
- 🔧 代码质量：消除 305 行死代码/重复逻辑，冗余 WithContext 方法清理
- 🔧 命名规范：`SymphoniaFlacDecoder` → `SymphoniaDecoder`
- 🔧 Rust 优化：播放线程忙等 → `recv_timeout` 阻塞等待，`unwrap()` → `if let`
- 🔧 字段名统一：`LyricSource.source` → `type`

### v0.7.6 (仅供测试)
> ⚠️ 仅用于测试上传到 GitHub 的流程，暂不收集反馈

- ✨ DSF/DFF/DSD 格式支持：使用 Symphonia 解码器播放和获取时长
- 🔧 扫描优化：自动清理已删除的歌曲
- 🐛 主文件夹/副文件夹管理修复
- 🎨 颜色过渡时间调整为 0.7 秒
- 🐛 修复数据库只读问题

### v0.7.0
- ✨ 动态背景色：根据专辑封面提取主题色
- ✨ 多文件夹支持：主文件夹 + 副文件夹
- 🎨 流畅过渡动画
- 🐛 修复播放器核心问题

### v0.6.5
- ✨ 新增歌词显示功能
- 📝 支持 LRC 歌词文件解析
- 🎵 支持内嵌歌词提取

### v0.6.4
- ✨ 新增歌词界面
- 🔧 优化隐藏/喜欢逻辑
- 🎨 改进侧边栏和播放栏 UI

### v0.6.0
- 🎨 全新界面设计
- ❤️ 支持歌曲喜欢/隐藏功能
- 📊 支持多种排序方式

### v0.5.0
- 🔊 重构播放器核心（Actor 模式）
- 📋 添加播放列表功能
- 🔁 支持循环播放模式

### v0.4.0
- 🎵 使用 rodio 音频库
- 🔊 添加音量控制
- 🔀 支持播放模式切换

### v0.3.0
- 🚀 开始迁移到 Tauri + Rust
- 🗄️ 引入 SQLite 数据库
- 🔍 基础元数据提取

### v0.2.0
- ❤️ 添加喜欢功能
- 📋 添加播放列表
- 🎵 基础元数据提取

### v0.1.0
- 🎵 基础音乐播放
- 📂 本地文件扫描
- ⚠️ 基于 Electron（后迁移到 Tauri）

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

请查看 [CONTRIBUTING.md](CONTRIBUTING.md) 了解详情。

## 📄 License

[MIT License](LICENSE)

---

*Made with ❤️ using Tauri + React*
