# Changelog

All notable changes to JlocalMusic will be documented in this file.

## v1.0.2 (2026-12-21)

> 测试版 1.0.2：汇总 1.0.1 之后的新增联动、mini / 歌词动效、切歌防闪与设置取色修复，并重新构建 macOS 桌面 app

### ✨ 相对 v1.0.1 的主要新增与修复

- **专辑 / 歌手 / 歌单联动**：专辑详情中的歌手名可点击跳转对应歌手详情（多位歌手分别可点）；歌单详情页的专辑封面可点击直接播放整张歌单（与「播放全部」一致）
- **「播放全部」随机起点**：专辑、歌手、歌单、我喜欢的「播放全部」以及专辑 / 歌手 / 歌单详情封面点击都改为从当前排序里随机选一首作为起点，队列仍按当前排序包含完整曲库，不再固定从第一首开始
- **修复专辑页滚动后封面消失**：全局封面 LRU 缓存淘汰条目时，已挂载的专辑 / 歌单 / 歌手卡片会继续保留已加载的封面（`useSongCover` / `useArtistAvatar` 为当前挂载实例保留同 path 的最近封面），不会再因为遍历大量专辑后被淘汰而掉回占位图、必须重新点开才显示
- **mini 模式切换丝滑化**：`useMiniWindow` 提供 `miniReady / normalReady`，进入 mini 等窗口缩成正方形后再挂载迷你界面（预热 chunk、并行窗口 IPC），消除先闪超大专辑图再卡一下切 mini 的问题；退出 mini 等窗口恢复后再播 560ms 弹簧惯性入场动画，过渡帧保持不透明底色并加 900ms 动画兜底
- **歌词切歌防闪与颜色过渡**：新歌封面 / 取色加载中保留上一张封面与旧专辑色；`useSmoothedColor` 520ms 逐帧插值底色，三套歌词（样式1 / 2 / 3）的玻璃底色、强调色、渐变与光晕平滑过渡；`CrossfadeImage` 让新旧封面 460ms 淡入衔接，不再硬切或闪空白
- **修复「回到当前播放」按钮错位**：去掉覆盖 `absolute` 定位的 `m3-state` 类，按钮稳定悬浮在歌词区右下角，不再掉进文档流被 `overflow-hidden` 裁切或盖住
- **设置页自定义主题色配色盘**：移除会唤起窗口左下角系统取色面板的原生 `<input type="color">`，改为点击自定义色块后在按钮旁弹出 24 色内置色板 + 十六进制输入（支持 3 / 6 位），点外部 / Esc / 滚动自动关闭
- **侧栏空白区悬停提示（1.0.2 追加）**：鼠标停留在侧栏导航与底部按钮之间的空白区域时，右侧显示「右键切换菜单栏状态」提示（收起为圆球图标栏与展开状态都生效）；`Tooltip` 新增 `side="right"` 定位
- **底栏左下角恢复分区互动（1.0.2 追加）**：专辑封面与右侧歌曲信息拆为两个独立按钮；封面恢复 `.pb-btn` 的缩放回弹、点击脉冲环与 hover 遮罩，右侧标题 / 歌手 / 当前歌词作为独立区域点击进入歌词
- **表面色统一参考底边栏深度（1.0.2 追加）**：新增 `usePlayerBarSurface / usePlayerBarSurfaceVars`，读取 `colors.playerBar` 并平滑过渡；“添加到歌单”浮层、正在播放按钮、顶部与专辑 / 歌单详情搜索框、基础歌词右键字号浮层统一参考底栏专辑色的深度
- **右键菜单跟随底边栏专辑色（1.0.2 追加）**：歌曲 / 歌单 / 歌手右键菜单复用 `usePlayerBarSurfaceVars`，把菜单表面变量局部覆盖为与底边栏同源的 `colors.playerBar` 深度色并平滑过渡，切歌时与底栏同步渐变；无专辑色时回到底栏默认表面色
- **歌词右键菜单平面化（1.0.2 追加）**：字号与偏移浮层移除 `.lg-glass` 玻璃 / 模糊 / 渐变，改为不透明纯色平面面板 + 细描边，底色跟随底栏同源专辑色（约 520ms 过渡）
- **沉浸歌词样式与过渡追加优化（1.0.2 追加）**：样式2 重做为平面海报风格（移除玻璃 / 液态 / 模糊材质，保留专辑色渐变底与纯色几何色块，当前歌词随行号轮换内嵌展示字体的字号 / 缩进 / 倾角并叠加斜切色板与描边回声）；样式2 / 样式3 当前歌词上移到歌词视口约 30% 高度；三套样式切歌颜色过渡改为 1050ms 缓入缓出插值并移除叠加的 CSS 颜色过渡；两套展示字体以 SIL OFL 1.1 woff2 随应用打包（`src/assets/fonts/`），跨电脑观感一致
- **底栏专辑封面与侧栏对齐（1.0.2 追加）**：`PlayerBar` 读取侧栏收起状态动态调整左侧内边距——收起为 68px 图标栏时封面在栏内水平居中（与图标列中心 34px 重合），展开时左缘对齐侧栏 Logo / 导航内容（20px）
- **日志页「清空」按钮修复（1.0.2 追加）**：`buttonDangerClass` 改为与次要按钮一致的横向 flex + 不换行 + 不收缩盒模型（h-10 / gap-2 / whitespace-nowrap），日志页操作按钮组允许整按钮换行，修复窄宽度下图标与「清空」文字上下堆叠
- **侧栏空白区悬停提示修复（1.0.2 追加）**：侧栏导航与底部操作区之间的空白区域改用 `flex-1 + self-stretch` 吃满整块高度（不再依赖百分比高度），展开与收起两种状态下鼠标停留在空白处都能稳定显示「右键切换菜单栏状态」提示并支持右键切换
- **文件级右键与属性（1.0.2 追加）**：歌曲右键新增「在访达中显示 / 在资源管理器中显示」「歌曲属性」（格式、码率、采样率、声道、位深、大小、修改时间等，后端 `get_song_file_info` 读取）、复制歌名 - 歌手、复制文件路径；属性弹窗支持直接定位文件与复制路径
- **拖放导入与内部拖拽（1.0.2 追加）**：拖入窗口的音频 / 文件夹走 Tauri 原生 drag-drop 导入（带全屏松手提示）；不在主目录的歌曲会自动将所在文件夹添加为副文件夹后扫描；列表行可拖动歌曲到侧栏「歌单」→ 选择「我喜欢」或任一歌单、底部队列按钮（追加队列）或队列面板（顶部「下一首播放」/ 列表末尾）
- **歌单增强（1.0.2 追加）**：歌单详情支持拖拽歌曲调整顺序（搜索 / 排序状态自动禁用）；右键歌单卡片支持复制歌单、导出为 M3U；歌单页新增 M3U / M3U8 导入按钮（按路径 / 文件名匹配曲库，反馈匹配数量）；移除单曲 / 批量移除支持 5 秒内撤销并恢复原顺序
- **撤销与队列增强（1.0.2 追加）**：隐藏 / 批量隐藏歌曲支持撤销；队列清空改为确认后 5 秒内可撤销（恢复队列与当前歌曲播放态）；队列头部「更多」新增清空接下来 / 仅保留当前播放（均可撤销）；队列面板新增筛选搜索框
- **键盘与播放入口（1.0.2 追加）**：歌曲列表聚焦后支持 ↑/↓/Home/End/PageUp/PageDown 移动活动行、Shift 扩选、Enter 播放、Cmd/Ctrl+A 全选、Shift+F10 / 菜单键打开右键菜单；列表聚焦时全局 ↑/↓ 音量热键让路；专辑 / 歌手 / 歌单 / 我喜欢的「播放全部」改为分体按钮：主点击随机起点播放，Shift+点击或下拉菜单「从头按顺序播放」
- **搜索与全局面板（1.0.2 追加）**：顶部与详情搜索框支持一键清空 ×；搜索框聚焦且为空时展示最近搜索（localStorage 持久化，去重、最多 8 条，可单条删除 / 清空）；新增 Cmd/Ctrl+K 全局搜索面板，支持拼音 / 首字母搜索歌曲、专辑、歌手、歌单，↑↓ 选择、回车播放或跳转，隐藏歌曲不出现在结果中
- **导航与热键扩展（1.0.2 追加）**：侧栏底部新增可见的「收起侧栏 / 展开侧栏」按钮（保留空白区悬停提示与右键切换）；新增 Cmd/Ctrl+, 设置、Cmd/Ctrl+L 歌词、Cmd/Ctrl+Shift+M mini、Ctrl+1–6 切换前六个视图、Alt+←/→ 与鼠标侧键返回 / 前进（详情页优先关闭详情），并维护视图返回历史；快捷键帮助同步更新
- **版本记录清理（1.0.2 追加）**：清理 1.0.0 之前的开发迭代与临时文档，仅保留 v1.0.0 及之后版本记录；应用内版本历史、CHANGELOG、README 与本地开发文档同步整理
- **Windows 图标圆角（1.0.2 追加）**：`src-tauri/icons/icon.ico` 各尺寸统一加约 22% 圆角与透明边角（Windows 窗口 / 任务栏 / 安装包图标），macOS `icon.icns` 保持不变
- **版本号**：package.json / tauri.conf.json / Cargo.toml / Cargo.lock / package-lock.json / src/config 统一升至 1.0.2
- **验证与交付**：前端 `npm run check` 全绿、64 文件 574 项前端测试 + 211 项 Rust 测试通过（Rust 另有 1 项 ignored）；本轮执行 Tauri release 构建并覆盖导出桌面 `JlocalMusic.app`（ad-hoc 签名，不生成 dmg）

## v1.0.1 (2026-12-21)

> 迭代 1.0.1：歌手头像右键更换专辑封面 + 底栏左下整块区域进入歌词页 + 全屏切 mini / 歌词浮层配色 / 长期稳定性修复

### 🖼️ 歌手头像自定义封面

- **歌手右键菜单**：歌手卡片与歌手详情头像支持右键，弹出 `ArtistContextMenu`（`role="menu"`，菜单项「更换歌手头像封面…」），点击打开 `ArtistCoverDialog` / `ArtistCoverPicker`
- **按专辑选择封面**：选择弹窗把该歌手名下的歌曲按专辑归并（同一专辑多首歌只显示一个候选项），展示专辑封面、专辑名与歌曲数；当前使用的自定义封面带选中态，底部支持「恢复默认头像」
- **持久化与回退**：新增迁移 `20240101000024_create_artist_covers.sql` 创建 `artist_covers(artist_key PRIMARY KEY, song_path REFERENCES songs(path) ON DELETE CASCADE)`；`database.rs` 新增 `get_artist_covers` / `set_artist_cover`（artist_key 去首尾空格并小写、校验空值、校验歌曲存在、`None` 恢复默认），歌曲删除时级联清理；Tauri 命令 `get_artist_covers` / `set_artist_cover` 已注册；前端 `libraryStore` 维护 `artistCovers`（乐观更新，失败只回滚本次歌手键，拉取失败静默保留），启动 / 刷新 / 扫描后同步
- **头像显示优先级**：设置自定义封面后，歌手卡片与歌手详情头像（封面按钮）统一使用所选歌曲的 xlarge 专辑封面并跳过在线歌手图；映射的歌曲已不在该歌手曲库内（如已删除）时自动回退在线歌手图 → 默认专辑封面

### 🖱️ 底栏左下整块进入歌词页

- 底栏左下角（封面 + 歌名 + 歌手 + 当前歌词行）重写为单一 `<button data-no-drag aria-label="打开歌词">`，点击封面、标题、歌手或歌词任意位置都会进入歌词页；保留封面悬停放大镜遮罩与 Tooltip，内部不再嵌套按钮

### 🪟 体验与稳定性修复

- **全屏 / 最大化进入 mini 自动退出全屏**：Rust 新增 `window_health::prepare_mini_window`，进入 mini 前退出系统全屏 / 最大化并等待窗口 frame 稳定；`useMiniWindow` 在异步等待后补 `cancelled` 检查，避免已取消的切换再改窗口
- **歌词右键浮层随专辑配色**：字号 / 偏移浮层改为 `.lg-glass` + `flatPalette.dock` 专辑色玻璃，与底栏风格统一
- **长期稳定性加固**：无音频设备时静默启动、播放失败重置后端并在首次播放 / 失败后懒重连；运行日志 5MB 轮转（先关句柄再 rename）；更新检查 12s 超时；在线歌手头像缓存上限 200（LRU 淘汰）
### 🧊 液态玻璃原生质感、封面点击动画与侧栏丝滑切换（1.0.1 追加）

- **液态玻璃更接近原生**：三套歌词界面去掉厚白色渐变底与整圈彩虹棱边，改为高通透清玻璃（`blur(38px) saturate(200%) brightness(1.06)`）+ 清晰的左上镜面高光弧 / 右下回光 + 细边与柔和内外阴影；光斑、水滴、焦散、彩带、噪点透明度整体压低，歌词面板 / 歌曲信息卡 / 底栏 / 专辑滑块的内联渐变全部换成低透明度专辑色 + 细白渐变；右键字号浮层改用更通透的专辑 dock 色玻璃（alpha 0.74）；液态特效版只在边角保留一点棱彩色散
- **专辑封面点击播放 / 暂停动画**：三套歌词共用 `lg-cover-pop-play` / `lg-cover-pop-pause` 弹性关键帧；暂停时封面缩到 `scale(0.82)`、倾斜 `-2.2°` 并 `saturate(0.68) brightness(0.8)`，恢复播放带回弹；样式 1 黑胶同步停下，样式 2 / 3 不再只做 0.94 的微缩放
- **风格切换提示精简**：放大歌词右上角三个圆点的悬停提示改为「样式1 / 样式2 / 样式3」（无障碍 `aria-label` 保持不变）
- **侧栏切换丝滑化**：App 在首屏空闲 700ms 后预热全部懒加载视图 / 弹层 chunk，Sidebar 悬停 / 聚焦导航项时即时预加载对应 chunk；视图切换使用 React `useTransition`，新 chunk 未就绪时保留旧界面并轻微压暗（`.view-shell-pending`），加载完按导航方向从右 / 左滑入 + 轻缩放 + 淡入（`.view-enter-right` / `.view-enter-left`），尊重 reduce-motion
- **侧栏右键收起为圆球图标栏**：`uiStore` 新增持久化的 `sidebarCollapsed`；在侧栏任意位置右键即可在 192px 完整栏 ↔ 68px 仅 Logo + 图标窄栏之间切换；收起后文字 / 版本号通过 `max-width + opacity` 淡出，导航、快捷键、设置按钮变为 44px 圆球并保留悬停 Tooltip，宽窄过渡使用 `cubic-bezier(0.22, 1, 0.36, 1)`
- **测试与验证**：新增 `Sidebar` 右键收起 / 预加载 2 项、`LyricsView` 封面动画 / 样式提示 1 项、`uiStore` 侧栏切换 1 项；全量前端 53 文件 532 项测试通过，`npm run check` 全绿；Rust 208 passed / 1 ignored，`cargo fmt --check` 通过；本版本按约定只更新代码与版本号，未执行 Tauri 构建 / 导出桌面 app（等待明确口令）


### 🔗 专辑 / 歌手 / 歌单联动与 mini 切换丝滑化（1.0.1 追加）

- **专辑详情歌手可点击**：`AlbumsView` 的专辑详情副标题按 `parseArtists` 拆出每位歌手，渲染为独立可点按钮（悬停变白 + 下划线），点击直接切到对应歌手的详情页；多位歌手用「/」分隔，各自可点；歌手详情本身仍为静态副标题
- **歌单详情封面点击播放全部**：`PlaylistsView` 歌单详情的专辑封面改为可点按钮（Tooltip「点击封面播放全部歌曲」+ 悬停缩放与主题色播放蒙层），点击调用与「播放全部」相同的 `handlePlayAll`（随机挑一首为起点播放整张歌单）；加载中或空歌单禁用
- **进入 mini 不再先闪超大专辑图**：`useMiniWindow` 改为返回 `{ miniReady, normalReady }`，`setResizable / setMinSize` 并行下发，`setSize` 真正生效后才把 `mini-mode` 与 `miniReady` 置真；App 的 mini 层只在 `miniReady` 后挂载，正常层只在 `normalReady` 后挂载，进入前预热 `MiniPlayerView` 懒加载 chunk，消除点击 Logo 后卡一下才切 mini 的现象；过渡帧根节点保持不透明主题底色，不提前透出桌面
- **退出 mini 回归更自然**：等原生窗口恢复到记录尺寸后再渲染正常界面并播放入场动画，不再与窗口 resize 叠帧；`normal-mode-enter` 改为 560ms、从 `scale(0.84)` 展开的弹簧曲线（`linear()` 逐帧惯性过冲 + `cubic-bezier` 回退），mini 进场 460ms 弹性吸附、退场 160ms 加速缩小；`finishNormalEnter` 增加 900ms 兜底定时器防动画跳过卡态，全部动画尊重 `prefers-reduced-motion`
- **测试**：`AlbumsView` 新增「专辑详情点击歌手名跳转歌手详情」1 项，`PlaylistsView` 新增「点击封面播放全部」1 项，`useMiniWindow` 新增 `miniReady / normalReady` 延迟就绪 1 项；全量前端 53 文件 535 项测试通过、`npm run check` 全绿；本轮未执行 Tauri 构建 / 导出桌面 app（等待明确口令）


### 🎨 歌词切歌防闪与颜色平滑过渡（1.0.1 追加）

- **切歌不再闪空白 / 闪回默认黑**：`LyricsView` 在切到未缓存歌曲时保留上一张封面（只有当前歌曲确认无封面且加载完成后才清空回占位图）；`coverStore` 新增 `colorsPath` 标记取色是否已对应当前歌曲，新歌取色完成前颜色保持旧值，不再先重置为 `#181818`
- **三套歌词颜色平滑过渡**：新增 `useSmoothedColor`，切歌取到新专辑色后 520ms 内按 easeOutCubic 逐帧插值基础底色，三套歌词（样式1 原版 / 样式2 Win / 样式3 液态特效）的液态玻璃底色、强调色、渐变、光晕、边框与歌词高亮都随派生值连续渐变；尊重 `prefers-reduced-motion`（直接切色）
- **封面新旧淡入过渡**：新增 `CrossfadeImage` 组件与 `.crossfade-image-enter` 动画，切歌换封面时旧图留在底层、新图 460ms 淡入后移除旧层，覆盖原版模糊背景 / 大封面 / 小封面、Win 与 FX 模糊背景 / 大封面 / 底部小封面及普通歌词页大封面，不再硬切；旧层标记 `aria-hidden`
- **测试与验证**：新增 `useSmoothedColor.test.ts` 3 项、`CrossfadeImage.test.tsx` 1 项，`LyricsView.test.tsx` 新增封面加载中保留旧图 1 项（颜色过渡测试改为等待动画到位）；全量前端 55 文件 540 项测试通过、`npm run check` 全绿；未执行 Tauri 构建 / 导出


### 🎯 修复滚动歌词时「回到当前播放」按钮错位与被裁切（1.0.1 追加）

- **根因**：按钮同时带 Tailwind `absolute` 与 `.m3-state`，而 `index.css` 在 `@tailwind utilities` 之后定义 `.m3-state { position: relative }`，同权重后者覆盖 `absolute`，按钮退回文档流并叠在 `h-full` 歌词视口下方，再被容器 `overflow-hidden` 裁掉大半、只露出顶部一角
- **修复**：移除该按钮的 `m3-state`（避免定位被覆盖，同时不与 Framer Motion 的 transform 入场动画争用 transition），改用 `whileHover / whileTap` + `hover:brightness` + `focus-visible` 环；补 `type="button"`、`data-no-drag`、`whitespace-nowrap`；保持 `absolute z-30` 与正常版 `right-28 bottom-6` 对齐字号控制组左侧
- **测试**：`LyricsView.test.tsx` 新增 1 项（滚轮触发按钮后校验 absolute / z-30 / 无 m3-state / 直接挂在滚动容器下 / 点击后消失）；全量前端 55 文件 541 项测试通过、`npm run check` 全绿；未执行 Tauri 构建 / 导出


### 🎨 设置页自定义主题色改用按钮旁配色盘（1.0.1 追加）

- **问题**：自定义色块使用隐藏的 `<input type="color">`，在 macOS WebView 下唤起的是系统原生 NSColorPanel，默认出现在主界面左下角，离设置页色块很远
- **修复**：移除原生 color input，改为点击自定义色块后在按钮正下方居中弹出内置配色盘（`fixed` portal 挂 body，宽 264px；底部空间不足自动翻到按钮正上方，左右夹在视口内）；点外部 / Esc / 页面滚动或窗口缩放自动关闭，Esc 不会误关设置页
- **配色盘内容**：24 个备选色块（6×4，紫 / 粉 / 红 / 橙 / 黄 / 绿 / 青 / 蓝 / 灰等，当前色带白环与勾选）、实时当前色值与十六进制输入框（支持 3 / 6 位 hex，非法值禁用「应用」）；点击色块或应用后立即写入 `customColor` 并保持 custom 主题
- **测试**：`SettingsView.test.tsx` 更新自定义主题色 2 项（不再存在 type=color 输入；验证浮层按按钮 rect 定位在按钮正下方、备选色块、hex 应用、非法值禁用、Esc 与点击外部关闭）；全量前端 55 文件 541 项测试通过、`npm run check` 全绿；未执行 Tauri 构建 / 导出

## v1.0.0 (2026-12-21)

> 正式版 1.0.0：三套放大歌词细节修复（播放键提亮 / 当前行边框防裁切 / 小封面返回普通歌词页 / 去掉下一首播放）+ 添加到歌单浮层平面化并显示歌单封面 + 歌单卡片右键选歌切换封面。

### 🎤 放大歌词视觉与交互修复

- **三套歌词播放条提亮**：原版与 Win 版 / 液态特效的播放主按钮在专辑强调色基础上再提亮一档（`lighten(0.26) + saturate(0.12)`），叠加白色顶部高光渐变、`border-white/70` 与更亮的专辑色外发光；上一首 / 下一首图标从 `text-white/60~65` 提到 `text-white/85`，悬停背景提到 `white/20`；底部 dock 底色提高（原版 `rgba(255,255,255,0.12)`、Win / FX `dockGlass` alpha 0.24 → 0.34），歌曲进度条同步使用提亮后的播放色
- **原版 / Win 版当前歌词边框不再被裁切**：原版沉浸歌词行左右内边距从 `px-2` 放宽到 `px-7`，当前行玻璃胶囊 `scale(1.06)` 放大后仍有足够余量，长歌词 / 大字号换行都不会把圆角边框裁掉；Win 版当前行从 `px-2 py-4` 改为 `px-6 py-5`，`.lg-current-slab` 玻璃托片左右 −16px / 上下 −10px 的外扩完全落在歌词行内边距里
- **点击左下角专辑小图返回普通歌词页**：原版底部播放条与 Win / FX 底部播放条左侧的小封面改为可点击 `<button>`（`data-no-drag` + `aria-label="退出全屏歌词，返回普通歌词页"` + 悬停白色边框高亮），点击直接调用退出沉浸（与 Esc / 退出按钮一致）；左侧大封面点击仍为播放 / 暂停
- **移除「下一首播放」快捷按钮**：放大歌词信息卡的快捷操作只保留喜欢 / 隐藏 / 加入歌单；清理 `ListStart`、`usePlayQueueStore`、`toast` 等不再使用的引用

### 🎵 添加到歌单与歌单封面

- **添加到歌单浮层平面化并自动显示歌单封面**：`AddToPlaylistPanel` 中「我喜欢」与歌单行的图块去掉渐变 / 描边，改为扁平 `surface-3` 圆角小方块；歌单行新增 `PlaylistRowCover`，通过 `useSongCover(playlist.cover_path, 'small')` 自动显示与歌单页一致的专辑封面（有自定义封面时同样跟随），无封面时退回扁平列表图标
- **歌单封面持久化**：新增迁移 `src-tauri/migrations/20240101000023_add_playlist_cover.sql` 为 `playlists` 增加 `cover_song_path`；`get_playlists` 改为 `COALESCE` 自定义封面（仍在该歌单时）→ position 最小首曲；新增 `database.rs::set_playlist_cover`（校验歌单存在、歌曲属于该歌单，`None` 恢复默认封面），移除歌曲时若正好移除封面曲目会清空 `cover_song_path`，重新加入不会恢复旧封面；新增 Tauri 命令 `set_playlist_cover`（已注册 `main.rs`）与前端 `api.setPlaylistCover` / `playlistStore.setPlaylistCover`
- **歌单卡片右键菜单与选歌弹窗**：新增 `src/components/PlaylistContextMenu.tsx`（切换歌单封面… / 重命名歌单 / 删除歌单，夹到视口内、Esc 分层关闭）；歌单网格卡片绑定 `onContextMenu`；`playlistDialogStore` 新增 `cover` 弹窗类型，`PlaylistDialogs` 渲染 `PlaylistCoverPicker`：加载歌单曲目，每行显示歌曲专辑封面 + 标题 + 歌手，当前封面带主题色勾选，点击即切换并 toast，底部支持「恢复默认封面」
- **版本号**：`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src/config/index.ts` 与文档 / 设置页版本历史统一更新至 `1.0.0`
- **测试与验证**：前端 52 文件 511 项测试通过（新增歌词小封面退出 / 边框内边距断言、添加到歌单封面显示、右键切换歌单封面与恢复默认、Rust 自定义封面校验 / 回退清理测试）；`npm run check`（tsc / eslint / prettier）全绿；Rust 205 passed / 1 ignored、`cargo fmt --check` 通过；本版本按要求只更新代码与版本号，未执行 Tauri 构建 / 导出桌面 app（等待明确口令）
