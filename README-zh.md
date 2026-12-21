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

> 💡 主要在 macOS Apple Silicon 平台开发测试，同时支持 Windows 10/11（原生标题栏、SMTC 媒体控制、单实例锁、NSIS 安装包配置）；不支持 Linux。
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
- Node.js 18+
- Rust 1.70+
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

# 构建
npm run tauri:build
```

### 常用命令

```bash
npm run dev          # 前端开发
npm run typecheck    # 类型检查
npm test            # 运行测试
npm run lint        # 代码检查
```

> 维护者发版流程（版本号、tag、GitHub Release）见 [CONTRIBUTING.md](CONTRIBUTING.md#-版本发布维护者)。

## 📝 版本历史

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
- 📈 **验证** — 前端 64 文件 574 项测试通过、`npm run check` 全绿；v1.0.2 重新构建桌面 app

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

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

请查看 [CONTRIBUTING.md](CONTRIBUTING.md) 了解详情。

## 📄 License

[MIT License](LICENSE)

---

*Made with ❤️ using Tauri + React*
