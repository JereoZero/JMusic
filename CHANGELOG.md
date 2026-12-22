# Changelog

All notable changes to JlocalMusic will be documented in this file.

## v1.4.1 (2026-12-22)

> 侧栏 Logo 与导航图标改居中；播放三角改白色；歌词 3 切歌减负、歌词 4 叠字重做；背景拆成 3 档渐变 + 4 档封面（旧档位自动迁移）；渐变主题按钮提亮；macOS 系统全屏双击顶栏可退出（Windows 暂缓）

### ✨ 优化

- **侧栏居中对齐**：`Sidebar.tsx` 展开态 `NavItem` 改为 `gap-5 pl-4 pr-4` 并移除图标位移，图标中心与 48px Logo 中心同为 44px，文字起点保持 80px；收起态不变
- **播放键白色**：主界面 `PlaybackControls.tsx`、歌词样式 2 `LyricsFlatImmersive.tsx` 与样式 2/3 `LyricsWindowsImmersive.tsx` 播放 / 暂停三角统一 `#ffffff`
- **歌词样式 3 切歌减负**：`LyricsWindowsImmersive.tsx` 样式 3 不再渲染全屏 136% 模糊封面、`lg-caustic` 与 `lg-ribbon`，改为两团无滤镜 `.lg-fx-glow`，root 背景简化为单 radial + 单 linear；`index.css` 关闭 `flat-fx` 下 `.lg-blob` / `.lg-droplet` 的 backdrop-filter，玻璃卡片 blur 降到 18px / 14px
- **歌词样式 4 叠字**：白字只保留「主题色偏移 + 近黑带主题色调偏移」两层，移除第三层黑软阴影；`shadowColor` 饱和度 66–86、亮度 42，`shadowDeep` 饱和度 18–42、亮度 7
- **背景设置 3+4 档**：`mainBackground.ts` 改为 `gradient-1..3`（新渐变 1：darkMix 76 / 暗部终点 64% / accent 0-2-6 / glow 0；渐变 2 沿用原渐变 1；渐变 3 沿用原渐变 3）与 `blur-1..4`（封面 1/2 沿用原封面 4/5 的模糊强度并提亮遮罩，封面 3/4 保留原 4/5）；`backgroundStore.ts` 加 version 2 与旧 5+5 档迁移；`BackgroundSettingsCard.tsx` 拆成当前模式 / 渐变 3 档 / 封面 4 档三行，灰字提亮
- **渐变主题按钮**：`index.css` 渐变壳的播放全部、底栏播放键与侧栏当前项改用 `color-mix(var(--primary-color) 86%, white)` 并去掉实色按钮上的 backdrop-filter，亮度对齐默认模式
- **macOS 全屏退出**：`src-tauri/capabilities/default.json` 增加 `core:window:allow-set-fullscreen`，修复全屏后双击顶栏调用 `setFullscreen(false)` 被权限拒绝的问题
- **测试与版本**：更新 `mainBackground.test.ts`（8 档、迁移映射）、`MainBackground.test.tsx`（blur 92 / scale 1.66）、`SettingsView.test.tsx`（8 个按钮）；版本号升至 1.4.1

## v1.4.0 (2026-12-22)

> 背景设置扩展为 11 档（渐变 1 更黑）、全局灰字提亮；侧栏图标与 Logo 对齐；歌词样式 3 / 4 视觉与底栏收口；全屏歌词切歌改慢速淡入淡出；版本升至 1.4.0

### ✨ 优化

- **背景设置 11 档**：`mainBackground.ts` 改为 `default` + `gradient-1..5` + `blur-1..5`，共 11 个选项；渐变暗部混合 `46/32/28/24/20%`、暗部终点 `52/34/24/14/6%`、右下专辑色混合 `20/25/29/33/37%`，整体比旧 3 档更暗，渐变 1 进一步压黑（`darkMix 46`、暗部终点 52%、右下专辑色 14%、glow 2）、渐变 5 仍比旧渐变 2 略暗；模糊封面 5 档 `scale 1.18→1.66`、`blur 34→92px`、亮度 `0.94→0.70`、遮罩与 tint 逐档加强，封面 1 由旧 24px 提高到 34px
- **全局灰字提亮与无封面回退**：`index.css` 对 `text-zinc-700/600/500/400` 全局提亮（0.48 / 0.62 / 0.74 / 0.85 白），常规模式不再发暗；`App.tsx` 订阅封面主色 `coverAccent` 按 HSL 亮度写 `data-main-bg-tone`，主题壳内再按 `dark/mid/bright` 分档提亮（0.64/0.76/0.86 → 0.80/0.89/0.95）；歌词 / mini 低透明度次要文字同步提亮；无专辑封面背景回退 `NO_COVER_BACKGROUND_ACCENT = THEMES.blue.primary`
- **主题色与实色按钮**：`themes.ts` 的蓝色主色由 `#00A8FF` 改为与 Logo 一致的 `#44A8FC`，荧光绿由 `#2DD32A` 压暗为 `#2AB52D`；渐变模式下 `play-all-pill`、`pb-btn-play` 与侧栏选中项强制使用实色 `var(--primary-color)`，不再因半透明表面变暗
- **侧栏对齐**：`Sidebar.tsx` 展开态 `NavItem` 改为 `gap-[35px] pl-px pr-4`：图标左缘与 Logo 左缘对齐，文字左缘仍与 `JLocal` 字标对齐；`index.css` 为 Windows 展开态主导航增加 `margin-top: 12px`，从「我喜欢」开始下移留白
- **歌词样式 4（狂野平面）**：`LyricsWildImmersive.tsx` 去掉细纹 / 点阵与右上角低对比圆环 / 大 JL 字标，改为斜切色块 + 清晰三角 + 竖条 + 粗描边圆环；`lyricsLayout.ts` 新增 `computeStyle4HeroLayout`，当前句按长度折叠成 1–3 行并按宽高计算字号（46–920px）；当前句改白色主字形 + 两档彩色偏移层（按专辑色相派生、低饱和封面回退蓝色）区分笔画；上下文行提亮（过去 42%、后续 56%）；播放 / 暂停图标改白色；底栏为无边框无背景斜切色带，封面 56×56、播放键 72×72、切歌 44×44；`.lyrics-wild-hero` 入场动画放缓到 480ms 无回弹曲线
- **歌词样式 3 与控件间距**：`STYLE3_NEXT_LINES = 7`、`STYLE3_IDLE_LINES = 8`，当前句下方补足后续歌词并放缓远端行衰减（最低 0.55）；`ProgressBar` 新增 `tone="light"`：时间文字改 `text-white/78`、终点圆点改 `rgba(255,255,255,0.68)`，解决样式 3 底栏时间看不清与黑点；退出按钮收进面板内 `top 28px / right 36px`（Windows `top 44px`），样式点固定在 `right-9 bottom-24`（距圆角 16px）；样式 1 右侧内边距改为 `max(5.5vw, 88px)`，样式 2 / 3 / 4 同步增加右内边距避让样式点
- **全屏歌词切歌过渡**：`LyricsView.tsx` 切歌检测到旧歌词后先让歌词层淡出 200ms，延迟 `LYRICS_SONG_SWAP_FADE_MS = 240ms` 再替换新歌词，并按 650ms 无回弹曲线淡入；歌词滚动 transition 由 `0.78s`（回弹曲线）改为 `0.95s cubic-bezier(0.22,1,0.36,1)`，切歌先清零位移避免从上一首位置滑入；样式 2 / 3 当前句入场动画同步改无回弹缓动
- **测试与版本**：更新 `mainBackground.test.ts`（11 档 / 渐变 1 暗部终点 52% / 模糊单调）、`lyricsLayout.test.ts`（样式 3 行数与样式 4 hero 布局）、`SettingsView.test.tsx`（11 个背景按钮）、`LyricsView.test.tsx`（样式点、样式 4 控件尺寸 / 白色播放图标 / 清晰背景形状）、`MainBackground.test.tsx`；全量 Vitest 82 文件 / 714 项通过；版本号升至 1.4.0（同步 package / lock、tauri.conf、Cargo.toml / Cargo.lock、config、SettingsView 版本历史、CHANGELOG / README / README-zh / WINDOWS-BUILD 与本地 docs）

## v1.3.5 (2026-12-22)

> Agent Skill / CLI 明确「歌词界面」与「全屏歌词界面」命名边界；修复歌词样式 3 高饱和配色刺眼；背景设置升级为整屏主题（侧栏 / 底栏 / 歌词界面同步生效），渐变改为左上暗 → 右下专辑色的整体对角渐变并加入轻量液态玻璃

### ✨ 优化

- **界面命名边界（Agent Skill / CLI）**：`src/config/agentSkill.ts` 新增「界面命名（必须遵守）」：普通歌词页称「歌词界面」，覆盖全窗口、分样式 1–4 的沉浸层称「全屏歌词界面」；`lyrics open` 回复「歌词界面已打开」，`lyrics style N` 回复「全屏歌词界面已打开，样式 N」，禁止「全屏歌词已打开，样式 2，正常界面」这类混用；`jlocal-cli.rs` 帮助文案与状态字段 `ui.lyrics_style` 同步更新
- **歌词样式 3 高饱和修复**：新增 `src/utils/lyricsAccent.ts`（`calmLyricsAccent` / `calmLyricsSecondaryAccent`，按 HSL 饱和度上限压色相、保留明度；colord 的 `toHsl()` 为 0–100 刻度）；修正 `LyricsView` 中 `albumBase.toHsl().s >= 0.06` 应为 `>= 6` 的刻度错误，`immersiveAccent` 上限 0.6，辅助 accent 上限 0.48、文字 0.5、播放按钮 0.56，glow alpha 0.36→0.30；`index.css` 的 `.lyrics-fx-main` / ghost 改为 `color-mix(in srgb, accent N%, #ffffff)` 混白并降低 ghost 不透明度
- **整屏背景主题**：`main-bg-theme-shell` / `main-bg-gradient-shell` 挂到正常 shell 根节点，`useAlbumSurfaceTheme` 新增 `--theme-surface-0..3` 表面色别名；侧栏、底栏、设置卡片、搜索框、播放全部按钮、侧栏选中项与普通歌词页统一使用半透明表面 + `backdrop-filter` 轻玻璃；普通歌词页背景层按模式切换 solid / theme（`data-lyrics-background`）
- **对角渐变 3 档重做**：`mainBackground.ts` 的 3 档渐变统一为 `linear-gradient(135deg, dark 0%, start …, mid …, end 100%)`，去掉中央 50% 的暗色停靠；暗部结束位置 `gradient-1/2/3 = 32% / 20% / 8%`，三档差异为左上暗部逐步收紧、右下专辑色逐步铺开
- **测试与版本**：新增 `lyricsAccent.test.ts`；更新 `mainBackground.test.ts`（135deg、无 50% 暗停、暗部终点 32/20/8）、`MainBackground.test.tsx`（data 属性）、`useAlbumSurfaceTheme.test.tsx`（表面别名写入 / 清理）、`LyricsView.test.tsx`（渐变主题穿透）、`agentSkill.test.ts` / `SettingsView.test.tsx`（命名与 Skill 文案）；版本号升至 1.3.5（同步 package / lock、tauri.conf、Cargo.toml / Cargo.lock、config、SettingsView 版本历史、CHANGELOG / README / README-zh / WINDOWS-BUILD 与本地 docs）

## v1.3.4 (2026-12-22)

> 空白右键提示池扩充至 60 条；歌词偏移改为上「提前」下「延后」并按单曲记忆；mini「正在播放」列表移到专辑框外下方；有右键菜单区域悬停提示「试一下右键」；本地音乐新增「播放全部」；设置 → 通用新增 7 档主界面背景（默认 + 3 档专辑色渐变 + 3 档放大模糊封面）；Agent Skill 补充简洁回复要求

### ✨ 优化

- **空白区域右键提示池扩容**：`useBlankAreaContextHint.ts` 在原有 39 条基础上加入用户确认的新一批提示（含「我可是win mac双休选手！」等），共 60 条；继续随机抽取且避免连续重复，复用 sonner `id: 'blank-area-context-hint'` 在原位置替换，停留 `2300ms`
- **歌词偏移改为上下按键 + 单曲记忆**：沉浸歌词右键的偏移浮层改为竖向排列：上「↑ 提前 0.5s」、中「归零」、下「↓ 延后 0.5s」（提前＝歌词整体向上移，延后＝整体向下移）；`useLyricOffset.ts` 重写为按歌曲路径存储于 `jlocal:lyrics-offset-by-song`（JSON map），首次访问某首歌时懒迁移旧全局 key `jlocal:lyrics-offset-ms`，之后其他歌曲保持 0，互不影响
- **mini「正在播放」列表外置**：`MiniPlayerView` 重构为顶部正方形专辑框 + 框外下方独立列表面板（`MINI_QUEUE_PANEL_HEIGHT=260`、`MINI_QUEUE_GAP=8`、`MINI_QUEUE_EXTENT=268`）；打开列表时窗口高度 = 专辑边长 + 268、宽度不变，`useMiniWindow` / `useMiniWindowResize` 同步最大尺寸（800×(800+268)）、拖拽高度与屏幕底部夹回（展开时贴底自动上移，关闭后在用户未移动窗口时恢复原位），关闭列表仍保持正方形；底部控制条打开列表时不再隐藏
- **悬停右键提示**：新增 `ContextMenuHoverHint` 全局组件，对带 `data-context-hint` 的区域（有右键菜单的歌曲行、侧栏、专辑封面 / 详情封面 / 头像、歌单卡片、底栏左侧封面信息、播放队列行、歌词区、mini 专辑框）监听 `pointermove`，在同处停留 420ms 后在鼠标旁显示「试一下右键」；`pointerdown / wheel / scroll / contextmenu / blur` 隐藏，并做视口边缘夹取
- **本地音乐「播放全部」**：`LocalView` 顶栏新增 `PlayAllSplitButton`，默认从随机起点播放全部本地可见歌曲，支持 Shift / 下拉从头播放，播放来源标记为 `local`
- **设置 → 通用背景设置（7 档）**：新增 `mainBackground.ts` / `backgroundStore.ts`（persist key `main-background-storage`）/ `MainBackground.tsx` / `BackgroundSettingsCard.tsx`，在主题色卡片之后提供 7 个预览档位：默认、专辑色渐变 1–3 档（`color-mix` 叠专辑色）、放大模糊专辑封面 1–3 档（`scale 1.14/1.36/1.64`、`blur 24/46/72`、亮度与遮罩逐档加深）；模糊背景仅在激活时通过 `useRetainedSongCover(..., 'xlarge')` 取高清封面并叠加暗色渐变与专辑底色 tint；`App.tsx` 以 `MainBackground` 替换原背景层，`index.css` 新增 `main-bg-layer-enter` 淡入动画（reduced-motion 禁用）
- **Agent Skill 简洁回复**：`src/config/agentSkill.ts` 新增「回复风格」章节，要求调用时只讲用户可感知结果，不复述 JSON / 字段名 / 布尔值（如 `is_muted: false`、`ok: true`）/ 状态快照 / 错误码 / 内部路径；同步将歌词样式命令说明修正为 `<1|2|3|4>` 并补上「歌词4」
- **版本号升级至 1.3.4**：同步 `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts`、`SettingsView` 版本历史与 README / README-zh / WINDOWS-BUILD / 本地 docs

## v1.3.3 (2026-12-22)

> 侧栏 Logo 间距修正；设置通用页英语模式占位；专辑多歌手 / 合作曲筛选优化；歌词样式点移至右下竖排、沉浸右键可返回常规界面；样式3聚焦放大并新增狂野平面样式4

### ✨ 优化

- **Windows 侧栏 Logo 对齐**：`html.platform-windows .sidebar-shell` 展开态顶部内边距 4→12px、折叠态单独设为 14px，`.sidebar-logo-row` 顶部内边距 4→8px；展开态 Logo 上 / 左留白均为 20px，折叠态上 / 左留白均为 14px，与窗口左上圆角更协调
- **设置 → 通用「英语模式」占位按钮**：新增「语言」卡片与暂未开放的 `English / 即将推出` 按钮（仅占位，功能未开发）；`Tooltip` 新增 `delay`（可延迟显示，离开取消）与 `side="left"`，按钮附近停留 900ms 提示「这么装 你也要学English？」
- **专辑与多歌手 / 合作曲筛选**：拆分 `src/utils/artistNames.ts` 统一歌手名解析与去重；`Album` 新增 `artists` / `artistKeys`（专辑歌手 + 每首歌的参与歌手 + 显式 `album_artist`）；`filterAlbums` 搜索覆盖全部参与歌手；新增 `albumBelongsToArtist`，歌手详情筛选专辑不再只看曲目 `artist`；`groupSongsByAlbum` 对漏填 `album_artist` 但 `artist` 包含同专辑显式专辑歌手的合作曲仍归并回该专辑（仅在能唯一确定时归并，不同歌手同名专辑不误合）；`groupSongsByArtist` 的 `albumCount` 改为按同一分组口径统计
- **歌词样式切换点位置**：移除右上角样式圆点，改为固定右下角 `right-4 bottom-28` 竖向排列（`.lyrics-immersive-style-dots`）；右上角只保留统一样式「退出」按钮；样式增加时自动追加圆点，四套样式位置完全一致
- **沉浸歌词右键菜单**：右键浮层第一项新增「返回常规界面」（`role="menuitem"`），点击关闭菜单并退出沉浸歌词，其后保留字号与偏移调节；普通歌词页不显示该项
- **样式 3 聚焦与扩容**：去掉底部「滚轮浏览… / JLOCAL」提示条；左侧封面列由 29% 收窄到 23%、歌词区左右 / 上下 padding 收紧；`getStyle3VisibleRange` 仅渲染当前句前后各 1 句，初始无当前行时显示 4 行；当前句字号上限 112→132px，上下文歌词由 0.7× 降至 0.55× 并压缩行距，避免下方歌词顶出圆角框
- **新增歌词样式 4（狂野平面）**：新增 `LyricsWildImmersive.tsx` 与 `wild` 风格；纯平面斜切大色块、粗描边圆环、斜条纹 / 点阵与 `JL` 巨型字样背景（仅位移 / 透明度动画，遵循 reduced-motion）；当前句按视口自适应放大（最高 920px）、更大倾角与逐字缩放；`getStyle4VisibleRange` 只保留前 1 句 + 当前句 + 后 2 句（初始 6 行），上下文 0.5×；底部控制条 `h-24`、播放按钮 `76×76`（样式 2 为 48×48），硬阴影与高对比色块；`IMMERSIVE_STYLE_OPTIONS`、Agent `/ CLI` 样式编号扩展为 1–4（Rust 校验 `1..=4`）
- **版本号升级至 1.3.3**：同步 `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts`、`SettingsView` 版本历史与 README / README-zh / 开发文档

## v1.3.2 (2026-12-22)

> 三套沉浸歌词控件统一固定位置；样式2平面化底部控制条与单线进度条、初始歌词行数增加；空白右键随机调侃提示池；macOS 全屏提示改为「双击退出全屏」

### ✨ 优化

- **macOS 全屏顶栏双击退出**：提示文案 `MAC_FULLSCREEN_EXIT_HINT_TEXT` 改为「双击退出全屏」，光标附近的提示水平边界同步放宽；双击顶栏空白处仍调用 `setFullscreen(false)`，与 Esc 退出全屏效果一致
- **沉浸歌词样式 2 平面化**：`renderLyricsPane` 去掉样式 2 顶部 `LYRICS / 行数 / FLAT` 信息条与底部「滚轮浏览…」提示条，歌词视口占满整块舞台；`LyricsFlatImmersive` 底部控制条由 `h-10` 弱化胶囊条改为 `h-16` 平面控制区：去掉底框 / 玻璃边，专辑封面放大为 `48×48` 直角小方块，播放 / 暂停放大为 `48×48` 纯色块，上一首 / 下一首 `40×40`；`ProgressBar` 新增 `variant="minimal"`，只渲染 `2px` 单线进度条（保留点击 / 拖拽 / 滚轮 / 键盘 seek，隐藏时间文字、滑块与终点圆点）
- **三套沉浸歌词顶部控件统一**：`LyricsView` 新增 `renderImmersiveTopControls(surface)`，样式切换圆点 + 「退出」按钮共用 `.lyrics-immersive-top-controls`（`right-6 top-5`，Windows 下仍由 CSS 下移到 `44px`）及同一尺寸 / 间距，样式 2 用平面材质、样式 1 / 3 用玻璃材质；移除样式 2 的 `FLAT`、样式 3 的 `LIQUID FX` 装饰标签及各自独立的顶栏 / 悬浮控件
- **样式 2 初始歌词行数**：`STYLE2_IDLE_LINES = 12`，`getStyle2VisibleRange(-1, total)` 由 5 行增加到最多 12 行；`syncCurrentLineTransform` 在 `lineIndex < 0` 时按内容高度将歌词整体垂直居中，避免残留上一首位移
- **空白区域右键随机提示**：`useBlankAreaContextHint` 首条提示改为「JlocalMusic 就想简单听个歌怎么了？」，整理用户提供的 16 条文案并新增 22 条同风格调侃 / 用法提示，共 39 条词池；新增 `pickBlankAreaContextHint()` 随机抽取且避免连续重复；提示停留时长由 `1800ms` 增至 `2300ms`（约 +0.5s），复用 sonner `id: 'blank-area-context-hint'` 在同一位置替换
- **版本号升级至 1.3.2**：同步 `package.json`、`package-lock.json` 根包、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts`、`SettingsView` 版本历史与 README / README-zh / 开发文档
- **验证**：`npm run check` 通过；全量 Vitest 76 文件 / 680 项通过

## v1.3.1 (2026-12-22)

> mini 独立记忆窗口位置/尺寸与底部面板、原生右键菜单与正在播放列表；三套沉浸歌词微调；Windows 顶栏上移与方块三键；歌单/歌手/专辑卡片右键批量操作

### ✨ 优化

- **mini 状态独立记忆**：新增 `jlocal:mini-window-position` 位置记忆与 `jlocal:mini-queue-open` 列表开关记忆；`miniLyricsStore` / `miniQueueStore` 改为进入 mini 时 `restoreMiniPanels()` 恢复、退出时 `suspendMiniPanels()` 仅收起不覆盖记忆，歌词与列表互斥；`useMiniWindow` 退出时先 `setPosition` 移回主界面原位置再 `setSize` 放大，修复 mini 在屏幕右侧时大窗口被系统整体挤左；历史位置离屏时按显示器工作区夹回
- **mini 原生右键菜单**：新增 `src/utils/miniContextMenu.ts`，使用 Tauri `Menu.popup()` 不传坐标在当前鼠标位置弹出（可超出 mini 窗口），含下一首播放 / 加入播放队列 / 加入歌单 / 喜欢或取消喜欢 / 隐藏或恢复 / 显示或隐藏正在播放列表 / 在文件夹中显示 / 歌曲属性 / Windows 最小化；失败回退窗口内 `SongContextMenu` 并同样提供列表切换；capabilities 增加 `core:menu:default`
- **mini 正在播放列表**：`MiniPlayerView` 底部新增半透明队列抽屉（标题、曲数、可滚动列表、当前曲高亮自动居中、点击行切歌）；`miniPanels.ts` 统一互斥切换
- **沉浸歌词**：样式 1 去掉顶部信息条、进度细线、底部提示条与左侧竖条，扩大歌词显示区；黑胶外壳暂停时以 `cubic-bezier(0.22,1.45,0.36,1)` 向右弹出并微旋转；样式 2 新增极光、光环、光束与粒子动态背景（暂停冻结、`prefers-reduced-motion` 停用）；样式 3 去掉顶部玻璃栏，样式切换与退出控件悬浮右上角
- **Windows 顶栏**：`ViewHeader` 高度 72→60px，侧栏顶部与 Logo 行、子页顶栏、设置页顶栏上移收紧空白；`WindowControls` 三键由 `36×28` 扁按钮改为 `32×32` 方块并上移（`top: 14px`，间距 `gap-1`）
- **歌单 / 歌手 / 专辑右键菜单**：歌单、歌手、专辑卡片右键第一项「播放整个…」、第二项「添加到播放列表」（加入播放队列）；歌手与专辑新增「加入歌单…」与「隐藏该歌手/专辑的全部歌曲」（复用单曲隐藏逻辑，本质是批量隐藏当前可见歌曲，后续新歌正常显示、隐藏页可逐首恢复）；歌单原有封面 / 重命名 / 复制 / 删除保留
- **侧栏 Logo 胶囊**：展开态增加右侧内边距，版本号胶囊右侧不再拥挤
- **版本号升级至 1.3.1**：同步 `package.json`、`package-lock.json` 根包、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts`、`SettingsView` 版本历史与 README / README-zh / 开发文档
- **验证**：`npm run check`；全量 Vitest 76 文件 / 680 项通过（新增 `miniContextMenu.test.ts`、`miniPanels.test.ts` 与 mini 位置记忆 / 队列抽屉 / 窗口控制断言）

## v1.3.0 (2026-12-22)

> 切歌封面过渡不再闪出「无专辑图」占位图标；mini 模式最大尺寸调整为 800×800

### 🐛 修复

- **切歌封面过渡**：`coverStore` 在新歌封面未命中缓存时保留上一张封面，`PlayerBar` 与 `MiniPlayerView` 统一改用 `CrossfadeImage` 淡入旧图到新图；新增 `useSongCover` 的 `isSettled`（按 path+size 标记当前歌曲已确认结果）与 `useRetainedSongCover`，避免切歌首帧沿用上一首的 loading=false 而提前清空封面；仅在新歌加载完成且确实无封面时清空并显示占位图
- **回归测试**：新增 `src/stores/__tests__/coverStore.test.ts`（3 项）与 `useSongCover.test.tsx` 的 `useRetainedSongCover` 2 项用例，覆盖「加载期间保留上一张」「确认无封面后清空」「清空缓存后重载」

### ✨ 优化

- **mini 模式最大 800×800**：`MINI_MAX_WINDOW_SIZE` 由 1000 改为 800，前端拖拽缩放、`setMaxSize` 系统封顶、记住的窗口边长与设置页「介绍」文案同步更新，测试断言改为 800×800
- **macOS 全屏双击顶栏空白退出**：新增 `MacFullscreenExitHint`，原生全屏时悬停顶栏空白处显示「退出全屏」提示，双击调用 `setFullscreen(false)`；全屏期间跳过窗口拖动以避免吞掉双击
- **版本号升级至 1.3.0**：同步 `package.json`、`package-lock.json` 根包、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts`、`SettingsView` 版本历史与 README / README-zh / 开发文档
- **验证**：`npm run check`；聚焦 Vitest（coverStore / useSongCover / useMiniWindow / SettingsView / MiniPlayerView / PlayerBar / CrossfadeImage）

## v1.2.5 (2026-12-22)

> 修复 Mac 专辑分组与合作歌曲拆分；多选工具栏两行对齐并补全右键批量操作；「本地 / 我喜欢」回到列表顶部

### 🐛 修复

- **专辑分组改用专辑歌手（ALBUMARTIST / TPE2 / aART）**：新增 `album_artist` 元数据读取、`songs.album_artist` 字段及迁移 `20240101000025_add_song_album_artist.sql`（清空旧记录 `file_mtime` 触发重扫回填）；`Song` 类型与所有查询 / 写入 / 备份恢复 SQL 同步；`albums.ts` 按「归一化专辑名 + 专辑歌手」分组，缺少标签时回退歌曲歌手，合作曲（如「周杰伦 & Kobe Bryant」）归回原专辑；同时归一化全角逗号 / 括号并剔除 `[台湾首版]` `（10周年珍藏版）` `[MASTER]` 等版本后缀，保留 `(Live)` / `(钢琴版)` 等版本；`albumKeyOfSong` 大小写归一化，`artists.ts` 的 `albumCount` 按专辑键统计
- **「本地 / 我喜欢」不再自动定位当前歌曲**：`SongList` 挂载时滚动归零，并监听 `RESET_SONG_LIST_SCROLL_EVENT`；`App` 重复点击当前「本地 / 我喜欢」时派发该事件，只回顶并退出多选，不触发 `LOCATE_CURRENT_EVENT`

### ✨ 优化

- **多选批量工具栏两行布局**：与表头同一套 `gridTemplateColumns`，操作列按 `+` / `❤` / 眼睛 / 时长对齐，提供「加入队列」「加入歌单」「喜欢」「取消喜欢」「隐藏」「恢复」独立按钮
- **多选右键菜单补全**：多选时同时提供 喜欢 / 取消喜欢 / 隐藏 / 恢复（带「N 首」后缀）；单选「取消隐藏」文案统一为「恢复」
- **版本号升级至 1.2.5**：同步 `package.json`、`package-lock.json` 根包、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts`、`SettingsView` 版本历史与 README / README-zh
- **验证**：`npm run check`；全量 Vitest；`cargo test`；Tauri 构建与 macOS / Windows 桌面部署

## v1.2.4 (2026-12-22)

> 底栏左下角改用歌曲右键菜单；设置页移除关闭 X 并调整标签顺序；优化 Windows 2K 小字号加粗字体

### ✨ 变更

- **底栏左下角右键菜单**：`PlayerBar` 左侧封面 / 歌曲信息区接管 `contextmenu`，阻止 WebView2 原生菜单并唤起全局 `SongContextMenu`（加入歌单 / 加入播放队列 / 喜欢 / 隐藏等）；未播放歌曲时只阻止原生菜单、不弹空菜单；`PlayerBar.test.tsx` 新增 2 项回归测试
- **设置页头部整理**：移除右上角「关闭设置」X 及 `SettingsView` 的 `onClose` prop；标签顺序调整为 通用 / Agent / 介绍 / 日志 / 调试；`SettingsView.test.tsx` 同步断言标签顺序与无关闭按钮
- **优化 Windows 2K 小字号加粗字体**：微软雅黑没有 SemiBold，Windows 下 `font-semibold`(600) 会回退到 Bold(700)，在 2K / 125% 屏幕上 13–14px 中文（「播放全部」、侧栏选中项、底栏歌名等）笔画拥挤发虚；`src/styles/index.css` 对 `html.platform-windows` 下带 `text-[9px]`~`text-[14px]` / `text-xs` / `text-sm` 的 `.font-semibold` 以及 `.eyebrow` 降为 500（中文落到雅黑 Regular，西文为 Segoe UI Medium），15px 以上标题保持粗体；另加 `font-synthesis: none` 禁止字重合成；Mac 字体保持不变
- **版本号升级至 1.2.4**：同步 `package.json`、`package-lock.json` 根包、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts`、`SettingsView` 版本历史与 README / README-zh
- **验证**：`npm run check` 全绿；全量 Vitest 通过

## v1.2.3 (2026-12-22)

> 歌手专辑筛选标签更紧凑；版本号升级至 1.2.3（暂不打包）

### ✨ 变更

- **歌手专辑筛选标签更紧凑**：`AlbumsView` 顶部「歌手：xxx」筛选胶囊缩小为 26px 高、11px 字号和 20px 关闭按钮，筛选栏上下留白收紧为 `pt-2 pb-1`，减少固定筛选区对滚动视口的挤占，同时保留与顶栏和侧边的间距
- **修复多歌手识别**：`src/utils/artists.ts` 的 `parseArtists` 支持不带空格或全角斜杠分隔的合作歌手（如 `Taylor Swift/Bon Iver`、`Justin Bieber/Jaden`、`Charlie Puth/Selena Gomez/Mr. Collipark`、`谟西Mercy/郭大Swag`、`薛之谦/刘惜君`）；保留 `AC/DC`、`M/A/R/R/S` 等全大写短缩写斜杠乐队名；`artists.test.ts` 与 `SongItem.test.tsx` 新增对应回归测试
- **Windows 去掉原生标题栏并改用歌曲右键菜单**：`tauri.windows.conf.json` 设置 `decorations: false`、`shadow: true`，新增 `WindowControls` 组件在正常界面右上角固定渲染自绘的最小化 / 最大化 / 关闭按钮（同步最大化状态，关闭走原有 `CloseRequested` / 关闭到托盘逻辑），`App` 在 mini 阶段隐藏该组件；`ViewHeader`、专辑 / 歌单详情顶栏、设置头部增加 `.window-controls-safe` 留出 148px 右侧安全区；歌词普通页移除「关闭歌词」X，只保留全屏入口，Windows 下歌词右上角控件与沉浸歌词顶栏下移避开窗口按钮；`useMiniWindow` 不再动态切换 `setDecorations`；capabilities 增加 `core:window:allow-toggle-maximize`、`core:window:allow-is-maximized`、`core:window:allow-close`。`MiniPlayerView` 右键阻止 WebView 原生菜单并唤起全局 `SongContextMenu`（加入歌单 / 加入播放队列 / 喜欢 / 隐藏等，mini 中精简掉「在资源管理器中显示 / 歌曲属性」以适配 320px 小窗），菜单底部增加「最小化」并补充 `core:window:allow-minimize` 权限；`SongContextMenu` 支持无歌曲时仅显示最小化、`max-height` 限制并允许小窗内滚动
- **精简「介绍」页并补充 AI 控制**：移除「不用先点一下软件」「封面按用途分三档清晰度」「整窗可拖」等次要说明，合并播放 / 搜索、歌单 / 批量操作、播放增强 / 系统集成；「特色功能」顶部新增「AI 控制」，概述 Agent 开关、Skill、`jlocal-cli` 能力与代码层白名单边界；「关于」简介改为「本地音乐播放器，支持歌词、mini 模式与 AI 白名单控制」
- **清理用户可见版本历史**：从 `SettingsView` 版本历史与 README 版本历史移除「暂不打包」「不生成 zip / 桌面 app」「重新构建桌面 app」等开发过程描述，仅保留面向用户的功能变化
- **版本号升级至 1.2.3**：同步 `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts`、`SettingsView` 版本历史与 README / 开发文档；按要求本轮不打包，等待逐项测试反馈

## v1.2.2 (2026-12-22)

> 歌手详情专辑数可点击进入专辑筛选；版本号升级至 1.2.2（暂不打包）

### ✨ 变更

- **歌手详情「N 张专辑」可点击进入专辑筛选**：`AlbumsView` 的 `EntityDetail` 统计胶囊支持可选点击回调；歌手详情的专辑数改为按钮，点击后切到专辑浏览并按该歌手筛选（按歌曲的歌手归属匹配，包含合唱专辑），顶部显示可清除的「歌手：xxx」筛选标签；进入筛选时清空专辑搜索词，手动切换浏览方式或跨视图跳转时清除筛选，进入专辑详情再返回仍保留筛选
- **完善 Windows 安装后图标缓存刷新**：`nsis-hooks.nsh` 追加对 `$INSTDIR` 与 `$SMPROGRAMS` 的 `SHCNE_UPDATEDIR` 通知，确保安装目录里原始 `jlocal.exe` 文件图标与开始菜单快捷方式在升级后同步刷新
- **版本号升级至 1.2.2**：同步 `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts`、`SettingsView` 版本历史与 README / 开发文档；按要求本轮只升级版本号，暂不打包

## v1.2.1 (2026-12-21)

> 取消界面歌曲拖动、统一修复 Windows 应用图标圆角；随软件提供的 `jlocal-cli` 自动注册 PATH，Skill 写入完整路径（暂不打包）

### ✨ 变更

- **`jlocal-cli` 自动加入 PATH**：新增 `src-tauri/src/agent_cli.rs`，应用启动时为随应用分发的 `jlocal-cli` 建立用户级 PATH 入口（macOS / Linux 在 `$HOME/.local/bin` 优先创建 / 更新符号链接并补 shell PATH，Windows 写入 `HKCU\Environment\Path` 并广播环境变量变更），拒绝覆盖同名普通文件，可重复执行且幂等；新增只读命令 `get_agent_cli_info` 返回 CLI 完整路径、PATH 入口与是否已注册，设置页 Agent 标签新增 CLI 路径卡片
- **Agent Skill 写入 `jlocal-cli` 完整路径**：`agentSkill.ts` 改为动态 `buildAgentSkillText(cliPath)`，Skill 顶部直接给出完整可执行文件路径，所有命令示例替换为完整路径（Windows 反斜杠或路径含空格时自动加引号），并明确首次调用使用完整路径、不要寻找可执行文件或读取源码；设置页预览与复制均使用当前完整路径
- **移除界面内歌曲拖动功能**：删除 `src/utils/songDrag.ts`；`SongList` / `SongItem` 移除行级 `draggable` 与拖拽回调；`Sidebar` 移除歌单导航拖入浮层与「我喜欢」投放；`PlayerBar` 队列按钮移除拖入投放与「可拖入歌曲」提示；`QueuePanel` 移除拖入「下一首播放」/ 列表投放区与行首拖动排序手柄；`ShortcutsHelp` 移除「拖动歌曲」提示。仍保留右键菜单与「加入歌单 / 加入队列」按钮添加歌曲，以及队列移除 / 清空 / 仅保留当前等操作；窗口拖动（`useDragRegion`）与外部音频文件拖入导入不受影响
- **修复 Windows 应用图标圆角**：将 `src-tauri/icons/` 下 `icon.png`、`32x32.png`、`128x128.png`、`128x128@2x.png`、`256x256.png`、`512x512.png`、全部 `icon.iconset` PNG、`icon.icns` 与 `icon.ico`（16/24/32/48/64/128/256）统一裁出约 20% 圆角透明边角，避免 Tauri 窗口 / 任务栏或打包流程取到方形 PNG 时显示直角
- **修复 Windows 桌面快捷方式仍显示方形图标**：Windows 会按安装路径缓存 `jlocal.exe` 图标，覆盖升级后手动创建到桌面的快捷方式可能继续显示旧的方形缓存；新增 `src-tauri/nsis-hooks.nsh` 并在 `tauri.conf.json` 配置 `bundle.windows.nsis.installerHooks`，安装 / 升级完成时对 `jlocal.exe`、`jlocal-cli.exe` 与快捷方式调用 `SHChangeNotify`（`SHCNE_UPDATEITEM` / `SHCNE_UPDATEDIR` / `SHCNE_ASSOCCHANGED`）刷新资源管理器图标缓存
- **优化 Windows 2K 屏幕字体显示效果**：`view-enter`、卡片 / 菜单、mini 与正常模式入场动画改用 `backwards` 并在结束后回到 `transform: none`，移除长期保留的 `will-change` / `translateZ(0)` / `contain: paint` 合成层，让 WebView2 在 Windows 下恢复 ClearType 亚像素抗锯齿；Windows 正文字体增加 `text-rendering: optimizeLegibility` 与 `font-kerning: normal`，2K 125% 实测中英文边缘更清晰锐利
- **版本号升级至 1.2.1**：同步 `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts`、`SettingsView` 版本历史、README / README-zh / 开发文档；按要求暂不执行打包构建
- **验证**：`npm run check` 全绿；全量 Vitest 68 文件 632 项通过（新增歌曲行不可拖动与队列无拖拽投放回归断言、CLI 完整路径 Skill 断言）；`cargo fmt --check`、`cargo test --offline` 通过（jlocal 221 passed / 1 ignored，jlocal-cli 6 passed；含新增 `agent_cli` 5 项 Unix 单测与 Windows 2 项 PATH 辅助单测）；全部图标 PNG / ICO 帧 / ICNS 四角 alpha 为 0 且内部不透明；macOS / Windows 实机验证 PATH 入口可解析 `jlocal-cli`；Windows NSIS 测试构建确认 `nsis-hooks.nsh` 写入 `installer.nsi` 并编译通过，刷新 Shell 缓存后桌面快捷方式解析为圆角图标；Windows 2560×1440 / 125% 实机测试构建验证标题文字边缘恢复 ClearType RGB 亚像素抗锯齿（标题区边缘 G-B 最大差值由 16 提升至 152）

## v1.2.0 (2026-12-21)

> 1.2 版本线起点：Agent 自动唤起应用、全界面导航白名单与设置页版本信息

### ✨ 新增与修复

- **Agent 自动唤起应用**：`jlocal-cli` 发送白名单命令遇到 `APP_NOT_RUNNING` 时自动启动随 CLI 分发的 JlocalMusic（macOS 通过同 bundle 的 `.app` 调用系统 `open`；Windows / Linux 启动同目录主程序，Windows 加 `CREATE_NO_WINDOW`），随后等待控制服务与前端界面 / 曲库就绪并自动重试当前命令（如冷启动 `jlocal-cli play artist 王嘉尔` 会打开应用、播放并停留在王嘉尔详情）；显式指定 `JLOCAL_AGENT_RUNTIME_FILE` 或 `JLOCAL_AGENT_NO_AUTOLAUNCH` 时禁用自动唤起（测试 / 调试）
- **新增 `jlocal-cli app open`**：只打开 / 唤起软件并等待界面就绪，已运行则不重复启动，不关闭或重启应用；不发送控制命令
- **冷启动就绪信号**：Agent 运行文件新增 `ready` 字段，应用初始化写 `ready:false`，前端事件监听注册且曲库首屏加载完成后通过 `agent_control_ready` 命令标记 `ready:true`；CLI 冷启动等待该标记后再发送命令，避免事件在 WebView 注册监听前丢失；兼容没有 `ready` 字段的旧版运行文件
- **Agent 界面导航补全**：`view_open` 新增 `hidden`（已隐藏）与 `settings`（仅进入设置界面展示，不可修改设置）；新增 `playlists_open` / CLI `playlists open <歌单ID或名称>`，按名称（精确优先，否则包含匹配）或 ID 解析并像点击歌单卡片一样进入并停留在歌单详情（候选不唯一返回 `AMBIGUOUS`，`liked` 进入喜欢界面）；`AgentUiHandlers` 新增 `openPlaylist`，App 通过 `entityNavStore` 的 `playlist` 目标切到歌单视图并消费请求
- **点击语义映射**：`view albums` / `view artists` 对应专辑页顶部「专辑 / 歌手」分段切换，`artists open` 对应点击歌手名，`albums open` 对应点击专辑名 / 卡片；所有界面切换直接设置应用界面状态并停留，不模拟鼠标点击；Agent Skill 明确禁止用 `osascript` / 脚本 / 系统命令模拟点击或绕过 CLI 启动应用
- **Agent 主界面操作接口**：新增 `sidebar collapse|expand|toggle`（收起 / 展开 / 切换左侧栏，与侧栏底部按钮同源）、`queue open|close|toggle`（打开 / 关闭 / 切换播放队列面板，仅面板显隐、不修改队列内容；mini 中打开会先退出 mini）、`volume mute|unmute|toggle`（静音 / 取消静音 / 切换静音，恢复静音前音量，调高音量自动解除静音）、`locate`（触发当前界面的「正在播放」定位；mini / 全屏歌词 / 设置页返回 `ACTION_UNAVAILABLE`）；`status` 增加 `playback.is_muted`、`ui.sidebar_collapsed`、`ui.queue_open`。队列面板与静音状态提升到 `uiStore` 运行时字段（不持久化），侧栏、队列、静音、定位均走代码层白名单，不涉及写入或设置修改
- **Agent Skill 与设置页同步**：`agentSkill.ts` 更新角色、冷启动自动唤起、`app open`、全部界面命令、主界面操作（侧栏 / 队列 / 静音 / 定位）、播放 / 歌词 / mini 命令、禁止项与执行原则；设置页 Agent 标签新增「全界面导航 / 歌手 / 专辑 / 歌单」「侧栏 / 队列 / 静音 / 定位」「自动唤起应用」标签并更新权限范围文案；版本历史新增 v1.2.0 条目，关于页版本自动显示 v1.2.0
- **修复 Windows 构建失败**：`windows-rs 0.61` 的 `SystemMediaTransportControls::ButtonPressed` 返回 `i64` 注册令牌，`media_controls.rs` 移除不存在的 `EventRegistrationToken` 导入并将 `_token` 类型改为 `Option<i64>`，Windows release 可正常编译打包
- **版本号升级至 1.2.0**：`scripts/version.js 1.2.0` 同步 `package.json` / `tauri.conf.json` / `Cargo.toml` / `src/config/index.ts`，同步 `package-lock.json` 与 `Cargo.lock`；`CHANGELOG.md`、`README.md` / `README-zh.md`、`docs/DEVELOPMENT_LOG.md` 增补 v1.2.0
- **验证**：`npm run check` 全绿；全量 Vitest 67 文件 627 项通过；`npm run build` 通过；`cargo fmt --check` 通过；`cargo test --offline` 通过（jlocal 216 passed / 0 failed / 1 ignored，jlocal-cli 6 passed）；使用临时目录假应用模拟冷启动：CLI 自动启动同目录 `jlocal`、等待 `ready:false → true` 并成功发送 `play_artist` 请求；Windows 电脑上安装的 v1.0.2 旧版同步更新至 v1.2.0

## v1.1.0 (2026-12-21)

> 1.1 版本线起点：Windows 控制台弹窗修复、全局专辑色表面、侧栏细节与本机 Agent 白名单控制

### ✨ 新增与修复

- **修复 Windows 点击界面闪出一堆终端窗口**：`curl`（歌手头像）、`ffmpeg / ffprobe`（转码）、`cmd`（副文件夹 junction）等控制台子进程在 Windows 上统一加 `CREATE_NO_WINDOW`（`0x0800_0000`），点击歌手 / 正在播放 / 已隐藏等触发头像或媒体处理时不再连续弹出黑框终端后消失
- **全局表面色跟随专辑色**：新增 `useAlbumSurfaceTheme` + `AlbumSurfaceThemeSync`，从底栏同源专辑色推导 `--surface-0` 到 `--surface-3` 与 `--scrim` / `--scrim-soft` 并写入 `:root`（320ms 平滑过渡），设置页分段器、卡片、菜单、对话框、遮罩、已隐藏页说明条等原本固定黑灰的界面统一带上当前专辑色调
- **侧栏细节**：展开态 Logo 保持 48px（`h-12 w-12`），收起态缩至 40px 居中显示（`h-10 w-10`、`rounded-[12px]`），Logo 头部容器 `flex-shrink-0` 防止矮窗口下上下被裁切；激活导航项内部不再垫深色圆底，整块按钮保持同一主题色；侧栏空白区悬停提示改为「右键切换侧栏状态」
- **设置 → Agent 与本机白名单控制**：新增 Agent 标签页，展示可一键复制的 Skill、权限边界标签和「允许本机 Agent 控制」开关（默认开启）；Rust 侧仅监听 `127.0.0.1` 随机端口并要求运行时随机令牌，请求先经 `AgentCommand` 强类型白名单校验，前端 `executeAgentCommand` 再按同一白名单分发，未列出命令、多余字段与越界参数在代码层直接拒绝
- **`jlocal-cli` 控制命令**：只读查询（`status` / `search` / `playlists list|show`）、基础播放（`play song|playlist` / `pause` / `resume` / `toggle` / `next` / `prev`）、音量（`volume set|up|down`）、进度（`forward` / `backward` / `seek`）、播放模式（`mode set list|loop|shuffle|hot` / `mode next`）、歌词（`lyrics open|close|style 1|2|3`）与 mini（`mini enter|exit`）；不返回文件路径，不开放删除、写入歌单、设置、文件、代码或系统命令
- **版本号升级至 1.1.0**（`package.json` / `tauri.conf.json` / `Cargo.toml` / `src/config` / 锁文件），后续开发沿 1.1 版本线继续；本轮未生成 zip 与桌面 app
- **验证**：`npm run check` 全绿；前端 66 文件 595 项测试通过；Rust 216 passed / 1 ignored，`jlocal-cli` 5 passed，`cargo fmt --check` 通过
- **mini 尺寸上限与全屏退回主模式**：新增 `MINI_MAX_WINDOW_SIZE = 1000`，记住的边长、拖拽缩放与窗口 resize 校正统一钳制在 1000×1000 以内；Rust 侧新增 `is_window_fullscreen_or_maximized` 命令，mini 期间检测到系统全屏 / 最大化（包括高缩放下宽度不足 1000 的最大化）时自动调用退出流程切回主模式，退出恢复尺寸前先退出全屏 / 最大化，避免 Windows 拉伸崩坏
- **修复 Windows mini 双击封面无法退出**：`useDragRegion` 在 Windows 上改为按下后移动超过 6px 才调用 `startDragging()`（macOS / Linux 保持按下即拖，避免 `performWindowDragWithEvent` 失去 mouseDown 上下文），双击封面 / 顶部空白不再被系统移动循环吞掉
- **精简右键菜单**：歌曲右键移除「复制歌名 - 歌手」「复制文件路径」（歌曲属性弹窗里的复制路径仍保留）；歌单卡片右键移除「导出为 M3U…」（歌单详情工具栏的导出按钮仍保留）
- **加入歌单浮层贴锚点**：`PlaylistPickerPopover` 按浮层自然高度（`scrollHeight`）与上下可用空间动态决定展开方向，空间都不足时选择空间更大的一侧并把 `maxHeight` 限制为该侧可用高度、内部滚动，不再被甩到视口顶部 / 底部
- **侧栏 / 底栏反馈与收起动画**：底部「收起侧栏 / 快捷键 / 设置」与主导航共用同一个 `NavItem`，统一 44px 高度、圆球尺寸与文字收放曲线；Logo 容器与按钮同步过渡，图标悬停增加放大 + 柔和光环、按压回弹；侧栏收起时底栏左侧内边距平滑过渡让专辑封面滑动而非直接跳变，封面增加悬停边框与歌词图标，右侧歌曲信息区增加悬停底色、按压与歌词图标反馈
- **专辑 / 歌手详情「正在播放」**：由右上角紧凑图标改为与其他视图顶栏一致的大号按钮（`h-10 px-3.5`），并放在搜索框左侧
- **设置页说明同步**：更新「介绍」页歌词入口、mini 模式（1000×1000 上限、全屏 / 最大化退回主模式、Windows 双击退出）与整窗拖动说明，版本历史补充本轮条目；版本保持 1.1.0
- **本轮追加验证**：`npm run check` 全绿；前端 67 文件 607 项测试通过；Rust 216 passed / 1 ignored、`jlocal-cli` 5 passed，`cargo fmt --check` 通过；`npm run build` 通过
- **打包修复与 macOS app 导出**：`src-tauri/Cargo.toml` 增加 `default-run = "jlocal"`，修复引入 `jlocal-cli` 后 `tauri build` 将 CLI 识别为 app 可执行文件的问题；重新构建并 ad-hoc 签名导出桌面 `JlocalMusic.app`（v1.1.0，arm64，`CFBundleExecutable = jlocal`）
- **修复 Agent 无法播放「我喜欢」**：`agentController.ts` 新增内置虚拟歌单 `liked`（名称「我喜欢」，兼容 `我喜欢` / `我喜欢的音乐` / `我喜欢的歌` 别名），`playlists list` 首位返回、`playlists show liked` 可查、`play playlist liked` 以 `source = 'liked'` 播放；口径与「我喜欢」视图一致（`likedPaths` 且未隐藏），不返回文件路径，空歌单返回 `EMPTY_PLAYLIST`；Agent Skill 文本与 `jlocal-cli help` 同步补充 `liked` 示例
- **本轮追加验证**：`npm run check` 全绿；前端 67 文件 608 项测试通过；`cargo test --offline` 通过（jlocal 216 passed / 1 ignored，jlocal-cli 5 passed），`cargo fmt --check` 通过；`npm run build` 通过
- **重新导出桌面 app**：`tauri build --bundles app` 重新打包并 ad-hoc 签名，替换桌面 `/Users/jz/Desktop/JlocalMusic.app`（v1.1.0，arm64，22MB，`CFBundleExecutable = jlocal`，`jlocal-cli` 随包位于 `Contents/MacOS/`），`codesign --verify --deep --strict` 通过
- **支持 Agent 控制 mini 歌词**：`MiniPlayerView` 的歌词开关改为共享 `useMiniLyricsStore`；mini 模式下 `lyrics open` / `lyrics close` 改为打开 / 关闭专辑底部的 mini 歌词且不退出 mini（不再切到全屏歌词），`lyrics style <1|2|3>` 仍会退出 mini 打开全屏歌词；新增 `mini lyrics on` / `mini lyrics off`（`mini_lyrics_open` / `mini_lyrics_close`）显式控制，`on` 在普通模式下会自动进入 mini 并打开 mini 歌词；`status.ui` 增加 `mini_lyrics_open` 字段，退出 mini 后重置开关；Rust 白名单、`jlocal-cli`、Agent Skill 与设置页版本历史同步更新
- **mini 歌词追加验证**：`npm run check` 全绿；前端 67 文件 611 项测试通过；`cargo test --offline` 通过（jlocal 216 passed / 1 ignored，jlocal-cli 5 passed），`cargo fmt --check` 通过；`npm run build` 通过
- **更新已安装 app 与 CLI**：重新执行 `tauri build --bundles app` 并 ad-hoc 签名，替换 `/Applications/JlocalMusic.app`（v1.1.0，arm64，22MB，`CFBundleExecutable = jlocal`，`CFBundleShortVersionString = 1.1.0`，包内 `Contents/MacOS/jlocal-cli` 已包含 `mini lyrics on|off` 命令），`codesign --verify --deep --strict` 通过；运行中的旧实例需退出后重新打开才会加载新版本
- **歌词2 布局与上下文**：`lyricsLayout.ts` 新增样式2 专属焦点比例 `0.42`（当前句锚定歌词视口约 42%，中间偏上）与前后上下文行数「前 3 句 + 后 5 句」，`LyricsView.tsx` 当前句改为 `pt-2 pb-7` 以与下方歌词拉开距离，减少下半屏空白
- **mini 窗口上限双保险**：`useMiniWindow.ts` 进入 mini 时并行 `win.setMaxSize(1000×1000)`，退出时 `win.setMaxSize(null)`；配合已有的尺寸钳制与全屏 / 最大化自动退回主模式，避免系统层拉伸超出上限（更新 `useMiniWindow.test.ts` 断言）
- **移除歌单歌曲拖动排序**：`SongList.tsx` / `PlaylistsView.tsx` 删除 `onReorder`、拖拽经过高亮与放置处理，歌单详情不再显示「拖动歌曲可调整顺序」；保留从歌曲行拖到侧栏歌单 / 队列按钮的添加入口，`ShortcutsHelp.tsx` 文案同步
- **歌单详情顶栏统一**：顶栏与其他界面一致（返回 + 歌单 + 正在播放按钮 + 搜索框，搜索右侧不再放按钮）；导出 / 重命名 / 删除图标移到歌单信息头操作区，「添加歌曲」保持原位
- **修复「加入歌单」浮层弹到顶部**：`PlaylistPickerPopover.tsx` 视口边界钳制改用实际渲染高度 `min(naturalH, maxHeight)` 而非可用最大高度 `maxHeight`，底栏按钮触发时浮层贴在按钮上方；补充底栏锚点回归测试
- **底栏封面悬停**：`PlayerBar.tsx` 移除封面 hover 叠层的麦克风图标（保留 tooltip 与按压反馈），右侧歌曲信息区歌词入口图标与悬停反馈保留
- **Agent 界面导航与歌手 / 专辑播放**：`AgentCommand` / `jlocal-cli` 新增 `view_open`（`view <liked|history|local|albums|artists|playlists>`）、`artists list|show` / `artists open`、`albums list|show` / `albums open`、`play artist <歌手>`、`play album <专辑> [--artist 歌手]`；`agentUiBridge` 增加 `currentView` 与 `openView / openArtist / openAlbum`，`entityNavStore` 增加 `browse` 目标；`play artist` / `play album` 先进入并停留在对应详情，再以完整可见歌曲队列播放（歌手队列含合唱歌曲），候选不唯一返回 `AMBIGUOUS`，无删除 / 写入权限；Agent Skill、设置页说明与权限标签同步
- **本轮 7 项反馈验证**：`npm run check` 全绿；全量 Vitest 67 文件 618 项通过；`cargo fmt --check` 通过；`cargo test --offline` 通过（jlocal 216 passed / 0 failed / 1 ignored，jlocal-cli 5 passed）；`npm run build` 通过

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
- **沉浸歌词样式2 全屏化与样式3 圆角（1.0.2 追加）**：样式2 去掉左侧封面 / 信息栏、歌词区上下边框文字栏与 `NOW SINGING` 标签，右上角保留悬浮样式切换 / 退出、底部保留弱化播放条；当前歌词水平居中并按字数与可用视口（宽约 90%、高上限约 62%）自适应字号，逐字在 0.94x–1.084x 内确定性微调大小，其余只渲染上一句 + 后两句并弱化；样式3 当前歌词背后的扫描高光框加圆角以匹配边框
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
- **Windows 图标圆角与源码包（1.0.2 追加）**：`src-tauri/icons/icon.ico` 全部 7 个尺寸增加约 22% 圆角与透明边角（Windows 窗口 / 任务栏 / NSIS 安装包图标）；macOS `icon.icns` 保持不变；仓库外提供 `JlocalMusic-v1.0.2-Windows-source.zip` 完整源码包（不含构建产物与依赖目录）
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

## v0.15.1 (2026-12-20)

> 开发迭代 0.15.1.1：整理排序入口并修复时长排序；歌手头像改用在线歌手图。开发迭代 0.15.1.2：歌手头像缓存迁入主音乐文件夹 `.jlocal/artist_avatars/`。开发迭代 0.15.1.3：在线歌手图缺图时回退到之前的专辑封面。开发迭代 0.15.1.4：放大歌词（原版 / Win 版）视觉重构。开发迭代 0.15.1.5：操作逻辑联通与队列体验修复。开发迭代 0.15.1.6：随机热播图标改为单一火苗、回到当前播放按钮避让控制组、mini 窗口尺寸持久化。开发迭代 0.15.1.7：放大歌词界面风格切换改为右上角圆点、Win 版重做为纯平面设计、当前播放行超大显示与专辑色歌词效果。开发迭代 0.15.1.8：平面歌词改用非纯黑专辑色板、新增第三套「平面特效」歌词界面（右上角第 3 个圆点）。开发迭代 0.15.1.9：mini 模式改为视图内 8 个热区正方形等比实时缩放并持久化边长。开发迭代 0.15.1.10：三套放大歌词统一重设计为液态玻璃风格。开发迭代 0.15.1.11：新版本检测完善（Releases + Tags 多源检测、启动自动检查与侧栏红点）与升级前数据库自动备份 / 失败恢复。版本号约定：当前 0.15.1，后续未获指示的迭代按 0.15.1.1 / 0.15.1.2 / 0.15.1.3 / 0.15.1.4 / 0.15.1.5 / 0.15.1.6 / 0.15.1.7 / 0.15.1.8 / 0.15.1.9 / 0.15.1.10 / 0.15.1.11 记录。

### 🛡️ 更新检测完善与升级前数据保护（0.15.1.11）

- **新版本检测多源化**：新增 `src/utils/updateChecker.ts`，同时请求 GitHub Releases（含预发布，过滤草稿）与 Tags（兼容只打 tag、尚未发 Release 的版本），合并后按 semver 取最高版本；支持 `v0.16.0`、`jlocal-v0.16.0`、`0.15.1.10`、`0.16.0-beta.1` 等 tag 归一化；单接口失败时仍用另一来源判断，两个接口都失败才报错，不会误报「已是最新」；仍只提示不自动下载/安装
- **全局更新状态与自动检查**：新增 `src/stores/updateStore.ts`，`useUpdateCheck.ts` 改为共享该 store；App 启动后自动检查一次（localStorage 5 分钟缓存，缓存与当前应用版本不一致时自动失效），发现新版本时 toast 提示一次并在侧栏「设置」按钮右上角显示红点；设置页打开时自动检查，关于页展示新版本号、预发布 / Git Tag 标记、Release 说明与「前往下载 / 重新检查 / 忽略」
- **升级前自动备份**：新增 Rust `src-tauri/src/data_protection.rs`；数据库启动打开后、执行迁移前，若有未执行迁移或应用版本与 `settings.last_run_app_version` 不同，使用 `VACUUM INTO` 生成事务一致快照并用 `PRAGMA quick_check` 校验，存于数据库旁 `backups/`（跟随音乐文件夹 `.jlocal/backups/`），自动快照保留最近 8 份、手动备份不参与轮转；全新建库不备份
- **迁移失败保护与回退**：有待执行迁移但备份失败时返回 `BackupFailed` 中止启动，不冒险改结构；迁移失败时先隔离故障库（主文件及 `-wal/-shm` 改名保留），再校验并恢复最新自动快照后重试一次；数据库从旧位置迁移到音乐文件夹时同步复制历史备份，并改为先成功打开目标库再写指针，失败回退原库
- **设置页「更新与数据保护」**：新增命令 `get_data_protection_status / backup_database_now / open_data_backup_folder` 与前端 API；设置「通用 → 关于」新增卡片展示备份目录、最近备份、自动保留份数，并支持「立即备份」「打开备份目录」
- **测试与文档**：新增 `updateChecker.test.ts`（9 项）、`updateStore.test.ts`（5 项）、Rust `data_protection` 5 项测试、SettingsView 数据保护卡片与 Sidebar 更新红点测试；同步 `CHANGELOG / DEVELOPMENT_LOG / FEATURES_AND_LOGIC / PROJECT / SettingsView VERSION_HISTORY`

### 🫧 三套放大歌词统一升级液态玻璃（0.15.1.10）

- **统一液态玻璃材质系统**：`src/styles/index.css` 新增 0.15.1.10 液态玻璃 CSS 层（`.lg-glass / .lg-glass-soft / .lg-glass-pill`、1px 棱彩折射边、镜面高光、`backdrop-filter: blur(30px) saturate(185%)`、`.lg-liquid-scene` 液体光斑 `.lg-blob`、焦散 `.lg-caustic`、棱彩玻璃带 `.lg-ribbon`、玻璃水滴 `.lg-droplet`、光柱 `.lg-light-streak`、棱镜环 `.lg-prism-ring` 等）；从专辑强调色再旋转色相派生 `--lyrics-accent-2 / --lyrics-accent-3` 两个棱彩色散副色，所有玻璃边线、扫光与文字回声和专辑同源互动；暂停时冻结全部液态玻璃动效，`prefers-reduced-motion` 下停用
- **原版 · 液态玻璃（classic）**：保留居中歌词 + 黑胶舞台 + 歌曲信息卡 + 底部播放条结构；背景改为模糊封面 + 液体光斑 / 焦散 / 玻璃带场景；封面升级为带玻璃镜头边、棱彩旋转环与玻璃反光的 `lg-cover-glass`；信息卡 / 顶栏 / 退出胶囊 / 底部 dock / 提示都换成液态玻璃材质；当前歌词行改为玻璃胶囊高亮；顶底遮罩加强，滚动歌词不再压到顶部 `LIQUID FLOW` / 底部提示文字；顶部标签 `IMMERSIVE LYRICS → LIQUID LYRICS`
- **Win 版 · 液态玻璃（windows）**：整体重写 `LyricsWindowsImmersive.tsx`，由纯平面色块升级为「模糊封面环境光 + 专辑色渐变 + 液体光斑」场景；左侧居中玻璃封面镜头 + 旋转玻璃底片 + 柔和棱镜环 + 玻璃水滴，下面接液态玻璃信息卡；右侧整块大圆角玻璃歌词舞台，顶栏改为半透明玻璃胶囊条（`LYRICS / LIQUID`，不再显示旧 `FLAT`）；当前行超大字（字号 × 2.65，40–100px）带玻璃托片 + 光晕 + 专辑色回声 + 白/双副色扫光；歌词行 / 信息卡标签对比度上调；底部胶囊玻璃播放条 + 右侧玻璃字号控件
- **液态特效（flat-fx）**：在 Win 液态玻璃版式上强化：左侧封面叠加旋转棱彩折射环、玻璃底片与玻璃水滴；歌词区叠加焦散光斑、棱彩玻璃带、玻璃光柱与水滴；当前行保持左对齐序号列表 + 42–112px（字号 × 3.0）超大液态铬面文字，改为白 → 主强调色 → 副色 → 第三色的流动渐变 + 1.25px 副色描边回声 + 强调色模糊回声 + 斜扫玻璃高光；`NOW SINGING / 06 — 16` 标签、行序号胶囊与三段式下划线全部玻璃化；顶栏徽标 `FLAT FX → LIQUID FX`，tooltip 文案同步 `原版 · 液态玻璃 / Win 版 · 液态玻璃 / 液态特效`
- **交互兼容与测试**：三套内部值与 `data-lyrics-style`（classic / windows / flat-fx）保持不变，右上角 3 个圆点切换与持久化、字号 / 偏移、快捷操作、滚轮与「回到当前播放」逻辑不变；`LyricsView.test.tsx` 增加液态玻璃类 / `data-lyrics-playing` / `lg-cover-lens` / `lyrics-liquid-fx` 断言；前端 50 文件 491 项测试与 `npm run check` 全绿；临时 Vite + Playwright 预览截图验证 1600×1000 与 900×600 三套模式（实现阶段未自动构建；随后按用户口令执行 Tauri release 构建、ad-hoc 签名并导出桌面的 `JlocalMusic.app`）

### 🧊 mini 正方形等比实时缩放（0.15.1.9）

- **关闭原生边缘缩放**：进入 mini 模式调用 `win.setResizable(false)`，退出恢复 `setResizable(true)`；避免系统原生拖拽先把窗口拖成长方形、再由 resize 事件拉回 1:1 的「弹一下」观感，同时不引入会破坏 macOS `resizeIncrements` 的宽高比 API
- **视图内 8 个透明缩放热区**：`MiniPlayerView` 四周加入 4 边 + 4 角共 8 个 `data-mini-resize-handle` 热区（标记 `data-no-drag` 不触发窗口拖动），由 `useMiniWindowResize` 接管 pointer 拖拽；每次指针移动直接 `setSize(side, side)` 实时保持正方形，最小边长 240
- **对边固定与尺寸持久化**：新增 `src/utils/miniWindowResize.ts` 的 `computeMiniResizeFrame`（东/南边固定左上角，西/北边反向移动窗口原点保持对边/对角固定，四角取主位移轴，触底最小值时原点不漂移）；松手保存边长到 `jlocal:mini-window-size`，下一次进入 mini 沿用；原有 `onResized` 1:1 兜底保留
- **权限与测试**：`src-tauri/capabilities/default.json` 增加 `allow-set-resizable / allow-outer-position / allow-set-position`；新增 `miniWindowResize.test.ts`（4 项）、`MiniPlayerView` 8 热区断言，`useMiniWindow` 测试补充 `setResizable(false/true)` 断言
- **验证与交付**：前端 50 文件 491 项测试、`npm run check` 全绿；与 0.15.1.8 歌词改版合并构建并 ad-hoc 签名 0.15.1.9 macOS `JlocalMusic.app` 覆盖桌面（不生成 dmg、不 commit/push）

### 🌈 平面歌词去纯黑 + 平面特效第三模式（0.15.1.8）

- **平面歌词不再使用纯黑背景**：新增 `src/utils/lyricsPalette.ts` 的 `buildFlatLyricsPalette(bgColor, accent)`，把专辑封面主色 HSL 明度规范到 20%–45% 区间并混入强调色，派生 `canvas / panel / band / dock / overlay` 五个专辑色；Win 平面版移除 `#06070a` / `#080a0d` / `#07080c` 纯黑底、`rgba(5,6,10,0.42)` 压暗层与黑色封面 hover 遮罩，歌词舞台、顶栏、底栏、播放条与左侧封面区全部改为可辨认的专辑色块，非法颜色回退到有效深蓝灰
- **第三套歌词界面（平面特效）**：`ImmersiveLyricsStyle` 扩展为 `'classic' | 'windows' | 'flat-fx'`，右上角圆点从两个增加到三个（原版 / Win 版 · 平面 / 平面特效）；`lyricsStyle.ts` 持久化校验、操作日志与 `LyricsView` 渲染分支同步支持，平台默认偏好不变
- **平面特效视觉**：沿用非黑专辑色平面色板、左封面 + 右歌词 + 底播放条布局；新增半调网点、慢速横移的平涂斜色带、封面背后慢转虚线轨道与静态外环；歌词改为左对齐 + 行序号列表（当前行显示 `NOW SINGING / 05 — 11`）；当前播放行放大为 `字号 × 2.8`（40–104px），叠加强调色实心回声 + 1px 强调色描边回声 + 白到强调色扫光 + 三段式进度下划线，行切换带轻 skew 入场；暂停时暂停扫光 / 漂移 / 滑带 / 轨道，`prefers-reduced-motion` 关闭全部动效
- **专辑色板复用**：`LyricsView` 统一计算 `flatPalette` 并传给 `LyricsWindowsImmersive`（新增 `variant: 'flat' | 'fx'` 与 `palette` props），平面与平面特效共用同一套非黑专辑色，标题 / 标签 / 边框做对比度上调
- **验证与交付**：新增 `lyricsPalette.test.ts`（2 项）、`lyricsStyle.test.ts` 的 `flat-fx` 持久化断言、`LyricsView.test.tsx` 第三圆点切换与恢复测试；前端 49 文件 486 项测试、`npm run check` 全绿；临时 Vite + Playwright 预览验证 1600×1000 与 900×600 的平面 / 平面特效两套效果；实现于 0.15.1.8，与 0.15.1.9 修复合并构建并 ad-hoc 签名 macOS `JlocalMusic.app` 覆盖桌面（不生成 dmg、不 commit/push）

### 🎨 放大歌词视觉改版（0.15.1.7）

- **风格切换改为右上角圆点**：`LyricsView.tsx` 新增 `IMMERSIVE_STYLE_OPTIONS` / `renderImmersiveStyleDots()`，在右上角（原版顶部与歌曲名同行、Win 版顶栏右侧）用一排小圆点切换歌词界面风格，当前格式圆点使用专辑强调色并放大；保留原有 `aria-pressed` 与按钮无障碍名称，后续新增歌词格式只需继续往选项数组加点
- **原版保留并精简控制**：原版沉浸歌词继续保留黑胶舞台、模糊封面、专辑色柔光与毛玻璃质感；右下角只保留字号控制组，风格圆点与退出按钮集中到右上角
- **Win 版重做为纯平面设计**：整体重写 `LyricsWindowsImmersive.tsx`，移除拟物玻璃、模糊封面、渐变、胶片颗粒、外发光与投影；改为实色专辑底色 + 压暗层 + 左上 / 右下专辑强调色平涂色块 + 1px 分割线，封面使用直角并配右下错位实色方块，歌曲信息左对齐纯文本，快捷操作 / 进度条 / 按钮 / 顶栏与底栏 dock 全部改为小圆角矩形扁平控件
- **当前播放行超大显示**：Win 版歌词仅当前行放大为 `字号 × 2.6`（38–96px 钳制，默认约 62px），其余行缩小为 `字号 × 0.7`；当前行使用特粗字重 + 专辑色偏移回声 + 白色渐变专辑色扫光（暂停时暂停动画，`prefers-reduced-motion` 下关闭），配色随专辑封面提取的 `accent` 实时变化
- **平面版布局与滚动**：Win 版顶栏（52px，含 LYRICS / 当前行号 / FLAT 与底部进度线）与底栏（40px 提示条）改为文档流内独立占位，歌词只在其间的独立视口裁切，配合 `lyrics-flat-fade` 上下渐隐，900×600 小窗口下不会出现歌词压在栏边的问题
- **验证与交付**：前端 48 文件 483 项测试、`npm run check` 全绿；临时 Vite + Playwright 预览验证 1600×1000 与 900×600；0.15.1.6 与 0.15.1.7 合并构建并 ad-hoc 签名后覆盖桌面 `JlocalMusic.app`（不生成 dmg、不 commit/push）

### 🔥 细节交互修复（0.15.1.6）

- **随机热播图标**：`PlayModeIcon` 的 hot 模式不再叠加随机交叉箭头，改为单一火苗图标（`Flame`，填充 currentColor），底栏与 mini 模式同步生效
- **「回到当前播放」按钮遮挡**：用户手动滚动歌词时出现的浮动按钮加上 `z-30` 与阴影；原版沉浸歌词从 `right-8 bottom-16` 抬到 `bottom-28`，完整避开右下角竖排的风格 / 字号控制组与底部渐隐；正常歌词页与 Win 版同步提高层级
- **mini 窗口尺寸记忆**：`useMiniWindow` 把用户拖拽后的正方形边长保存到 `localStorage`（`jlocal:mini-window-size`），下次进入 mini 直接使用上次尺寸；非正方形校正后的边长同步保存，非法值回退默认 320
- **验证与交付**：新增 / 更新 2 项 `useMiniWindow` 持久化测试与热播图标断言，前端 48 文件 483 项测试、`tsc` / `eslint` / `prettier` 全绿；本迭代完成编码与测试，未单独打包，与 0.15.1.7 视觉改版合并构建并覆盖桌面 `JlocalMusic.app`（不生成 dmg、不 commit/push）

### 🔗 操作逻辑联通与队列体验修复（0.15.1.5）

- **队列恢复与来源上下文**：`playQueueStore` 持久化 `queue / originalQueue / currentIndex / queueSourceKey`；`restoreLastSong` 优先用快照按 path 对账恢复（保留专辑 / 歌手 / 歌单 / 历史来源、自定义顺序与随机洗牌），无快照时按 `queueSource + queueSourceKey` 重建并过滤隐藏歌曲；`clearQueue` 与暂停态删除当前曲同步 `lastSongPath`；`isSameTrackSet` 改为 path 计数多重集合比较，新增 `isSameTrackOrder`，顺序模式下列表重排后同步最新队列顺序，随机模式只更新 `originalQueue`
- **空队列与预填队列**：无当前曲但队列已有歌曲时 `togglePlay` 从队列第一首开始播放（不再重新随机覆盖预填队列）；队列面板空状态文案改为引导右键「加入播放队列 / 下一首播放」
- **全局隐藏口径**：歌单详情过滤隐藏歌曲，数量 / 总时长 / 播放队列均基于可见歌曲并区分「歌单为空」与「歌曲都已隐藏」；后端 `get_playlists` 的 `song_count` 子查询排除 `hidden_songs`；设置页与已隐藏页文案统一说明全局过滤口径
- **播放队列面板**：改用 `@tanstack/react-virtual` 虚拟滚动，移除 200 首硬截断；高亮改按 `currentIndex`（重复歌曲不再多行高亮）；打开 / 切歌自动滚动到当前曲；`role="dialog"` + Esc 分层关闭；行首拖拽手柄调用 `moveInQueue` 调整顺序；新增 QueuePanel 测试
- **键盘与 Esc 分层**：新增 `useEscapeLayer`（模块加载即注册 window capture 的 LIFO 栈，消费后阻止穿透），迁移右键菜单 / 快捷键帮助 / 确认框 / 歌单弹窗 / 歌单选择浮层 / 歌曲多选 / 专辑歌手详情 / 歌单详情 / 歌词页 / 队列面板；全局 Space 在按钮 / 链接 / 菜单项等交互控件上让路，并改为仅在自身处理时 `preventDefault`（避免阻断按钮原生 Space 激活）；`Cmd+F` 当前页没有可搜索列表时 toast 提示；设置页输入框内 Esc 先失焦再退出设置；快捷键帮助文案同步
- **详情页搜索**：专辑 / 歌手 / 歌单详情页内新增搜索框（300ms 防抖、`Cmd+F` 聚焦、拼音匹配与高亮、显示「匹配 X 首」、区分无结果空状态），按详情上下文重置搜索词
- **沉浸歌词快捷操作**：原版与 Win 版信息卡新增喜欢 / 隐藏 / 加入歌单 / 下一首播放四个快捷按钮（复用底栏喜欢时一并取消隐藏的逻辑）
- **语义提示与操作反馈**：歌单「播放全部」按钮明确标注随机起点，我喜欢 / 专辑 / 歌手「播放全部」标注按当前排序从第一首开始；`AddToPlaylistPanel` 按 `addSongsToPlaylist` 实际新增数量提示（0 新增 / 部分重复 / 已在歌单中），「我喜欢」已喜欢歌曲不再误报成功
- **验证与交付**：前端 48 文件 481 项测试、`tsc` / `eslint` / `prettier` 全绿；后端 198 项测试通过（1 项联网手动验收 ignored）、`cargo fmt --check` 通过；构建并 ad-hoc 签名后覆盖桌面 `JlocalMusic.app`（不生成 dmg、不 commit/push）

### ✨ 放大歌词视觉优化

- 全屏放大歌词（原版 + Win 版）改为更克制的玻璃舞台：保留模糊封面背景与专辑色光晕并加强暗角层次，新增轻微胶片颗粒；移除细网格、点阵、斜切玻璃面与多条斜向玻璃带，仅保留少量远景圆弧和一条装饰线
- 原版：黑胶舞台升级为单层错位玻璃底片 + 双环轨道（暂停时停止旋转），封面圆角 34px 并强化边框 / 阴影 / 高光；顶部信息条显示 `LYRIC FLOW` 与播放状态、当前行 / 总行数，下方新增专辑色细进度线；当前行胶囊改为专辑色渐变 + 描边 + 外发光 + 左侧竖条，并在顶 / 底增加柔和遮罩隔开歌词区
- 原版信息卡、底栏、原版 / Win 版切换与字号控制统一为毛玻璃材质；底栏加宽到 `min(740px, 54vw)`，播放键增加内高光与阴影
- 矮窗口（高度 ≤ 700px 且宽度 ≥ 760px）下把原版 / Win 版切换与字号控制移到左下，避免与底栏 / 歌词区重叠
- Win 版：背景补上左上 / 右下专辑色柔光、暗角与胶片颗粒；封面、歌曲信息卡与底部播放 dock 升级毛玻璃 + 专辑色光条，顶部增加进度线，上下边缘加渐隐遮罩并同步升级当前行高亮
- 窗口尺寸变化（如从 1600×1000 缩到 900×600）时通过 `ResizeObserver` 重新居中当前歌词行，避免高亮行偏移出可视区

### 🔃 排序整理

- 移除歌曲列表的「更多排序」胶囊栏（时长 / 最近添加 / 最近播放 / 专辑曲序），不再读取旧的 `added / played / track` 排序持久化值，排序统一收口到表头
- 修复最右侧时长图标点击不排序：本地音乐、我喜欢、隐藏歌曲、播放历史、歌单详情、专辑 / 歌手详情全部传入 `onDurationSort / durationSort`，时钟图标增加 `aria-label="按歌曲时长排序"`
- `useSongSort` 精简为标题 / 歌手 / 专辑 / 喜欢 / 播放次数 / 时长六种互斥排序，保留专辑与歌手排序的曲目号二级排序

### 🖼️ 歌手头像

- 歌手网格与歌手详情优先使用在线歌手图：按歌手名匹配网易云音乐公开搜索歌手图，下载 300×300 并压缩为 JPEG 缓存到主音乐文件夹下的 `.jlocal/artist_avatars/`（开发迭代 0.15.1.2 起；旧版应用数据目录缓存按需迁移）
- 后端新增 `artist_avatar.rs` 与命令 `get_artist_avatar`，通过系统自带 `curl` 请求（参数全 ASCII，macOS / Windows 10+ 通用），支持别名 / 标点归一化匹配，避免用错歌手照片
- 前端新增 `useArtistAvatar`：按歌手名缓存、并发上限 4、in-flight 去重；离线 / 未匹配 / 未知歌手返回 null
- **缺图回退（0.15.1.3）**：在线歌手图优先级最高；`CoverArt` 始终加载专辑封面作为兜底，歌手头像为 null 时回退到之前的专辑封面（旧版行为），专辑封面也没有时才显示主题色占位图标；移除歌手首字占位分支
- 歌手详情左侧头像改为圆形并与网格头像共用同一数据源
- **缓存位置（0.15.1.2）**：`get_artist_avatar` 改为根据数据库 `music_folder` 解析缓存目录到 `<主音乐文件夹>/.jlocal/artist_avatars/`，与 `music.db` 同处隐藏目录，随主音乐文件夹整体备份 / 迁移、不占项目目录或应用包体积；旧 `%LOCAL_DATA_DIR%/artist_avatars/` 缓存首次读取时复制到新位置；主音乐文件夹未配置时临时回退旧目录

### 🧪 验证

- 前端 44 文件 450 项测试通过（新增歌手头像优先 / 缺图回退专辑封面 2 项），`tsc` / `eslint` / `prettier` 全绿；后端 198 项通过（1 项联网手动验收 ignored），`cargo fmt --check` 通过；0.15.1.4 放大歌词视觉优化仅改前端，`tsc` / `eslint` / `prettier` 与 44 文件 450 项测试通过；未打包。

## v0.15.0 (2026-12-20)

> 新增「随机热播」播放模式；歌单「播放全部」随机起点。

### 📦 macOS 导出

- 构建并导出 `JlocalMusic.app` 到桌面（`/Users/jz/Desktop/JlocalMusic.app`），Info.plist 版本号 `0.15.0`；不生成 dmg / Windows 包

### 🔥 随机热播模式

- 播放模式由三档扩展为四档：**顺序播放 → 单曲循环 → 随机播放 → 随机热播 → 顺序播放**（底栏 PlaybackControls 与 mini 模式共用）
- 图标：随机交叉箭头 + 右上角火苗，激活时沿用主题色高亮
- 权重规则：
  - 播放次数 ≤ 50：基础权重 1 份
  - 播放次数 > 50 且 ≤ 200：权重 2 份
  - 播放次数 > 200：权重 3 份（封顶）
- 算法：不放回加权随机排列（Efraimidis–Spirakis，key = U^(1/weight) 降序），按 `libraryStore.playCounts` 读取每首歌播放次数；当前歌曲固定第一位，其余歌曲按权重随机排序；随机热播模式下切歌沿加权随机队列播放，Gapless 预解码与上一首 / 下一首逻辑同步生效
- 切换模式：从其他模式切入随机热播时按权重重排当前队列；离开随机 / 随机热播回到顺序播放时恢复原始队列顺序
- 文字提示：按钮悬停显示「随机热播」；持续停留超过 0.5 秒后追加解释「增加高播放次数歌曲的权重」（`Tooltip` 组件新增 `description` / `descriptionDelay`，mini 模式也改用自定义 Tooltip）

### 🎲 歌单「播放全部」随机起点

- 歌单详情点击「播放全部」时，从当前歌单（按当前排序）中随机选一首作为播放起点，不再每次重复播放排序第一首
- 播放队列仍包含完整歌单歌曲；在顺序模式从随机起点继续播放，在随机 / 随机热播模式继续按对应随机逻辑播放

### 🧪 验证

- 前端 **43 文件 444** 项测试通过，`tsc` / `eslint` / `prettier` 全绿
- 新增 `hotShuffle.test.ts`、`PlaybackControls.test.tsx`，扩充 `playQueueStore.test.ts`、`Tooltip.test.tsx`、`MiniPlayerView.test.tsx`、`PlaylistsView.test.tsx`
- 后端无改动（192 项测试保持通过）
- 按要求未生成 app / dmg / Windows 包

## v0.14.0 (2026-12-20)

> 体验优化：歌词页专辑区位置、标题栏「正在播放」快捷定位、播放历史置顶当前歌曲、表头图标悬停文字提示。

### 🎵 歌词界面专辑区

- 标准歌词页左侧专辑区宽度由 35% 调整为 37%，最小宽度 344px 且不被压缩；内边距改为左 40px / 右 20px
- 封面居中位置整体向右移动，窗口缩小（最小宽度 900）时专辑封面不再贴左或被裁切

### 📍「正在播放」快捷定位按钮

- 新增通用按钮 `NowPlayingButton`（标题栏文字按钮，详情页顶部栏紧凑图标按钮），无正在播放歌曲时禁用并显示悬停提示
- 接入范围与行为：
  - **本地音乐 / 我喜欢 / 隐藏**：滚动当前歌曲列表到正在播放歌曲并居中，目标行短暂脉冲高亮；歌曲不在当前筛选结果时文字提示
  - **播放历史**：滚动到置顶的正在播放歌曲
  - **专辑 / 歌手网格**：按当前浏览方式（歌手 / 专辑）滚动到当前播放歌曲所属歌手或专辑卡片并高亮
  - **专辑 / 歌手详情、歌单详情**：滚动歌曲列表到正在播放歌曲所在行并高亮；不在该集合时提示
  - **歌单列表**：调用新增命令 `get_playlists_for_song` 查找包含当前歌曲的歌单，滚动到对应歌单卡片并高亮；没有归属歌单时提示
- `SongList` 改为 `forwardRef` 并暴露 `scrollToPath / scrollToIndex`，供各视图居中滚动与短暂脉冲高亮（动效仅修改 `box-shadow` 与 `background-color`，不触发布局重排）

### 📜 播放历史置顶

- 播放历史第一行固定显示当前正在播放的歌曲（即使尚未写入历史也立即显示播放指示）
- 自动剔除历史中同路径旧记录，避免当前歌曲重复出现；无正在播放歌曲时保持原历史顺序与计数

### 💬 表头图标悬停提示

- 歌曲列表表头新增文字反馈：添加歌单、我喜欢、隐藏歌曲、从歌单移除、歌曲时长 · 点击排序
- 「正在播放」快捷按钮、歌单 / 专辑卡片定位高亮均有可见反馈

### 🧪 验证

- 后端 **192** 项测试通过（新增 `get_playlists_containing_song` 查询单测），`cargo fmt --check` 0 diff
- 前端 **41 文件 431** 项测试通过（新增 NowPlayingButton、HistoryView、SongList 定位、AlbumsView / PlaylistsView 定位用例），`tsc` / `eslint` / `prettier` 全绿
- 按要求未生成 app / dmg / Windows 包

## v0.13.0 (2026-12-20)

> 承接 v0.12.0：按用户从 1–10 建议里勾选的 **2、3、4、5、6、8、10** 补齐排序、批量操作、搜索、跨平台备份恢复、歌词偏移、托盘核验与大曲库扫描控制；建立项目功能与逻辑文档。

### 📊 排序补全

- **表头时长排序**：歌曲列表表头时钟图标可点击，短到长 → 长到短 → 默认
- **更多排序**：列表顶部新增胶囊行，提供「时长 / 最近添加 / 最近播放 / 专辑曲序」四个维度
  - 时长：按音频时长，相同按标题
  - 最近添加：优先源文件修改时间 `file_mtime`，缺失回退入库时间 `created_at`；后端 `songs` 表新增可选取字段并同步生成 TS 类型
  - 最近播放：新增后端查询 `get_play_last_played` 返回每首歌上次播放时间，未播过排在最后
  - 专辑曲序：新增迁移 `20240101000022_add_song_track_number.sql` 保存标签曲目号，缺失时从文件名前缀（`01 - 歌名`、`1. 歌名`、`01_歌名`、`01 歌名` 等）解析；先按专辑分组再按曲目号排序
- 所有排序维度互斥，切换任一维度会重置其余维度；带有稳定的二级排序

### ☑️ 批量操作补全

- 多选工具栏新增「全选 / 取消全选」「反选」「清空选择（保留多选模式）」
- 原来的批量喜欢 / 取消喜欢 / 隐藏 / 恢复 / 加入队列 / 加入歌单 / 移出歌单保持可用

### 🔍 搜索增强

- 搜索支持空格分词多关键词 AND、可跨字段命中（如「周杰伦 晴天」分别命中歌手与歌名）
- 搜索结果直接命中的文字按字符区间高亮；仅拼音 / 首字母命中时整段轻量高亮
- 单字母拉丁查询按整词匹配（避免 `song a` 中的 `a` 误中 `Album`）；`ü` 与 `v` 输入互通
- 列表头部存在搜索词时显示「匹配 X / 共 Y 单位」

### 💾 跨平台曲库备份恢复（Windows ↔ macOS）

- 备份 schema 升至 2，新增副文件夹记录（名称 + 目标路径）；仍兼容读取 schema 1 备份
- 恢复流程改为两步：先预览备份（版本、导出时间、歌曲 / 歌单 / 喜欢数量、旧主文件夹与旧副文件夹），再开始恢复
- 用户手动为新主文件夹与每个旧副文件夹选择新位置；当前曲库有同名 / 同路径副文件夹时自动预填
- 恢复时校验主 / 副目录、扫描新文件夹，副文件夹若在新主目录外自动创建符号链接 / Windows junction
- 按「最长旧根优先」把旧路径相对映射到新根（支持跨 Windows 盘符 / 跨 macOS 路径 / 旧副文件夹 → 新副文件夹），还原喜欢、隐藏、隐藏覆盖、歌单、播放次数与播放历史，并提示匹配 / 未匹配数量

### 🎤 歌词偏移微调

- 新增共享偏移状态（localStorage `jlocal:lyrics-offset-ms`，范围 ±5 秒，步进 0.5 秒），底栏单行歌词、mini 三行歌词与歌词页统一使用
- 歌词页右键字号浮层新增「提前 0.5s / 归零 / 延后 0.5s」及当前偏移显示
- 当前行索引按偏移换算；点击歌词行跳转时补偿偏移，跳转后定位准确

### ⚡ 大曲库扫描与封面缓存

- 新增命令 `cancel_scan`：扫描进度条旁显示「取消扫描」按钮，取消后提示「已取消扫描」并刷新当前曲库，不作为失败处理
- 封面缩略图缓存新增 256MB 上限：扫描结束清理孤儿缩略图后按最近使用时间淘汰最旧文件

### 🧰 托盘与文档

- 核对系统托盘菜单（显示主窗口 / 播放暂停 / 上一首 / 下一首 / 退出）与圆角托盘图标测试
- 新增 `docs/FEATURES_AND_LOGIC.md`：记录项目基本功能、关键数据流、前后端模块职责、平台差异、开发命令与按版本变更记录
- 版本号更新至 v0.13.0（未打包，按要求等待明确指令）

### ✅ 验证

- 后端 **191** 项测试通过，`cargo fmt --check` 0 diff（`ts-rs` 对既有 `skip_serializing_if` 属性有 4 条解析提示，不影响生成结果）
- 前端 **39 文件 421** 项测试通过，`tsc` / `eslint` / `prettier` 全绿
- 未生成 macOS app / dmg / Windows 包

## v0.12.0 (2026-12-20)

> 承接 v0.11.2：补齐曲库备份 / 迁移、系统集成与播放增强三组长期任务，设置页新增「播放」「系统集成」「曲库维护」卡片。

### 🗂️ 曲库备份、缺失歌曲与文件夹监听

- **曲库备份 / 恢复**：设置 → 曲库维护可导出歌单、喜欢、隐藏、播放次数、播放历史与取消隐藏覆盖为 JSON；恢复时先扫描当前曲库，按完整路径 → 旧相对路径 → 唯一文件名 / 父目录名重新匹配，并提示匹配 / 未匹配数量
- **缺失歌曲重定位**：检查数据库中存在但磁盘上已不存在的歌曲；选择新目录后按相对路径 → 唯一同名文件 → 父目录名匹配，单事务迁移喜欢 / 歌单 / 播放次数 / 历史 / 隐藏记录；新目录在主文件夹外时自动登记为副文件夹链接（Windows junction 失败会正确报错）
- **自动监听音乐文件夹**（可选开关，默认关闭）：每 10 秒计算主目录与副文件夹的目录指纹（只哈希目录路径 + 目录 mtime，不逐个 stat 文件），变化后去抖 1.5 秒确认，再复用增量扫描并广播 `scan_complete` 让前端自动刷新

### 🖥️ 系统集成

- **系统媒体键与「正在播放」**：macOS 通过 MediaPlayer 框架接入锁屏 / 控制中心 / 耳机线控 / 键盘媒体键；Windows 通过 SMTC 接入；支持播放 / 暂停 / 停止 / 上一首 / 下一首 / 拖动进度，前端同步标题、歌手、专辑、时长、位置与播放状态
- **系统托盘**：菜单提供显示主窗口、播放 / 暂停、上一首、下一首、退出；设置页可开启「关闭窗口时最小化到托盘」
- **开机自启**：设置页一键开关；macOS 写入 `~/Library/LaunchAgents/com.jlocalmusic.app.plist`，Windows 写入 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`，Linux 写入 autostart desktop 文件
- **音频文件关联**：`tauri.conf.json` 声明 mp3 / flac / wav / m4a / aac / ogg / opus / dff / dsf；macOS 处理 `RunEvent::Opened`，Windows / 单实例通过命令行参数转交；曲库外文件走 `play_external_file` 直接播放，不写曲库播放次数与历史

### 🎵 播放增强

- **Gapless 无缝播放**：播放中预解码下一首，距离结尾 0.8 秒时按剩余时长精确调度 kira 延迟启动；暂停取消已调度项，恢复 / seek / 切换选项后前端自动重新预解码；无缝切歌后广播 `gapless_advanced`，前端同步队列索引、历史结算、播放次数与系统媒体信息
- **ReplayGain 响度对齐**：读取 ReplayGain Track / Album 标签修正输出增益（专辑标签缺失回退曲目标签，无标签保持原音量），增益限制在 [-24, +12] dB；设置页三档切换
- **音频输出设备选择**：设置页列出可用输出设备并支持刷新；切换前先解码当前曲目再替换 AudioManager，从原位置在新设备恢复播放 / 暂停态；保存的设备启动时不可用会自动回退系统默认

- **本地列表播放次数排序**：点击「播放次数」表头可在默认顺序 → 播放次数从多到少 → 从少到多之间切换（带方向箭头，状态按视图持久化）；默认档不依赖播放次数，播放计数变化不会重建列表数组导致多选丢失
- **界面缩放范围收敛**：五档倍率调整为 0.7× / 0.85× / 1.0× / 1.15× / 1.3×（原 0.625×–1.5×），最小 / 最大更适中
- **专辑 / 歌手详情封面可点击播放**：详情信息头左侧封面改为按钮，点击效果与「播放全部」一致；悬停出现主题色播放浮层与封面轻微放大，按下回弹，并提供悬停文字提示
- **搜索支持拼音**：本地 / 我喜欢 / 隐藏 / 历史 / 专辑 / 歌手 / 歌单搜索框支持拼音全拼、带空格全拼与首字母匹配中文内容（如 `qingtian`、`qing tian`、`qt`、`zjl`），原有中文与英文子串匹配不变；按原文本缓存拼音结果，避免重复计算

### ✅ 验证

- 后端 **188** 项测试通过，`cargo clippy --all-targets` 0 warning、`cargo fmt --check` 0 diff
- 前端 **39 文件 410** 项测试通过，`tsc` / `eslint` / `prettier` 全绿
- 说明：Windows 端 SMTC / 注册表自启 / junction 代码本机无 Windows 环境，未做真机编译验证；未生成任何安装包（按要求等待明确指令）

## v0.11.2 (2026-12-20)

> 承接 v0.11.1：新增持久化日志、前端错误上报与一键导出诊断 —— 遇到闪退 / 卡死 / 行为异常时，可以把现场信息打包发给助手定位。

### 🩺 故障诊断

- **持久化日志文件**：日志写入应用数据目录的 `logs/jlocal.log`，启动最早阶段即打开并写入会话分隔头；单文件超过 5MB 自动轮转一份 `.1` 备份；单条日志限长，防止异常长消息撑爆文件
- **panic 与前端错误留痕**：安装 panic hook，panic 位置、消息与 backtrace 写入日志；前端全局 `error` / `unhandledrejection`、ErrorBoundary 崩溃、操作失败经 `log_frontend` 上报（2 秒去重、每分钟最多 30 条限流，静默失败不影响主流程）
- **设置页「导出诊断」**：一键把内存日志、持久化日志、前端操作日志与最近 3 份 macOS 崩溃报告导出到桌面（失败回退下载目录 / 日志目录），并提示导出路径
- **日志页显示日志文件路径**：当前 `jlocal.log` 路径与轮转说明直接可见
- **ErrorBoundary 增加「复制错误信息」**：错误名、消息、堆栈、组件栈与时间一键复制
- **本机一键收集脚本**：`scripts/collect-diagnostics.sh`（`npm run diagnostics`）收集系统信息、进程、应用版本、日志与崩溃报告到带时间戳的目录并打包 zip

### 📈 验证

- 后端 **167** 项 Rust 测试通过，`cargo clippy --all-targets` 0 warning、`cargo fmt --check` 0 diff
- 前端 **36 文件 378** 项测试通过，`tsc` / `eslint` / `prettier` 全绿
- 版本号更新至 **v0.11.2**

## v0.11.1 (2026-12-20)

> 承接 v0.11.0：修复 Windows 多开、Windows 副文件夹残留与 macOS 窗口缩放卡死，并为放大歌词新增适配 Windows 原生标题栏的第二套界面。

### 🐛 修复

- **Windows 重复启动多个实例**：接入 `tauri-plugin-single-instance` 单实例锁（最先注册）；再次双击启动时，新进程把启动事件交给已运行实例后退出，已运行实例的主窗口从最小化恢复、显示并聚焦
- **Windows 副文件夹显示 `unknown` 且删不掉**：统一只把 `file_type().is_symlink()` 判定为副文件夹链接（普通目录 `.jlocal`、`转换ncm` 不再被误判）；读取链接目标失败时不再回退 `unknown`；删除时按 `is_symlink_dir()`（junction → `remove_dir`）/ `is_symlink_file()`（`remove_file`）处理，普通目录直接拒绝，避免误删或残留
- **macOS 用一段时间后窗口无法放大缩小**：根因是 `NSWindow` 的 `resizeIncrements` 被历史 `contentAspectRatio` 调用破坏为 `(0,0)`，拖拽缩放时 AppKit 算出 NaN frame 抛 `NSInternalInconsistencyException`；新增 `window_health` 模块在启动和切回正常模式时自检并恢复 `(1,1)`，mini 窗口尺寸更新加入有限数 / 正数校验与进出竞态保护

### 🌌 放大歌词双界面

- **原版 / Win 版切换**：放大歌词右下角字号减 / 加按钮旁新增「原版 | Win 版」切换组，选择持久化；Windows 默认 Win 版，macOS 默认原版
- **Windows 适配版**：为带原生标题栏的 Windows 窗口单独设计——顶部信息条（沉浸歌词 + 歌名 + 退出）、左侧无装饰大封面与专辑色信息卡、右侧干净圆角歌词面板（顶部行数、底部手势提示、专辑色高亮行与左侧色条）、底部内嵌播放条；去掉旋转黑胶、斜切玻璃带、光晕与点阵，全 flex 布局在 900×600 最小窗口下不互相遮挡；动效只用 opacity / transform
- 原版布局保留不变，仅将底栏宽度略收窄为 `min(760px, 62vw)` 以给右下角竖排的风格切换让位

### 📈 验证

- 后端 **163** 项 Rust 测试通过，`cargo check` 通过
- 前端 **35 文件 373** 项测试通过，`tsc` / `eslint` / `prettier` 全绿
- 版本号更新至 **v0.11.1**

## v0.11.0 (2026-12-19)

> 承接 v0.10.2：专辑与歌手默认按歌曲数排序，歌曲列表新增独立歌手名排序，补齐批量多选、三行 mini 歌词与加入歌单浮层的交互细节。

### ✨ 新功能

- **专辑页默认优先显示歌手**：每次打开先落在「歌手」浏览，页签顺序为歌手 > 专辑；专辑与歌手默认按歌曲数从多到少排序，数量相同先按歌手名、再按专辑名排序
- **歌曲列表新增「歌手名」排序**：表头独立按钮，点击在升序 / 降序 / 默认之间切换，不再混在标题排序的循环里；歌曲数 / 标题 / 歌手名 / 专辑排序互斥
- **歌曲列表批量选择**：表头「多选」进入多选模式，整行点击勾选；普通模式悬停行首复选框、⌘/Ctrl 单选、Shift 连选也可用；支持批量喜欢、取消喜欢、隐藏、恢复、加入播放队列与加入歌单
- **本地列表显示播放次数**：新增「播放次数」列；后端 `play_song` 成功时累计到 `play_counts`，启动时一次性拉取全部次数（path -> count），播放成功后本地直接 +1，不逐首查询、不增加播放时的等待
- **mini 模式三行歌词**：显示上一句 / 当前句 / 下一句，当前句高亮，长歌词自动换行不再截断
- **mini 模式三档播放模式**：播放模式按钮与正常模式一致，点击按「顺序播放 → 单曲循环 → 随机播放」循环切换，图标分别为三横线 / 带 1 循环 / 交叉箭头，非顺序播放时显示激活底色
- **mini 模式切换动画**：点击 Logo 进入 / 退出 mini 时，旧界面先淡出缩小，中点换层并切换窗口尺寸，新界面淡入（mini 专辑图带轻微过冲回弹）；动画只使用 transform / opacity，并尊重系统「减少动态效果」
- **修复退出原生全屏崩溃**：macOS 27.3 上只要调用过 `NSWindow.setAspectRatio` / `setContentAspectRatio`（即使已经用 `NSZeroSize` 解除），退出系统全屏时 AppKit 会把窗口 frame 算成 `{width, nan}` 并抛 `NSInternalInconsistencyException`；现移除该原生 API 调用，mini 模式的正方形约束改为全平台统一监听 `onResized` + `setSize` 兜底
- **歌词沉浸全屏模式**：歌词页右上角新增全屏按钮，一键展开为覆盖侧栏与底栏的沉浸界面；背景使用专辑封面放大模糊 + 专辑色双层呼吸光晕 + 玻璃白细网格 / 斜切玻璃带 / 大圆弧 / 点阵纹理；左侧封面舞台带错位玻璃底座、同心环与缓慢自转的黑胶唱片，下方为玻璃歌曲信息卡（专辑色均衡器 + 时长）；右侧玻璃歌词卡带「LYRIC FLOW」行数计数、上下渐隐遮罩、贴合文字的专辑色高亮胶囊与底部手势提示；底部迷你播放条含小封面、上一首 / 播放暂停 / 下一首与专辑色进度条；保留歌词字号右键调节、滚轮浏览、点击跳转、点击封面播放暂停，右上角玻璃胶囊按钮或 Esc 返回正常歌词页；入场 / 退场与氛围动效只使用 transform / opacity，尊重「减少动态效果」
- **歌词字号快捷按钮**：正常 / 沉浸歌词界面右下角提供简洁的减号 / 加号按钮直接缩放字号并持久化，隐藏的右键字号菜单保留
- **歌词页歌手 / 专辑可点击**：点击歌手名进入对应歌手详情（合唱歌曲按解析出的每位歌手分别可点），点击专辑名进入专辑详情；正常歌词页与沉浸全屏歌词模式均支持
- **加入歌单浮层**：第一项固定为「我喜欢」，可直接把所选歌曲加入喜欢；滚轮只滚动浮层内的歌单选项，不再带动背后的歌曲列表；取消后保留原选区

### 🪟 Windows 适配

- 新增 `tauri.windows.conf.json`：Windows 使用原生深色标题栏（`theme: Dark`）、非透明窗口（避免 WebView2 透明窗口边框异常），NSIS 简体中文 / 英文安装包（currentUser 安装）
- 字体栈优先 `Segoe UI Variable Text` / `Segoe UI` / `Microsoft YaHei UI`，保持 ClearType 清晰度；`color-scheme: dark` + 隐藏 WebView2 滚动条两端箭头
- 快捷键帮助、侧栏提示与设置页引导按平台显示 `Ctrl` / `Shift`（macOS 仍为 ⌘ / ⇧）
- mini 模式：Windows 不预留 macOS 交通灯左侧留白、不使用透明圆角依赖；全平台统一通过 `onResized` 把窗口拉回 1:1 正方形
- Windows 日志文件名解析兼容反斜杠路径；PATH 查找转换工具自动补全 `.exe/.cmd/.bat`；补全多尺寸 `icon.ico` 应用图标；Windows 跳过仅 macOS 需要的未聚焦 hover 合成
- 生成 0.11.0 Windows 配置但未在本机交叉编译 Windows 安装包（本机为 macOS）

### 🖱️ 交互细节

- 底栏左下角的单行歌词与 mini 模式的小歌词都可点击进入歌词页
- 加入歌单改为贴着按钮的无遮罩浮层，成功后用右下角文字 toast 提示（如「已添加到歌单「通勤」」「已添加到「我喜欢」」），不再在中间弹提示

### 📈 验证

- 前端 **34 文件 365** 测试通过，`tsc` / `eslint` / `prettier` 全绿
- 版本号更新至 **v0.11.0**

## v0.10.2 (2026-12-19)

> 承接 v0.10.1：数据改存音乐文件夹、主题色新增「随专辑」、mini 模式重做为悬浮专辑图，并补齐窗口拖动、未聚焦悬停与播放模式图标等交互细节。

### ✨ 新功能

- **数据存到音乐文件夹**：设置、歌单、喜欢等数据改存到音乐文件夹下的 `.jlocal` 目录 —— 软件更新或重装后仍能读到；首次启动自动从旧位置迁移，旧库保留作备份
- **主题色新增「随专辑」**：主色跟随当前歌曲封面的主色变化，没有封面或封面为灰阶时回退蓝色；色相取自封面，饱和度与亮度对齐预设档位
- **mini 模式改为悬浮专辑图**：窗口缩成一张透明圆角的专辑图，平时只显示封面；鼠标移上去浮出歌名、播放控制与细进度线，双击封面或点展开按钮回到正常模式（每次启动默认正常模式）
- **底栏单行歌词**：底栏显示当前歌词行；左下角封面悬停有轻遮罩反馈，点击进入歌词页
- **专辑页新增「歌手」浏览方式**：合唱歌曲同时归属每位参与歌手
- **行内跳转**：点击歌曲行的专辑名进入专辑详情，点击歌手名查看该歌手的全部歌曲（合唱歌曲每位歌手各自可点）
- **多副文件夹 + 扫描深度提升**：可添加多个副文件夹，深层目录不再漏扫

### 🖱️ 交互

- **窗口拖动范围扩大**：侧栏空白、歌词页与 mini 卡片都能拖，拖动时不再误选文字；可滚动的长列表仍优先滚动
- **底栏按钮反馈增强**：悬停放大、按下回弹并带主题色脉冲环，播放 / 上一首 / 下一首不再只有底色变化
- **未聚焦也有悬停反馈（macOS）**：窗口不是当前激活窗口时，鼠标移到按钮上直接有反应，不用先点一下软件
- **播放模式更直观**：顺序播放改为三横线图标，单曲循环图标内带「1」；提示只显示当前状态，不再写「点击切换为…」

### 🎨 界面

- 设置页：副文件夹并入最上面的「音乐文件夹」卡片；主题色改为一行圆形色块（蓝 / 橙 / 荧光绿 / 自定义取色 / 随专辑），不再显示文字
- 专辑卡片悬停只放大封面，不再出现圆形播放按钮
- 左上角 Logo 改为 JLocal；播放键圆圈略缩小；歌词页去掉左侧叉号；底栏左下角封面去掉「打开歌词」图标，只保留轻遮罩悬停反馈

### 📈 验证

- 后端 **158** 测试通过，`cargo clippy --all-targets` 0 warning、`cargo fmt --check` 0 diff
- 前端 **29 文件 305** 测试通过，`tsc` / `eslint` / `prettier` 全绿

## v0.10.1 (2026-12-19)

> 承接 v0.10.0：新增**专辑视图**与**歌单功能**，并集中处理封面清晰度、加入歌单的操作路径与一批界面细节（圆角层级、对齐、底栏形态、歌词页进出）。

### ✨ 新功能

- **专辑视图**：按「专辑名 + 歌手」聚合，封面网格 + 详情页；支持按专辑名 / 歌手 / 歌曲数排序、搜索、播放整张专辑；隐藏歌曲不参与展示，专辑因隐藏或扫描变化消失时自动回到网格
- **歌单功能**：新建 / 重命名 / 删除歌单，批量加入歌曲（去重、保序），详情页可从曲库挑选歌曲加入、单曲或批量移出；数据落库（`playlists` + `playlist_songs`，外键级联），重启后仍在
- **更方便地把歌曲加入歌单**：每行悬停出现「加入歌单」按钮；任意歌曲行**右键**可「下一首播放 / 加入播放队列 / 加入歌单 / 喜欢 / 隐藏 / 从歌单移除」，在已多选的行上右键作用于整个选区；浮层**贴着按钮弹出**，不再全屏遮挡

### 🖼️ 封面清晰度

- **新增 512px 高清封面档**：专辑 / 歌单卡片与歌词页封面改用该档（此前 200px 的图在 220-300px 的卡片上被放大显示，发糊）
- **列表行内缩略图 56px → 112px**：行内封面是 40 CSS px，Retina 2x 屏需要 80 物理像素，原 56px 一直被放大
- **JPEG 质量按尺寸分级**（80 / 86 / 92），大图改用 Lanczos3 缩放；此前统一用编码器默认质量（约 75），大图有明显压缩痕迹
- 网格卡片封面改为**进入视口才加载**，避免一次性为全部专辑生成高清缩略图

### 🎵 播放与队列修复

- **进度条约 1/6 速推进**：每帧基于被 100ms 节流的进度累加，改为本地时间锚点逐帧推进
- **切歌失败不再污染状态**：播放历史改为新歌播放成功后才结算；失败时回滚队列索引、来源与「上一首」记录
- **清空队列后仍在播放**：清空时同步停止播放并清空当前歌曲
- **队列边界修正**：`currentIndex = -1` 时上一首 / 下一首落点错误、取消随机时凭空选中第一首、「下一首播放」插到队首
- **DSD seek 落点错误**：DSF / DFF 的时间戳单位是跨声道总字节 / 总比特，不能直接当 PCM 帧号；已按抽取倍数与声道数换算，并夹到最后一帧
- **UTF-16 歌词乱码**：新增 UTF-16 LE/BE（BOM 与无 BOM 嗅探）解码
- **音量竞态**：`play()` 改为在句柄锁内读取音量，避免与调音量并发时新音轨以旧音量起播
- **⌘/ 快捷键失效**：热键库按 `event.code` 匹配，`mod+/` 永远匹配不到 `Slash`；改为 `mod+slash` 并集中定义全部热键
- **播放队列面板关不掉**：遮罩与面板包在 Fragment 里导致退出动画不执行，改为两个带 key 的直接子节点
- 另修：搜索词尾随空格导致 0 结果、进度条松手后重复 seek、时长未知时右键快进把进度重置为 0、`duration = 0` 时调用系统媒体进度抛错、`.dsd` 在前端被标为「不支持」

### 🛡️ 数据与扫描

- **占位元数据不再覆盖正确标签**：普通音频元数据提取失败时标记为占位记录
- **封面迁移写盘失败不再清空旧封面**：只有 base64 本身损坏才清空
- **缩略图文件名严格解析**：要求 32 位小写十六进制且恰好三段，避免误删缓存目录里的外来文件
- **副文件夹只接受目录**：此前可把文件登记为二级文件夹
- **播放历史同秒排序稳定**：追加按记录 id 倒序

### 🖥️ 界面

- **整体改用 Material 3 / M3 Expressive 设计语言**：shape / motion / color role / state layer 统一为设计 token
- **圆角收敛到 5 档**（8 / 12 / 16 / 24 / 28），去掉 14 / 18 / 20 等中间值；修复全局焦点样式强制 4px 圆角、导致胶囊按钮聚焦瞬间变方角的问题
- **对齐修正**：详情页返回按钮与内容左边缘对齐、卡片文字与封面左边缘对齐、列表骨架屏与真实行同网格（加载完成不再横向跳动）
- **底栏改为整条铺满的直角长条**；播放 / 暂停键改为圆形；播放模式按钮只留图标；所有图标按钮增加悬停文字提示
- **歌词页**：退出改为淡出动画（不再瞬间消失），左边缘改为悬停浮现的返回箭头
- **边缘随专辑变色**：侧栏与底栏跟随当前专辑主色，亮度比内容区低一档

### 📈 验证

- 后端 **158** 测试通过，`cargo clippy --all-targets` 0 warning、`cargo fmt --check` 0 diff
- 前端 **21 文件 208** 测试通过，`tsc` / `eslint` / `prettier` 全绿

## v0.10.0 (2026-12-13)

> 承接 v0.9.8：一轮全量缺陷排查后的集中修复，重点在**换曲库/删文件的数据安全**、**播放竞态**与 **NCM 缓存完整性**。功能入口与交互流程保持不变。

### 🔴 数据安全：换曲库与删除文件

- **等价路径不再清空整库**：换音乐文件夹时改为「原始路径 + canonicalize 路径」双形式比较。此前把曲库改成指向同一目录的另一种写法（符号链接、含 `..`、大小写差异）会被判成「完全不同」，整库记录连同喜欢/播放历史被外键级联删除且不可恢复
- **整目录被删的记录不再永久残留**：此前只清理「父目录仍存在」的缺失文件，用户删掉整个专辑目录后记录永远留着（列表可见、播放/收藏/删除却全被路径校验拒绝）。现在若最近存在的祖先仍在曲库根内，即判定为真实删除并清理；外接盘未挂载、或二级文件夹的符号链接目标不可达时（祖先链断在悬空链接上），仍严格保留
- **换曲库清理与扫描串行**：清理改在全局扫描锁内执行，旧扫描不会再把刚删掉的旧目录歌曲写回成幽灵记录

### 🎵 播放与队列

- **解密期间切歌不再被顶掉**：加密歌曲解密可能耗时数秒，此前先点击的歌会在解密完成后「后发制人」覆盖用户最后点击的歌。新增播放请求序号，过期请求直接放弃
- **同一列表内切歌不重置队列**：此前每次单击都会重建队列，shuffle 模式下整队重新洗牌、已播上下文丢失。现在按歌曲集合判断，同一批歌曲只更新当前索引，并同步更新队列来源（随机播放按来源决定候选范围）
- **底栏爱心处理隐藏歌曲**：正在播放的隐藏歌曲点喜欢时同时取消隐藏，否则「我喜欢」列表过滤后看不到它

### 🖼️ 元数据与封面

- **NCM 解析失败不覆盖正确元数据**：占位记录（「无法播放 / 不支持的格式 / 0 秒」）此前会无条件覆盖库里已有的正确标题/歌手/专辑/时长。现在占位记录只刷新封面与增量扫描字段，解析成功后仍可自愈
- **NCM 缓存原子写入**：先写 `.part` 临时文件、`sync_all` 后再 rename，并拒绝 0 字节产物；缓存命中时跳过空文件。半截缓存不会再让播放一直失败且无法自愈
- **批量封面不再回退整图**：缩略图生成失败时不再把原图 base64 塞进 56px 的列表位图，避免一次批量请求放大成几十 MB 的 IPC 负载
- **同目录封面走 canonical 路径**：`cover.jpg` 若是符号链接指向曲库外文件，不再被当作封面读取；候选封面先探测存在性，避免每首歌对数十个候选做 canonicalize
- **歌词读取消除 TOCTOU**：`get_lyrics` 此前校验后仍以原始路径打开音频，与播放命令不一致；改为使用校验返回的 canonical 路径
- **扫描入库数不再虚高**：批量 upsert 失败回退到逐条插入时，先前已计入的批次会随事务回滚，旧逻辑会重复累加，导致「成功入库 N 首」失真
- **批量隐藏只写已入库路径**：`hidden_songs` 不再积累未入库路径，隐藏计数与隐藏列表口径恢复一致

### 🖥️ 界面

- **长列表滚动不再空白**：虚拟列表此前绑定在外层 `overflow-hidden` 容器上（永不滚动），超过「一屏 + overscan」的歌曲滚动后全是空白。改为绑定真正的内层滚动容器
- **播放历史不再出现重复 key**：同一首歌被多次播放时行 key 重复，改用唯一记录 id
- **ESC 清空搜索生效**：改为自定义事件驱动 React 状态。此前直接改 DOM `input.value`，React 19 的 value tracker 认为值未变，受控组件收不到变更

### 📈 验证

- 后端 **140** 测试通过（新增等价路径、整目录删除、悬空符号链接、NCM 原子缓存、占位元数据、回退计数、隐藏口径等回归用例），`cargo clippy --all-targets --no-default-features` 0 warning、`cargo fmt --check` 0 diff
- 前端 **152** 测试通过（新增虚拟列表滚动、搜索清空、队列复用与来源、隐藏歌曲喜欢等用例），`tsc` / `eslint` / `prettier` 全绿

## v0.9.8 (2026-12-03)

> 承接 v0.9.7：内置 NCM 解密并接入播放链路，扫描阶段解析 NCM 元数据与封面；同时修复歌曲行鼠标播放与右下角提示遮挡问题。加密格式处理只在底层，界面不提供任何解锁入口。

### 🎵 NCM 原生播放

- 新增 `ncm2mp3-core` 依赖：播放 NCM 时在底层流式解密到应用缓存目录，再交给现有 kira 播放链路；**不依赖外部 `um`**
- 缓存按「原文件路径 + 大小 + mtime」隔离，文件被替换后自动失效；启动后首次解密时清理超过 30 天的旧缓存
- 播放次数、播放历史仍记录原歌曲路径；界面没有任何解密/解锁提示或入口
- 实测 5 个真实 NCM（51MB ~ 143MB）全部完成解密、解码器探测与 kira 实际播放

### 🏷️ NCM 元数据与封面

- 扫描阶段解析 NCM 头部，入库真实标题、歌手、专辑、时长与内嵌封面（封面落盘为 `file:` token，沿用 v0.9.7 的封面缓存）
- 去掉 NCM 的「文件名 [网易云加密格式]」「无法播放」「不支持的格式」占位信息；仅当头部解析失败时才回退旧逻辑
- 实测：方大同《红豆》解析为标题「红豆」、歌手「方大同」、专辑「The Soulboy Collection」、时长 236.093s，封面成功入库

### 🖱️ 播放交互与提示

- 前端加密扩展名补全（NCM/QMC/MFLAC/MGG 等），NCM 不再显示「不支持」徽标或置灰
- 歌曲行改为**单击播放**（Cmd/Ctrl/Shift 仍用于多选），快捷键说明同步从「双击」改为「单击」
- 右下角提示上移 96px，避开 80px 高的播放栏；喜欢/隐藏提示移除 ❤️/🚫 图标，只保留纯文字

### 🔒 底层工具

- 保留 `um` / FFmpeg 转换能力与内部 IPC 命令，但刻意不在 UI 暴露；NCM 播放不再依赖它
- 所有解密产物只写入应用本地缓存，不进入音乐库扫描范围，不会在界面产生重复歌曲

### 📈 验证

- 后端 **127** 测试通过（新增 NCM 元数据解析、播放缓存、真实解码与 kira 播放用例），`cargo clippy --all-targets --no-default-features` 0 warning、`cargo fmt --check` 0 diff
- 前端 **143** 测试通过，`tsc` / `eslint` / `prettier` / `vite build` 全绿
- 真实 NCM 播放日志确认：`Decrypted encrypted song for playback` → `Playing: ...flac`

## v0.9.7 (2026-12-03)

> 承接 v0.9.6：封面从数据库 base64 大字段迁移到本地文件缓存（启动后台迁移、兼容旧数据），扫描增加全局单飞与取消机制、IPC 只回传统计，并集中清理数据库死列/死字段与前后端死代码。

### 🖼️ 封面存储重构

- **封面落盘，DB 只存短 token** — 新增 `cover_store` 模块：`songs.cover` 从整段 base64 改为 `file:{文件名}`。单张封面最大 5MB，大曲库下 base64 会让 SQLite 膨胀到数 GB，批量取封面时还会把整张原图反复读进内存。歌曲封面按 `md5(path)_mtime.jpg` 命名（源文件替换后自然失效），同目录封面按内容哈希 `shared_{md5(data)}.jpg` 去重；写入使用临时文件 + rename 原子提交
- **启动后台迁移旧封面** — 按每批 20 条把历史 base64 迁移为文件 token，迁移完成前读取侧仍兼容 base64；扫描完成后顺带回收孤儿封面文件（1 小时最小存活期，避免与「刚写入、DB 尚未更新」竞争）
- **修复旧封面迁移在离线曲库上的数据丢失（本次实测发现）** — 原迁移要求读取源文件 mtime，外置盘未挂载时源文件不存在，会被当作「无效封面」直接清空（实测一次启动清掉 9 张）。改为按内容哈希落盘、不依赖源文件是否存在，只有 base64 本身损坏才清空；新增 `migrates_legacy_base64_without_source_file` 回归测试
- **修复列表小封面无 fallback** — `get_song_cover` / `get_song_covers_batch` 在 DB 无嵌入封面时回退同目录 `cover.jpg`/`folder.jpg`，并把结果写回 DB/文件；批量路径同专辑目录只扫描一次（最多缓存 64 个目录），解决「封面图在文件夹里、列表却空白」

### 🔍 扫描可靠性

- **扫描全局单飞** — 新增 `SCAN_LOCK`，启动扫描与设置页「重新扫描」串行执行，避免并发遍历/落库；旧扫描晚到会把刚清理的旧目录歌曲重新写回，形成幽灵记录
- **扫描可取消** — 切换音乐文件夹时 `request_cancel()`，旧扫描在阶段边界退出并释放锁，新扫描随后开始；取消不再广播 `scan_error` 或 `scan_complete`，由新扫描负责最终结果
- **IPC 只回传统计** — `scan_folder`/启动扫描统一返回 `ScanSummary`（normal/encrypted/skipped/metadata_errors/saved/save_failed），不再把含封面的整库 `Song` 列表经 serde + IPC 回传；前端提示区分「发现 N 首 / 入库 N 首 / 写库失败 / 元数据异常」
- 扫描 IPC 超时 5 分钟 → 30 分钟，适配大曲库/NAS 与启动扫描排队
- NCM/QMC 两个微型模块合并进 `constants`（唯一真源），加密扩展名补齐 `qmc2/4/6/8`、`mflac0`、`mgg0/1/mggl`、`mmp4`、`tkm`；删除 `ncm.rs`、`qmc.rs`

### 🗃️ 数据库与数据模型清理

- 迁移 19：drop `hidden_songs.is_auto_hidden`（引入 `unhidden_overrides` 后只写不读）与 `settings.play_mode`（前端 zustand-persist，后端零读取）
- 迁移 20：drop `songs.play_count`（与 `play_counts` 重复计数，前端从未读取；唯一真源保留 `play_counts.count + last_played`）
- `Song` 移除 `is_liked` / `play_count` / `cover` 的 IPC 序列化字段（`cover` 仅后端落库与缩略图使用），`get_songs` 去掉 `liked_songs` LEFT JOIN 与两列查询；点赞状态由前端 `likedPaths` 集合提供
- `get_songs` 排序补 `rowid DESC`，同一秒创建的歌曲顺序稳定
- 播放历史轮转从「每次播放全表 NOT IN 清理」改为每 100 次写一次（最多多保留 99 行），移除播放热路径上的一次万行级删除

### 🛡️ 安全与健壮性

- **缩略图原子写入** — 直接 `File::create + write` 在进程中断时会留下截断 JPEG，而读取侧只判断 `exists()`，之后会一直返回损坏图片；改为临时文件 + rename，并加解码限制（最大 8192×8192、64MB 内存）防 decompression bomb；缩略图目录与封面缓存统一走 `paths::get_local_data_dir`
- **歌词大小上限** — `.lrc` 文件与内嵌歌词均限制 1MB，避免音乐目录中的异常大文件直接吃内存
- **路径白名单补全** — 新增缓存命中的快速路径；链接目标内部继续递归登记（与扫描器 `follow_links(true)` 对齐，消除更深层嵌套链接的「幽灵歌」）；canonical 目录集合去重防环，保留深度上限
- **日志最小化** — 播放日志只输出文件名，不再输出含用户名的完整路径；隐藏/取消隐藏等常规操作降为 debug，减少日志噪音

### 🧹 死代码与工程清理

- 前端删除未使用导出：`formatFileSize`/`formatDate`/`formatDateTime`/`truncate`、`playHistoryListToSongs`、`getSortIcon`、`getTheme`/`getThemePrimary`、`coverCacheKey` 导出、`PlayerState`/`LibraryState` 类型、旧 `ScanResult` 类型；清理 `APP_CONFIG` 与主题中的无用配置、Tailwind/CSS 死规则；移除 `@testing-library/user-event` 依赖
- 后端删除零调用辅助函数（`get_all_supported_extensions`/`get_format_description`）、`Metadata` 的 `bitrate/sample_rate/channels`、`PlayerState.current_path`、`DEFAULT_VOLUME` 等死字段/常量
- 测试按新数据模型重写：`adapters`/`format`/`useSongSort` 等用例精简更新，新增 API 模块测试与封面存储 8 个测试，删除针对已移除字段的过时断言

### 📈 验证

- 后端 **112** 测试通过（新增离线封面迁移回归测试），前端 **143** 测试通过；`cargo clippy --all-targets --no-default-features` 0 warning、`cargo fmt --check` 0 diff、`tsc` / `eslint` / `prettier` 全绿、`vite build` 通过
- 本地实机冒烟：启动迁移/扫描/播放/Seek/暂停恢复/切歌/换音乐文件夹均正常

## v0.9.6 (2026-10-14)

> 承接 v0.9.5：修复上一轮遗留的清理护栏问题与后端功能逻辑隐患，并做一次**死代码清理**（前端旧测试脚手架 + 后端零调用命令 + FTS5 死基建），同时修复「日志面板永远为空」的功能失效。

### 🔴 数据安全与功能修复

- 修复**清理护栏对「选错空目录」完全无效（整库不可恢复删除风险）** — v0.9.5 新增的护栏只判「新路径是目录」，而系统选择器选中的必然就是目录：用户选错一个空目录 → 所有歌曲判为范围外 → 整库记录连同喜欢/播放历史经 FK 级联**永久删光**（音频文件还在，纯数据库数据不可恢复）。护栏升级为「新目录至少含一个可播放音频文件」，并下沉到唯一删除入口 `cleanup_songs_outside_folder`（设置页与启动扫描两个调用点自动覆盖，避免只修调用方、被跳过的清理在下次启动时补删）
- 修复 **日志面板永远显示「暂无日志」（功能失效）** — 设置页有完整的日志查看/筛选/复制功能，但 `app_logs` 表的唯一写入方 `add_log` 命令后端从未调用，tracing 全走控制台 → 表零写入。改为 tracing `LogLayer` 直接捕获事件进**有界内存环形缓冲**（500 条上限，任意 `info!/warn!/error!` 自动进面板，无需逐处插桩）；顺带解决旧方案的**无上限轮转隐患**，并 drop 掉从未有数据的 `app_logs` 表（迁移 16）
- 修复 `get_lyrics` / `hide_songs_batch` / `unhide_songs_batch` 三个命令**绕过统一入口**（D2 修复的漏网点）— 各自直接读 DB 且只判 `Ok(None)`，空串配置时返回误导性的 "Access denied" 而非 "Music folder not configured"。统一改走 `get_music_folder_and_targets`
- 修复**深层符号链接可播放但无法在界面管理** — `get_secondary_folders` 只扫一级、`remove_secondary_link` 只接受单组件名，而白名单递归收集 → `Artist/Album/link` 下的歌曲能播，却无入口移除。改为递归收集（复用白名单的 `MAX_SECONDARY_SCAN_DEPTH`，本轮同时修掉首版未设上限导致的口径不一致）+ 多组件安全删除；修复过程自查出一个**越界删除漏洞**：`symlink_metadata` 只对末段不跟随，中间段是链接时 `link_path` 会落到主目录外，已加「中间段必须真实目录」拦截（+回归测试）
- 修复 `add_secondary_folder` **重名检测对悬空链接失效** — `exists()` 跟随链接，同名悬空链接被判为可用 → `symlink()` 报 EEXIST，用户只看到「创建符号链接失败」且得不到自动改名。改用 `symlink_metadata`
- 修复 **fallback 封面无大小上限** — 嵌入封面有 5MB 限制，但同目录 `cover.jpg` 等直接读入并 base64 入库；改先探大小，超限跳过

### 🧹 死代码清理（删除前经零调用核查）

- **前端**：删除 `mock-api.ts`（357 行，浏览器非 Tauri 环境的假数据脚手架）及 `api/index.ts` 运行时分支，入口改纯 re-export；删除 4 个死类型导出（`BackendPlayerState`/`Metadata`/`PlaybackState`/`ThumbnailInfo`）
- **后端命令**：删除 20 个零调用命令（`search_songs`/`delete_song`/`get_metadata`/`get_metadata_batch`/`get_player_state`/`get_setting`/`get_all_settings`/`check_file_exists`/`is_song_liked`/`is_song_hidden`/`get_hidden_songs`/`get_hidden_count`/`add_log`/`get_error_logs`/`get_log_count`/`get_play_counts`/`get_song_play_count`/`cleanup_nonexistent_songs`/`get_thumbnail_info`/`get_song_cover_full`）及配套 DB 方法、`ThumbnailInfo`、`get_state`/`map_kira_state`、缩略图统计函数；4 个仍有回归测试价值的 DB 方法改为 `#[cfg(test)]`（生产不编译）
- **FTS5 死基建**：删除 `search_songs` + `fts_phrase_query`，迁移 15 drop `songs_fts` 表与 3 个触发器 — 前端搜索走内存过滤，后端这条链路零调用，但每次落库仍在维护没人查询的倒排索引（外部内容表不存歌曲数据，drop 不丢数据）
- **测试修复**：`LyricsView.test.tsx` 的 mock 路径失效（mock 子模块而组件用 default 导出）且 `mockResolvedValue` 被 `vi.restoreAllMocks()` 清掉，此前一直靠已删除的 mock-api 兜底数据掩盖；`libraryStore.test.ts` 存在指向不存在文件的 `vi.mock`

### ⚡ 效率与构建

- 修复 **vite 拆包配置错误（React 本体被拆进 icons-vendor）** — `manualChunks` 对象形态匹配失灵，`react-vendor` 只剩 3.9 kB。改按 `node_modules` 路径精确匹配的函数形态（含 `scheduler`），**入口 main chunk 429.9 kB → 240.9 kB（gzip 133.0 → 73.9 kB，-44%）**，React 运行时独立缓存
- 顺带修复 3 处 clippy 告警与 2 处多余借用

### 📈 测试

- 后端 **119 → 109**（随 FTS5/死代码删除 16 个，新增日志缓冲 6 个、护栏 2 个、嵌套链接 1 个）、前端 **157**；`cargo clippy -D warnings` 0 warning、`cargo fmt --check` 0 diff、`tsc` / `eslint` / `prettier` 全绿、`vite build` 通过

## v0.9.5 (2026-09-23)

> 承接 v0.9.4：对后端做了一次功能逻辑审计（全部 21 个源文件 + 13 个 migration），修复 4 个 🔴 + 9 个 🟠；随后做了一轮**以实测数字驱动**的效率专项优化。

### 🔴 播放与目录功能失效

- 修复 **DSD 文件播放为噪声且约 8 倍速** — `DsdDecoder` 未给 `CodecParameters` 设置 `extra_data`，而 fork 的 `symphonia-codec-dsd` 默认走 PassThrough 模式，返回真实 DSD 比特流（2.8224MHz）。上游 `frame_count()` 仍按 DSD 比特率上报采样率，导致播放速度 8 倍、且无 CIC+FIR 抽取低通 → 输出即刺耳噪声。改为对 DSD 轨道设置抽取比（命中 fork 已实现的 32/64/128/256 四档，输出 88.2kHz），并同步按抽取比缩小帧数
- 修复 **外接盘未挂载时音乐文件夹配置被永久覆盖** — `resolve_music_folder` 把「路径不可达」等同「未配置」，回退到默认目录并**写回数据库**，用户配置的原路径不可恢复。改为只在「空/缺失」时才视为未配置；同时统一 `get_music_folder_and_targets` 的判断，避免写入空串后所有带路径命令返回 "Access denied" 且无自愈路径
- 修复 **删除二级文件夹功能完全失效** — 原实现先把链接 `canonicalize` 到外部真实目标，再要求它在主文件夹内。而二级文件夹的定义就是指向**外部**目录，因此每次删除都必然失败；目标盘未挂载时更是连悬空链接都删不掉。改用 `symlink_metadata`（不跟随链接）判断存在性，安全性由链接名单组件约束保证
- 修复 **首次启动曲库显示为空且永不自动更新** — 启动扫描跑完只写日志、不发任何事件（文档注释声称的 `scan_complete` 从未存在），前端挂载时的一次 `get_songs` 几乎必然早于扫描结束（空库时毫秒级返回）。新增 `scan_complete` / `scan_error` 事件，在**落库之后**广播，前端据此重新拉取

### 🟠 后端逻辑

- **两份扫描实现已分叉** → 抽出 `scanner::scan_and_persist`（清理 → 扫描 → 落库 → 回收缩略图 → 广播）供启动扫描与设置页扫描共用。启动扫描此前**没有**缩略图回收（导致该功能几乎不执行），设置页则漏了自动隐藏加密歌曲。顺带修复一个用户可见 bug：两个调用点都用 `mem::take` 搬空结果 Vec 后才返回，前端读到的是空数组 → **扫描提示永远是「发现 0 首歌曲」**
- **元数据提取失败导致整首丢弃** → 标签损坏但音频流可解的文件（播放器其实能播）因 `return Err` **永远不入库**，且文件名兜底逻辑写在 return 之后、永远走不到。改为回退到「文件名作标题 + symphonia 估算时长」并入库，失败原因汇总供界面提示
- **play 失败后播放状态机残留** → `manager.play()` 失败时用 `?` 提前返回，而此前已 `h.stop()` 且清空 handle，界面残留「播放中」、进度冻结、实际无声且不会自我纠正。改为显式置为 `Stopped`、清空 position/duration，并广播 `playback_error`
- **多声道文件被当作「正常结束」** → 3 声道及以上返回 `None` → 解码器报错 → 引擎置停止 → 轮询判为自然结束，于是**播放次数已 +1 却 0 秒跳过**。改为下混为立体声
- **嵌套符号链接产生「幽灵歌」** → 扫描会跟进任意深度的符号链接并以链接路径入库，而二级文件夹白名单只登记一级子项 → 这些歌在列表可见，但播放/收藏/删除全部返回 Access denied。白名单改为递归收集（只对真实目录递归，链接成环也不会失控）
- **隐藏歌曲计数与列表口径不一致** → `hidden_songs` 对 `songs` 无外键，历史数据可能含未入库路径，计数用 `COUNT(*)` 而列表用 INNER JOIN → 数字对不上。计数与路径查询统一加 `EXISTS` 过滤，写入侧也加守卫
- **加密歌曲的自动隐藏无法撤销** → 用户取消隐藏只是 `DELETE`，没有任何地方记住「用户取消过」，下次扫描又隐藏回来（`is_auto_hidden` 列全程无人读取）。新增 `unhidden_overrides` 表记录用户意愿：自动隐藏跳过这些路径，用户手动重新隐藏则清除标记
- **清空播放历史后次数未复位** → 两处播放次数（列表读 `songs.play_count`、统计读 `play_counts.count`）由同一事务同步递增，但清空只删历史表。改为同一事务内三处一起清零
- **更换音乐文件夹无依赖清理** → 旧目录的歌曲记录仍在库中，且旧文件通常仍在磁盘上、`cleanup_nonexistent_songs` 不会清理它们 → 列表里留下一批操作全被拒的条目。新增按曲库根判定的清理（组件级路径比较，不会把 `/Music2` 误判为 `/Music` 子路径），并加**两道数据安全护栏**：新目录必须实际存在才清理、扫描根必须可达才清理（否则外接盘未挂载时整库都会被判为「范围外」）

### ⚡ 效率

- **扫描去重不再做 `realpath`** — 原实现对每个文件调 `path.canonicalize()` 去重，且位置在扩展名判断之前（连封面图、`.DS_Store` 都要解析）。实测 `canonicalize` 比 `stat` **贵 5.8 倍**（6000 文件：577ms vs 99ms）。改用一次 `stat` 同时得到「是否文件 / 去重标识 `(dev, ino)` / mtime / size」。**实测 6000 首的扫描阶段 824ms → 121ms（-85%）**
- **二级文件夹白名单加进程内缓存** — 为修复幽灵歌改成递归遍历后，它在每次带路径的命令（播放/收藏/删除/取封面/取歌词）里都会执行，实测 20ms/次且随曲库线性增长。缓存后仅在增删二级文件夹、扫描完成、换主目录时失效
- **批量路径校验只解析一次目录** — `is_path_in_music_folder` 每次调用都 canonicalize 一遍音乐文件夹，批量 100 个路径时重复 100 次。新增批量变体，省约 5.8ms/批
- **缩略图回收不再重复 stat 源文件** — 同一首歌有 56px 与 200px 两个缩略图，原实现对每个缩略图都 stat 一次源文件（12000 个缩略图 = 183ms）。缓存源文件 mtime，省一半
- **列表行内封面改用 56px 且批量取图** — 行内图标只有 40×40，此前却请求 200px 的图：单图像素量差 **12.7 倍**、传输量差 4-8 倍，且每行各发一次 IPC。改用 56px 并新增可见区批量预取（把「每屏 N 次往返」压到 1 次）。缓存键按尺寸分离，避免与播放器大图互相覆盖
- **启动时整库不再被拉两遍** — 初始加载与「恢复上次播放」的后端兜底分支会并发各拉一次全量歌曲，改用共享请求
- **首屏懒加载** — 歌词页（含 lrc 解析器）、设置页等 5 个视图改为按需加载。入口包 **470.6 kB → 429.8 kB（gzip -12.7 kB，-8.7%）**
- **点赞不再清空列表多选** — 点赞会重建排序结果 → 下游判定「列表变了」→ 清空选择。用户先多选再点爱心，选择会莫名消失。收窄排序的依赖（保留「喜欢优先」功能本身），并让清空选择只依据列表**内容**变化

### 📈 测试

- 后端 **88 → 116**、前端 **155 → 157**；`cargo clippy -D warnings` 0 warning、`cargo fmt --check` 0 diff、`tsc` / `eslint` / `prettier` 全绿

## v0.9.4 (2026-09-20)

> 承接 v0.9.3 的构建链修复：Release 首次能产出产物后，继续修复审计发现的扫描/歌词/元数据/缓存问题。

### 🔒 数据安全

- 修复**外接盘未挂载时清理逻辑级联删除用户数据（不可恢复）** — `cleanup_nonexistent_songs()` 遍历全表删除所有 `!Path::exists()` 的记录，而 `songs` 删除经 FK `ON DELETE CASCADE` 连带删掉 `liked_songs` / `play_counts` / `play_history`。当音乐文件夹所在外接盘/网络盘未挂载、或二级文件夹符号链接目标临时不可达时，该区域所有歌曲 `exists()` 均为 `false` → 整盘记录连同喜欢、播放历史、播放次数被**永久删除**，而源文件其实并未删除。新增 `is_path_confirmably_deleted()`：仅当「文件缺失且**父目录仍存在**」才判定为真实删除；父目录也缺失说明整片区域不可判定（挂载点消失），一律跳过。两个 cleanup 函数均加此护栏，+3 个回归测试

### 🐛 扫描正确性

- 修复**增量扫描仅比对 mtime，内容变更被永久漏判** — `cp -p` / `rsync -t` / 恢复备份 / 同毫秒内修改等「内容变但 mtime 不变」的场景会被永久判定为未变更，导致 DB 中标题/时长/封面长期陈旧且无自动纠正路径。`songs` 表新增 `file_size` 列，扫描同时采集 mtime + size，**两者均未变才跳过**；`size` 为 `None`（历史记录未回填）时保守重扫一次
- 修复**隐藏目录作为扫描根会被整体过滤** — `walkdir` 的 `filter_entry` 对 depth 0 的根条目同样生效：音乐文件夹名为 `.music` 之类的隐藏目录时会被整体 `skip_current_dir` 过滤，扫描**静默返回 0 首且无任何提示**。修复：depth 0 无条件放行
- 修复**非 UTF-8 文件名入库后必然播放失败** — `to_string_lossy` 会把非法字节替换为 U+FFFD，写进 DB(TEXT) 后该路径再也无法打开原文件（歌曲出现在列表里却永远播放失败）。两条分支（正常/不支持格式）均改用 `to_str()`，非法路径跳过并记日志，不写入必然失效的记录

### 🎵 歌词

- 修复 **`.lrc` 符号链接越权读取** — `get_lyrics` 只校验了**音频**路径，而 `.lrc` 由音频路径派生（`with_extension("lrc")`）后直接 `fs::read`：同目录下名为 `xxx.lrc` 的符号链接可指向音乐文件夹外任意文件被当歌词读取。`load_lrc_file` 现在对每个候选 `.lrc` 复用 `resolve_path_in_music_folder` 做边界校验（顺带消除 TOCTOU）
- 修复 **UTF-8 歌词被误判致整篇乱码** — `decode_lrc_content` 丢弃 chardetng 的置信度、无条件采信探测结果；chardetng 对短文本/中英混排易误判，本来合法的 UTF-8 歌词会被按其他编码解码成乱码且无纠正路径。改为去 BOM 后先走严格 UTF-8 快速路径，仅非 UTF-8（GBK/BIG5/Shift-JIS）才交给 chardetng
- 顺带修正：`.lrc` 存在但内容为空时，不再跳过 `.LRC` 候选

### 🖼️ 资源占用

- 修复**嵌入封面无大小上限** — 封面 base64 后（膨胀 ~33%）存入 SQLite 并经 IPC 传输，而 APIC 帧大小不受限：损坏或刻意构造的音频可携带数百 MB 封面，导致内存/DB/IPC 一起膨胀。新增 5 MB 上限，超限丢弃封面（不影响其余元数据），+3 个边界测试
- 修复**缩略图孤儿缓存持续增长** — 缩略图文件名为 `{md5(源路径)}_{mtime}_{size}.jpg`，只在「同一首歌重新生成」时清理其旧文件；歌曲被移出曲库（删除记录、更换音乐文件夹）后没有任何清理路径，缓存随每次库变更持续累积。新增 `cleanup_orphan_thumbnails()`，在扫描结束后回收 md5 前缀不在当前曲库的文件

### 🧪 测试

- 后端 **72 → 75 个测试**（数据护栏 3 + 封面上限 3），前端 155 个
- CI 全绿（`ci` job 含 `cargo check --all-targets` + `cargo test`）

## v0.9.3 (2026-09-19)

> 说明：v0.9.2 的 tag 曾指向一个 CI 故障的 commit，其 release 从未产出（build job 因 `needs: ci` 被跳过）。
> 下列修复实际随 **v0.9.3** 首次发布。

### 🐛 数据一致性修复

- 修复外键约束导致**喜欢 / 播放历史 / 播放次数写入失败** — `liked_songs` / `play_counts` / `play_history` 的 `path` 均外键指向 `songs(path)`，而写入前只校验「路径在音乐文件夹内」、未校验歌曲已入库，导致播放未入库文件时抛 `FOREIGN KEY constraint failed`（**播放次数静默丢失**）。改用 `INSERT ... SELECT ? WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)` 将存在性判断原子化，并补 3 个回归测试
- 修复**二级文件夹建在错误目录、路径白名单失效** — 写入侧硬编码 `app_data/jmusic-file`，校验侧读 DB 设置 `music_folder`，形成双真源（`main.rs` 还有第三份重复兜底逻辑）。新增 `paths::resolve_music_folder(app, db)` 以 DB 为唯一真源，`misc.rs` 四处 + `main.rs` 全部改走该函数

### 🎨 UI/UX 改进

- 修复**界面缩放时 px 元素不跟随** — 原方案用 `<html>` font-size 驱动 Tailwind rem 缩放，只覆盖 rem，约 78 处 px（lucide 图标 `size={N}`、歌词封面、内联 gap）不跟随，放大档位表现为「文字变大、图标不变」。改用 Tauri webview 原生缩放 `getCurrentWebview().setZoom()`，px/rem/图标/图片全部等比；同步移除会二次缩放的 `factor` 手搓逻辑、`[data-ui-scale]` padding 覆盖与 `text-safe-*` 字号下限
- 新增**视图级 ErrorBoundary 分层** — 此前只有顶层一处错误边界，任一视图崩溃会把 Sidebar + PlayerBar 一并替换为全屏错误页，用户失去播放控制且无视图级重试。现在 `<main>` 内新增视图级边界，仅替换内容区，切换视图自动重置错误态

### 🔧 CI/CD 修复

- 修复**所有 Release 无产物**（两处连锁根因）：
  1. `ci` job 跑在 `ubuntu-22.04`，而 `npm run gen:types` 会 `cargo test` 编译整个 crate，在 Linux 上因 tauri 依赖链拉入 `gdk-sys`（GTK3）而失败。`ci` 改为 `macos-latest`，与 build 矩阵及「Linux 不支持」的平台策略对齐
  2. `tauri::generate_context!()` 在编译期校验 `frontendDist("../dist")` 是否存在，而 CI 为全新检出、`dist/` 不存在，导致 `cargo test` panic。在 `gen:types` 前增加 `npx vite build` 产出 `dist/`
- 修复 **`format:check` 必然失败** — `src/types/generated/*.ts` 由 ts-rs 直接生成并提交（未做 prettier 格式化），而 CI 的「类型同步校验」要求提交内容与 ts-rs 原始输出逐字节一致，紧随其后的 `format:check` 又要求它们符合 prettier，两者互斥。`.prettierignore` 增加 `src/types/generated/`
- ✅ CI 自 v0.8.20 引入以来**首次全绿**（`Rust check` + `Rust tests` **69 个测试全部通过**）

### 🔒 安全加固

- 修复**播放/元数据读取的 TOCTOU 窗口** — `play_song` / `get_metadata` / `get_metadata_batch` 均先用 `is_path_in_music_folder` 校验（内部 `canonicalize`），随后却用**原始 path** 打开文件；两者之间若受信目录内的符号链接被替换指向外部文件，校验会被绕过。新增 `path_validator::resolve_path_in_music_folder()`，校验通过时返回 canonical 路径供打开文件使用，保证「校验的实体 == 打开的实体」。DB 操作与响应体仍使用原始 path（二级文件夹歌曲在 DB 中记录的是符号链接路径）

### 🐛 其他修复

- 修复**0 时长曲目导致进度循环 rAF 空转** — `updateProgress` 在 `maxTime<=0`（元数据提取失败但文件可解码，duration 记为 `0.0`）时每帧重新 `requestAnimationFrame` 却从不 `setState`，导致 60fps 空转且 `accumulatedPlayedMs` 无界累加（污染播放历史时长）。改为停止调度，并在后端 `playback_progress` 带回真实 duration 时恢复推进

### 🧪 测试

- 前端 147 → **155**（12 文件；新增 ErrorBoundary 6 用例 + 进度循环 2 用例）
- 后端 **69 个测试全部通过**（新增 3 个外键回归测试 + 4 个路径校验测试 + 4 个 TOCTOU 测试），CI 实测

## v0.9.1 (2026-07-29)

### ⚡ 性能与稳定性优化

- 删除冗余数据库路径索引，优化 `player.rs` 查询与 `get_duration` 实现
- 配置 Vite `manualChunks` 拆分 vendor，Cargo `lto = "fat"` 优化产物体积

### 🎵 播放器修复

- 修复 `track_finished` 未重置 `backendLoaded` 导致播放完成后点击播放无声音
- 合并「随机播放」与「单曲循环」为单一循环档位按钮（list → loop → shuffle）

### 🎨 UI/UX 改进

- 新增 5 档界面缩放（0.625× ~ 1.5×），适配不同分辨率/DPI 屏幕
- 小档位优化可读性：安全字号锁定 + 自适应 padding + 虚拟列表行高同步
- 为 `ProgressBar`/`VolumeControl` 补齐键盘交互与 ARIA 属性
- 新增歌曲列表加载骨架屏、空状态动画、滑块悬停微交互、批量按钮触感
- 修复 Sidebar「快捷键」按钮字号与图标对齐

## v0.9.0 (2026-06-27)

### 🎵 kira 音频引擎重构（Phase 1+2）

用成熟音频库 **kira 0.12.1** 替换 563 行手搓 `player_thread`（mpsc + thread + RwLock + catch_unwind），重构为 345 行基于 kira `AudioManager` 的实现。

#### Phase 1: DsdDecoder（PoC）
- 🆕 **`dsd_decoder.rs`** — 实现 kira `Decoder` trait，用项目已有 symphonia 0.6.0 (M0Rf30 fork) 解码所有格式（MP3/FLAC/WAV/OGG/DSD/ALAC/AAC），通过自定义 `frames_from_buffer_ref` 解决 kira 0.5↔0.6 symphonia 版本冲突
- ✅ 6 个集成测试通过（decode/seek/sample_rate/num_frames + kira StreamingSoundData 集成）

#### Phase 2: player.rs 重构
- 🏗️ **`AudioManager<DefaultBackend>` + `StreamingSoundHandle`** 替换 `PlayerCmd` enum 和 `player_thread` 巨型 loop（mpsc channel + 手动状态机）
- 🗑️ **删除 `flac_decoder.rs`** — DsdDecoder 取代 SymphoniaDecoder（rodio::Source 实现）
- 🧹 **删除 `SYMPHONIA_EXTENSIONS`/`is_symphonia_format`** — 统一解码路径，所有格式通过 DsdDecoder 处理，不再区分格式分支
- 🗑️ **移除 `rodio` 依赖** — player.rs 不再使用 rodio，清理 dead 依赖
- ⏱️ **进度轮询独立 tokio task** — 每 50ms 检查播放状态（检测完成）/每 250ms emit `playback_progress`，完成时 emit `track_finished`
- 🔇 **音量转换** — 线性 0.0-1.0 → kira `Decibels(20 * log10(amplitude))`，兼容项目原有音量语义
- 🛡️ **保留前端兼容** — `PlaybackState`/`PlayerState` TS 类型不变，Tauri 命令签名不变

#### Phase 3: kira 集成后优化（6 项）
- 🪶 **精简 kira features** — 移除 mp3/flac/wav/ogg/vorbis，只保留 cpal。解码统一走 DsdDecoder（symphonia 0.6.0 fork），不再依赖 kira 自带的 symphonia 0.5.4，减少重复解码依赖
- 🛡️ **修复进度轮询 task 泄漏** — AudioPlayer 增加 `progress_task: JoinHandle` 字段，`impl Drop` 时 `abort()`，避免 AudioPlayer 释放后 task 仍持有 Arc 泄漏
- 🔒 **修复 play 方法竞态** — 增加 `play_lock: Arc<Mutex<()>>` 串行化整个 play 操作（含 spawn_blocking 解码），防止快速切歌时旧音轨未 stop 即被覆盖导致 handle 泄漏/进度回跳
- 🐛 **修复 track_finished UI 状态残留** — 后端重置 state 后前端未同步 isPlaying，播放完最后一首时 UI 残留"播放中"。在监听器开头 `set({ isPlaying: false })`
- 🛡️ **dsd_decoder panic 防护** — 3 处 `expect("could not convert ...")` 改为 `try_into().map_err(FrameIndexOverflow)?`，新增 `DsdDecoderError::FrameIndexOverflow` 变体
- ⚡ **get_state 锁优化** — 合并 write+read 为单次 write 锁（3 次锁→2 次），降低与 progress_loop 的锁竞争

#### Phase 4: 深度优化（12 项，手搓代码→成熟库 + 并行化 + 竞态修复）
- ⚡ **后端 H1: get_song_covers_batch 消除 N+1** — 新增 `Database::get_song_covers_batch` 单次 `IN` 查询替代 N 次 `get_song_cover`，缩略图创建改用 rayon 并行（`into_par_iter`）
- ⚡ **后端 H4: get_metadata_batch rayon 并行** — 批量元数据提取 `for` 循环 → `into_par_iter`
- ⚡ **后端 H5: cleanup_nonexistent_songs rayon 并行** — 两处文件存在性检查 `into_iter` → `into_par_iter`
- 🛡️ **后端 H3: find_fallback_cover 移入 spawn_blocking** — 原实现混用同步 `exists()` + async `fs::read().await`，`exists()` 阻塞 async 线程；统一改为同步 fs 并整体移入 blocking 线程池，提取 `find_cover_in_dir` helper 消除 3 处重复循环
- 🧹 **后端 M4: scan_folder 复用 music_folder** — `validate_path_in_music_folder` 已返回 music_folder，移除重复 `db.get_setting` 查询
- 🛡️ **前端 H1: PlayerBar selector 切片** — 订阅整个 `likedPaths`/`hiddenPaths` Set 导致任意歌曲变更都触发重渲染，改为仅订阅当前歌曲的布尔切片
- 🛡️ **前端 H2: fetchLiked/fetchHidden opId 竞态保护** — 独立 opId（与 fetchSongs 隔离），防止快速刷新时旧响应覆盖新结果
- 🧹 **前端 H3: useAlbumColor 手搓 HSL/RGB → colord** — 73 行手搓 `hslToRgb`/`rgbToHsl`/`rgbToHex` 替换为 `colord` 库
- 🧹 **前端 M5: useUpdateCheck 手搓 semver → compare-versions** — 手搓 `isNewerVersion` 替换为 `compareVersions`
- 🧹 **前端 L1: playQueueStore 手搓 shuffle → es-toolkit** — 22 行手搓 Fisher-Yates 替换为 `es-toolkit/shuffle`
- 🛡️ **前端 M4: useScanProgress cancelled flag** — 解决 `listen` 注册前组件卸载的竞态，cancelled flag + unlisten 双保险
- ⚡ **前端 M6: PlaybackControls/VolumeControl React.memo** — 包裹 memo 避免父组件重渲染时子组件不必要更新

#### 代码规模
- player.rs: 563 → 345 行（-218）
- flac_decoder.rs: 删除（-203）
- dsd_decoder.rs: 新增 283 行
- 净减少 438 行手搓代码

### 🧪 测试
- 📈 后端 cargo test: 47 → 62（+15：DsdDecoder 6 + player 纯函数 9）
- ✅ clippy 0 警告，前端 tsc/eslint/vitest 147/147 通过

### 🔧 依赖
- ➕ `kira = "0.12"`（cpal 0.17 后端 + symphonia 0.5.4 解码，通过自定义 Decoder trait 接入项目 symphonia 0.6.0 fork）
- ➖ `rodio = "0.19"`（player.rs 重构后不再使用）
- ➕ `colord` — 颜色空间转换，替代 useAlbumColor 手搓 HSL/RGB
- ➕ `compare-versions` — 语义化版本比较，替代 useUpdateCheck 手搓 semver

## v0.8.20 (2026-06-27)

### 🔍 深度审查修复（14 批，11 提交）

系统性深度审查覆盖前端 store、后端 player/database、UI 组件，修复 30+ 项真实 bug 与并发竞态。

#### 后端 — player.rs / database.rs / song.rs
- 🛡️ **`player_thread` 加 `catch_unwind`** (C5) — 解码线程 panic 时不再静默退出，捕获后 emit `playback_error` 并重置 state
- 🛡️ **`is_song_liked` 路径校验** — 缺失 `validate_path_in_music_folder` 入口校验，已补全
- 🛡️ **database.rs 安全与一致性** — `LIKE` 查询特殊字符转义、`delete_song` 事务边界、外键级联生效校验
- 🛡️ **player.rs 竞态与资源管理** — `seek_song` duration 上界校验、`resume` 时 `sink=None` emit `playback_error`、`stop` 后状态重置
- 🐛 **`finalizePlayHistory` 防并发重复记录** — 多次快速切歌时 `addPlayHistory` 可能并发调用导致历史记录重复，引入 mutex 串行化
- 🐛 **`toggleLike`/`toggleHidden` per-path 串行化** — 同 path 并发调用导致乐观更新错乱，引入 per-path 锁
- 🧹 **冗余 clone 清理** — `commands/song.rs` 多处不必要 `clone()` 移除

#### 前端 — store / hook / UI
- 🐛 **队列联动 + seek 反馈** — `playQueueStore` 视图切换队列联动、`seek` 失败 UI 回滚、`cleanup` 防护、空队列 toast 提示
- 🐛 **LIKE 转义 + 定时器泄漏** — `useSongCover` `cleanupTimer` HMR 未清理、组件卸载保护、播放错误状态重置
- 🐛 **前端竞态与状态一致性** — `playerStore`/`libraryStore`/`playQueueStore` 多处 `cancelled` flag、`AbortController`、selector 订阅粒度
- 🐛 **`SettingsView` async unmount 守卫** — async handler 完成时组件已卸载导致 setState 警告，加 `cancelled` flag
- 🐛 **`ProgressBar`/`VolumeControl` onWheel** — React `onWheel` 是 passive 监听器无法 `preventDefault`，改用原生 `addEventListener('wheel', { passive: false })`
- 🐛 **`useSongCover` HMR dispose** — `cleanupTimer` 在 HMR 热更新时未清理导致定时器泄漏，加 `import.meta.hot.dispose` 钩子
- 🚀 **scan 进度 UI + 播放器自愈 + 恢复歌曲兜底** — 扫描进度分阶段显示、`OutputStream` 失效自愈、`restoreLastSong` 失败兜底
- 🔧 **clippy 警告 + 测试隔离 + 防御性解构** — 测试间状态隔离、`let _ =` 防御性解构避免 panic

#### CI/CD
- 🔧 **CI tag 触发规则** — `v*` 和 `x.x.x` 格式 tag 均触发 build matrix
- 🔧 **文档同步路径修正** — `sync-docs.sh` 适配 `jlocal/` 代码子目录 + 项目根 `docs/` 文档目录结构
- 🔧 **五阶段代码审查基础设施** — ts-rs 10 类型生成 + `prebuild` 脚本 + pre-push 钩子类型同步检查 + `path_validator` 21 测试 + `build.yml` 拆分 `ci` 门禁 job

### 🔨 手搓代码替换（3 项）

引入成熟库替代手搓实现，每项替换后补充并发测试。

#### `withPathLock` → `async-mutex-lite`
- **文件**: `src/stores/libraryStore.ts`
- **改动**: 删除 15 行手搓 `pathOpLocks` Map + `withPathLock` 函数，改用 `mutex(path, fn)`
- **测试**: 新增 2 个并发测试（同 path 串行 / 不同 path 并行），libraryStore 7→9

#### `finalizePromise` → `mutex('play-history')`
- **文件**: `src/stores/playerStore.ts`
- **改动**: 删除手搓 promise 链 `let finalizePromise: Promise<void> = Promise.resolve()`，`finalizePlayHistory` 内部用 `mutex('play-history', fn)` 串行化
- **测试**: 新增 1 个不并发测试，验证 `addPlayHistory` 慢时连续 `playSong` 不并发调用

#### `useAlbumColor` 手搓缓存 + singleflight → `lru-cache` + `async-mutex-lite`
- **文件**: `src/hooks/useAlbumColor.ts`
- **改动**:
  - `colorCache` Map + 手搓 FIFO 淘汰 → `LRUCache({max: 30})` 真 LRU（修复 FIFO≠LRU 语义错误）
  - `pendingExtractions` Map + 手搓 singleflight → `mutex(path, fn)` + double-check 缓存
  - 删除 ~20 行手搓，并发调用同一首歌只提取一次
- **测试**: 新增 2 个 `toggleHidden` 并发串行测试，前端 144→147

### Verification
- ✅ Rust `cargo test` — 47 passed（+11 vs v0.8.19）
- ✅ Rust `cargo clippy --all-targets` — 0 warnings
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings
- ✅ Vitest — 147 passed（+5 vs v0.8.19）

---

## v0.8.19 (2026-06-24)

### 🔒 安全修复
- **path_validator symlink TOCTOU 漏洞修复** — `is_path_in_music_folder` 在 `canonicalize` 失败时回退到 `normalize_path`（不解析符号链接），攻击者可在 music_folder 内创建指向 `/etc` 的符号链接绕过校验读取任意文件。移除 `normalize_path` 回退，改用二级文件夹符号链接白名单（`get_secondary_targets` 读取 music_folder 内符号链接的 canonicalize 目标）
- **统一 `get_music_folder_and_targets` 辅助函数** — 消除所有调用方重复获取 music_folder + secondary_targets 的代码，`settings.rs`/`player.rs`/`song.rs`/`misc.rs`/`library.rs` 全部迁移

### 🚀 后端性能
- **增量扫描（基于 file_mtime）** — 扫描时跳过 mtime 未变的文件，避免重复提取元数据（CPU 密集）。新增 `file_mtime` 列存储文件修改时间，`ScanResult` 增加 `skipped` 字段，前端 toast 显示"新增/更新 X 首，跳过 Y 首未变"
- **thumbnail 缓存 mtime 失效** — 缩略图文件名加入源文件 mtime（`{hash}_{mtime}_{size}.jpg`），文件替换后 mtime 变化自动失效重新生成；旧 mtime 缩略图自动清理

### 📋 代码审查与质量提升（2026-06-26）

五阶段系统性代码审查，覆盖类型系统、核心 bug、安全、测试、CI/CD。

- **Stage 1 类型系统对齐** — ts-rs 10 类型生成 + `satisfies` 编译期检查 + `prebuild` 脚本 + pre-push 钩子类型同步检查；`mockApi.clearLogs` 返回类型对齐
- **Stage 2 核心 bug 修复** — `player.rs` 移除 `first_play` 标志位（每次 Play 都 `s.stop()`）+ `play_fail!` 宏统一失败处理（重置 state + emit `playback_error`）+ `scanner.rs` 注入 AppHandle 分阶段 emit `scan_progress`（walking/metadata）+ `playerStore.setVolume` 钳制 [0,1]
- **Stage 3 安全加固** — `withGlobalTauri: false`（减小 XSS 攻击面）+ CSP 加 `object-src 'none'` + `path_validator` 新增 `path_starts_with_ci`（Windows 大小写不敏感 component 比较）+ 环境检测改用 `__TAURI_INTERNALS__`
- **Stage 4 测试基线** — `path_validator` 新增 21 测试（路径遍历拒绝/符号链接白名单/二级文件夹/不存在文件父目录校验/Unix symlink）
- **Stage 5 CI/CD** — `build.yml` 拆分 `ci` 门禁 job（lint/tsc/vitest/cargo check/test/类型同步）+ `build` matrix（macOS arm64+x86_64）+ `generate-types.sh` 修复 `pipefail`（原 `|| true` 掩盖失败）+ `sync-docs.sh` 修正 BUGS.md 版本同步

### Verification
- ✅ Rust `cargo test` — 36 passed（+21 path_validator）
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint — 0 warnings
- ✅ Vitest — 142 passed

---

## v0.8.18 (2026-06-24)

### 🛡️ 数据一致性
- **`libraryStore` fetchSongs/refreshAll 并发保护** — 快速多次调用时后返回的响应可能覆盖先返回的，引入 `fetchOpId` 竞态保护，过时结果被丢弃
- **`playerStore` destroy 补全 `finalizePlayHistory`** — HMR 热更新或应用关闭时播放历史丢失，destroy 前先 fire-and-forget 调用 `finalizePlayHistory(false)` 保存已播放时长

### 🌐 网络健壮性
- **`useUpdateCheck` GitHub API 缓存** — 每次检查更新都请求 GitHub API，未认证限制 60次/小时易触发限流；添加 localStorage 5 分钟缓存，手动检查按钮支持 `force=true` 强制刷新
- **`invokeApi` 超时机制** — 所有 Tauri 命令调用无超时，后端卡住时前端永久等待；内置 15s 默认超时，长耗时操作（scanFolder 5min、cleanup 2min）可自定义超时

### 🚀 后端性能
- **thumbnail 滤镜优化** — 小尺寸缩略图（56x56）从 Lanczos3 改为 Triangle 滤镜，快 3-5 倍且质量足够；大尺寸用 CatmullRom 平衡质量与性能
- **移除 `tauri-plugin-log` 未使用依赖** — 死依赖增加编译时间和二进制体积，项目实际使用 `tracing_subscriber`

### Verification
- ✅ Rust `cargo clippy --all-targets` — 0 warnings
- ✅ Rust `cargo test` — 13 passed
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings

---

## v0.8.17 (2026-06-24)

### 🐛 Bug 修复
- **`filterSongs` 空值保护** — 后端返回 `undefined`/`null` 的 title/artist/album 字段时直接 `.toLowerCase()` 导致白屏崩溃，与 `filterByQuery` 一致添加 `|| ''` 保护
- **`moveInQueue` originalQueue 拖拽 bug** — `fromIndex < toIndex` 时 originalQueue 插入位置错误（应在目标歌曲之后而非之前），导致 unshuffle 后顺序与用户拖拽预期不符
- **`useSongCover` schedulePendingCleanup 死代码** — `pendingRequests.clear()` 后检查 `size > 0` 永远为 false，递归清理永不执行；改为先检查再清理，并移除模块加载时的自动启动（改为首次添加 pending request 时启动）

### 🚀 后端性能优化
- **SQLite PRAGMA 调优** — 添加 `busy_timeout=5s`（遇锁等待而非立即报错）、`synchronous=Normal`（WAL 模式推荐配置）、`cache_size=64MB`、`temp_store=MEMORY`，写入性能显著提升
- **`upsert_songs` 批量插入** — N+1 逐条 INSERT 改为 `QueryBuilder::push_values` 分批批量插入（每批 100 首），数千首歌的扫描入库从数秒降至数百毫秒；批量失败时自动回退到逐条插入保证部分成功
- **scanner rayon 并行扫描** — 文件扫描从单线程串行改为两阶段：WalkDir 收集候选文件 → rayon `par_iter` 并行提取元数据，多核 CPU 上扫描速度提升数倍
- **进度事件频率提升** — player.rs 硬编码 500ms 改为使用 `PROGRESS_EMIT_INTERVAL_MS=250` 常量，进度条更新更流畅

### 🎨 前端优化
- **`shouldSync` 条件优化** — 移除 `position > store.currentTime` 条件（几乎总是 true，导致每次后端推送都覆盖 rAF 平滑更新），rAF 成为主要进度来源，后端仅作漂移校准
- **LikedView/HiddenView/HistoryView 搜索防抖** — 与 LocalView 一统，引入 `useDebouncedValue(searchInput, 300)`，避免每次按键触发全量过滤
- **`useDebouncedValue` 复用 debounce 实例** — 每次 value 变化都创建新 debounce 函数改为 `useMemo` 持有实例，减少 GC 压力

### 🛡️ 安全修复
- **`scan_folder` cleanup 限定范围** — 扫描子文件夹时不再全局清理不存在的歌曲（可能误删其他文件夹如未挂载外部盘的歌曲），改为仅清理被扫描文件夹范围内的歌曲

### Verification
- ✅ Rust `cargo clippy --all-targets` — 0 warnings
- ✅ Rust `cargo test` — 13 passed
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings

---

## v0.8.16 (2026-06-23)

### 🚀 前端性能（虚拟列表 + 颜色提取优化）
- **SongItem 移除 `isPlaying` prop** — 该 prop 未使用但每次 play/pause 切换导致 20-30 个虚拟列表项全量重渲染，从 SongItem/SongList/4 个 View 中彻底移除
- **useAlbumColor 模块级缓存** — 同一首歌被 App/PlayerBar/LyricsView/各 View 同时调用时颜色提取执行 3-4 次（CPU 密集的 colorthief 像素遍历），改为模块级 `colorCache` + `pendingExtractions` 去重，只提取一次
- **HiddenView `onToggleLike` 稳定化** — inline 箭头函数改为 `useCallback`，避免破坏 SongItem 的 `memo`
- **HistoryView `loadPlayHistory` 竞态保护** — 合并 useEffect 内联 load 与 useCallback 为统一函数，添加 `opId` 竞态守卫防止卸载后 setState

### 🛡️ 后端 async 阻塞修复
- **`get_or_create_thumbnail` spawn_blocking** — 缩略图生成（Lanczos3 缩放 + JPEG 编码）在 async 上下文中同步执行，阻塞整个 tokio 运行时，改为 `spawn_blocking` 包裹
- **`hide_songs_batch`/`unhide_songs_batch` spawn_blocking** — 路径校验 `is_path_in_music_folder` 内部调用 `canonicalize`（同步系统调用），改为 `spawn_blocking` 包裹

### 🔍 后端代码质量
- **`database.rs` 移除不必要的 `paths.clone()`** — `paths` 在 clone 后未再使用，直接 `move` 进闭包
- **`flac_decoder.rs` seek 错误日志** — `Err(_)` 丢弃原始错误信息，改为 `debug!` 记录

### 🧹 前端清理
- **`useSongCover` pendingRequests 分支 cleanup** — 缺少 `cancelled` 标志，组件卸载后仍可能 setState
- **删除 `useDebouncedCallback` 死代码** — 定义后无任何调用方，且存在 stale closure 风险

### Verification
- ✅ Rust `cargo clippy --all-targets` — 0 warnings
- ✅ Rust `cargo test` — 13 passed
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings

---

## v0.8.15 (2026-06-23)

### 🚀 前端性能（ProgressBar 60fps 重渲染消除）
- **ProgressBar 60fps 重渲染** — 与 LyricsView 同类问题，移除 `currentTime` 直接订阅，改用 `usePlayerStore.subscribe` 外部监听 + 100ms 节流（从 60 次/秒降为 10 次/秒），配合 CSS `transition: width 0.1s linear` 保证视觉平滑
- **Sidebar navItems 稳定化** — `navItems` 数组每次渲染重建，改为 `useMemo` 稳定引用

### 🔍 后端错误日志补全
- **`.ok()?` 静默吞错** — `scanner.rs`/`lyrics.rs`/`thumbnail.rs` 中 8 处 `.ok()?` 改为 `match` + `debug!` 日志，便于排查文件读取/格式探测失败
- **`app_handle.emit` 静默吞错** — `player.rs` 中 5 处 `let _ = app_handle.emit(...)` 改为 `if let Err(e)` + `warn!`/`debug!` 日志（playback_error 用 warn，progress/finished 用 debug）

### Verification
- ✅ Rust `cargo clippy --all-targets` — 0 warnings
- ✅ Rust `cargo test` — 13 passed
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings

---

## v0.8.14 (2026-06-23)

### 🛡️ 后端 Panic 修复
- **`seek_song` 参数校验** — `Duration::from_secs_f64` 在 NaN/Infinity/负数时 panic，入口添加 `is_finite() && >= 0.0` 校验
- **`flac_decoder`/`scanner` 除零保护** — `tb.denom == 0` 时除法产生 infinity，`from_secs_f64(infinity)` 会 panic，添加零检查 + `is_finite()` 守卫

### 🚀 前端性能（60fps 重渲染消除）
- **LyricsView 60fps 重渲染** — 移除 `currentTime` 订阅，改用 `usePlayerStore.subscribe` 外部监听，仅在歌词行变化时 `setState`（从 60 次/秒降为几次/分钟）
- **LyricsView 事件委托** — 内联 `onClick` 改为 `data-time` + 单一事件委托
- **Store 订阅粒度** — PlayerBar/SettingsView/9 个组件的 `useThemeStore()`/`usePlayerSettingsStore()`/`usePlayQueueStore()`/`useOperationLogStore()` 全部改为 selector 订阅
- **SongList handlePlay ref 稳定化** — `songs` 依赖改为 ref，避免搜索/排序时列表项全量重渲染

### 🐛 前端 Bug 修复
- **`useUpdateCheck` 版本号 NaN** — `Number('3-beta')` 返回 NaN 导致更新检测永远为 false，添加 NaN → 0 兜底
- **SettingsView `key={index}`** — 副文件夹列表删除中间项时 UI 错位，改为 `key={folder}`
- **SettingsView 边界检查** — `secondaryFolders[index]` 未检查 undefined
- **main.tsx 非空断言** — `getElementById('root')!` 改为显式检查 + 友好错误

### 🔒 后端输入校验
- **`add_log` level 白名单** — 校验 `INFO`/`WARN`/`ERROR`/`DEBUG`/`TRACE`
- **`add_play_history` duration 非负** — 拒绝负数 duration
- **`get_logs`/`get_play_history` limit 非负** — `limit.unwrap_or(100)` 改为 `filter(|&l| l > 0)`

### Verification
- ✅ Rust `cargo clippy --all-targets` — 0 warnings
- ✅ Rust `cargo test` — 13 passed
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings

---

## v0.8.13 (2026-06-23)

### 🚀 后端批量 SQL 优化
- **`cleanup_nonexistent_songs`** — 5N 次 DELETE 降为每批 2 次（利用 FK ON DELETE CASCADE 自动清理 play_counts/play_history/liked_songs，仅显式删除 hidden_songs）
- **`delete_song`** — 5 次 DELETE 降为 2 次（同上，FK 级联）
- **`hide_songs_batch`/`unhide_songs_batch`** — N+1 循环改为批量 `IN` / 多值 INSERT（每批 500 条）
- **`main.rs`** — `std::fs::create_dir_all` 包裹 `spawn_blocking`；`Vec<Song>` clone 改为 `std::mem::take` 转移所有权
- **`commands/song.rs`** — 同上 `std::mem::take` 优化
- **`get_song_covers_batch`** — `HashMap::with_capacity(paths.len())` 预分配

### 🐛 前端 Bug 修复
- **`||` 误用为 `??`** — 6 个 API 模块中 `|| []`/`|| 0`/`|| false` 会覆盖后端合法的 `0`/`false` 返回值，全部改为 nullish coalescing
- **`invokeApi` 错误消息** — `response.error` 为 undefined 时抛出 `"undefined"` 字符串，改为带命令名的默认消息 + undefined data 校验
- **`useSongSort` 类型守卫** — `as T` 不安全断言改为 `VALID_SORTS` 白名单 Set 运行时校验
- **除零保护** — `useAlbumColor.rgbToHsl`（纯黑颜色 `max+min=0`）、`ProgressBar`（`rect.width=0`）、`themes.hexToRgba`（非法 hex 产生 NaN）

### 🔧 前端性能
- **`SongList.columnConfig` memo 化** — 内联对象每帧重建导致 `SongItem` 的 `React.memo` 失效（虚拟列表关键路径）
- **`Promise.all` 并行化** — `SettingsView` 和 `playerStore.restoreLastSong` 中独立的 API 调用改为并行
- **`playQueueStore` 边界保护** — `shuffleTracksKeepCurrent` 在 currentIndex 越界时避免 `splice` 返回 `undefined`

### Verification
- ✅ Rust `cargo clippy --all-targets` — 0 warnings
- ✅ Rust `cargo test` — 13 passed
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings

---

## v0.8.12 (2026-06-22)

### 🛡️ 安全加固
- **P0 `find_fallback_cover` 目录越权读取** — 扫描父目录前校验 `artist_dir` 仍在 `music_folder` 内

### 🚀 后端质量
- **阻塞 I/O 全部迁移到 `spawn_blocking`** — `probe_audio_file`、`get_lyrics`、批量路径校验
- **player.rs emit 操作移出写锁** — 降低锁竞争，避免 I/O 阻塞共享状态
- **thumbnail 错误传播** — `get_thumbnails_dir` 返回 `Result`，失败不再静默返回空路径
- **数据库外键约束** — 连接配置启用 `foreign_keys(true)` + WAL，确保级联删除生效
- **DB 写入错误日志化** — 主流程与设置页 `set_setting` 失败改为 `tracing::warn!`

### 🐛 前端 Bug 修复
- **60fps 全树重渲染** — 7 个组件 `usePlayerStore()` / `useLibraryStore()` 改为独立 selector 订阅
- **事件订阅泄漏** — playerStore `eventUnlistenPromises` 模式 + `mediaSession` handler 清理
- **useSongCover HMR 泄漏** — 模块级 `setInterval` 改为 `setTimeout` 链式清理
- **异步竞态** — `HistoryView`、`SettingsView` 添加 `cancelled` flag；`useUpdateCheck` 引入 `AbortController`
- **LyricsView setTimeout 泄漏** — 滚动抑制 timer 在 useEffect cleanup 中清理

### 🧹 代码质量
- **统一 API 错误处理** — 新增 `invokeApi` 辅助函数，重构 6 个 API 模块
- **无障碍改进** — 15+ 图标按钮添加 `aria-label`；进度条/音量条添加 `role="slider"`
- **常量集中化** — 音量步进、快进秒数、日志/历史限制、列表行高、主题色归入 `APP_CONFIG`

### Verification
- ✅ Rust `cargo clippy --all-targets` — 0 warnings
- ✅ Rust `cargo test` — 13 passed
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings

---

## v0.8.11 (2026-05-28)

### 🔧 代码质量与性能优化
- 🚀 **异步命令中的同步 I/O 全部改为 `spawn_blocking`** — `cleanup_nonexistent_songs`、`check_file_exists`、`play_song`、`add/remove_secondary_folder`、`get_thumbnail_info`
- 🛡️ **Tauri capabilities 权限收紧** — 移除未使用的 `shell:allow-open`、`dialog:default`、`fs:default`，仅保留 `core:default` + `core:event:default`
- 🐛 **未捕获异步错误处理** — `App.tsx` 初始化数据、`restoreLastSong` 增加 try/catch
- 🚀 **LyricsView `currentLineIndex` 优化** — `useCallback` 改为 `useMemo`，避免每帧重建函数
- 🧹 **封面请求 pending Map 清理优化** — 改用定时清理替代粗暴全量清空
- 🛠️ **sync-docs.sh 路径修正** — 适配 `jlocal/` 代码子目录 + 项目根 `docs/` 文档目录结构
- 📦 **依赖更新** — npm patch/minor 安全更新

### Verification
- ✅ Rust `cargo clippy --all-targets` — 0 warnings
- ✅ Rust `cargo test` — 13 passed
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings

---

## v0.8.10 (2026-05-28)

### 🛡️ 安全加固 — 4 项路径校验漏洞修复
- 🔒 **P0-1 `remove_secondary_folder` 路径遍历** — 新增 `is_safe_link_name` 校验，link_name 必须是单一路径组件，无 `/` `\` `..`；canonicalize 二次验证
- 🔒 **P0-2 `scan_folder` 任意目录扫描** — 新增 `validate_path_in_music_folder` 入口校验
- 🔒 **P0-3 `add_secondary_folder` 系统敏感目录** — 新增 `is_sensitive_path` 黑名单，拦截 `/etc` `/System` `/usr` 等系统目录和 `~/.ssh` `~/.gnupg` 等用户敏感目录
- 🔧 **P1-1 二级文件夹功能失效** — 重构 `is_path_in_music_folder`，先尝试 canonicalize 校验，未匹配时回退到不解析符号链接的路径前缀校验，恢复 `add_secondary_folder` 整套功能

### 🐛 Bug 修复 — 7 项
- 🐛 **P1-5 播放历史未等待** — `track_finished` 改为 `async` 并 `await finalizePlayHistory`，避免快速切歌时历史记录乱序
- 🐛 **P1-9 喜欢/隐藏按钮竞态** — `toggleLike`/`toggleHidden` 改为乐观更新 + 失败回滚
- 🐛 **P1-11 音频流故障 UI 失同步** — OutputStream 恢复时 emit `playback_error` 事件，前端监听并重置 `isPlaying=false`
- 🐛 **P1-8 批量封面重复请求** — `useSongCovers` 用 `pathsKey.join(',')` 作为 effect 依赖，避免数组引用变化导致冗余请求
- 🐛 **P1-6 HMR 模块级状态泄漏** — 新增 Vite HMR `dispose` 钩子，热更新时重置 `playOperationId`/`backendLoaded` 等模块级变量
- 🐛 **P2-6 seek 失败 UI 不一致** — seek 失败时回滚 `currentTime` 到跳转前位置
- 🐛 **P2-7 组件卸载后状态更新** — `App.tsx` 新增 `cancelled` 标志处理 `restoreLastSong` 异步流程
- 🐛 **P2-8 图片加载未取消** — `useAlbumColor` 新增 `cancelled` 标志，取消异步颜色提取

### 🧹 代码清理 — 4 项
- 🗑️ **P1-2 删除死代码** — `get_audio_file` 命令和前端封装（整文件 base64 编码，内存风险）已删除
- 🛡️ **P2-1 `get_setting` 校验** — 新增 `ALLOWED_SETTING_KEYS` 白名单
- 🛡️ **P2-3 thumbnail 目录回退** — `get_thumbnails_dir` 失败时返回空路径而非回退到 `.` 污染安装目录
- 🛡️ **P2-5 `set_volume` 范围校验** — 入口校验 `0.0..=1.0`

### Verification
- ✅ Rust `cargo check` — 0 errors, 0 warnings
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings

---

## v0.8.9 (2026-05-11)

### 🔒 安全加固 + Bug 修复
- 🛡️ **封面请求安全修正** — `get_song_covers_batch` 改用 DB 直接读取 `music_folder`，不再依赖首个路径推导，每个路径独立验证
- 🛡️ **批量隐藏安全加固** — `hide_songs_batch` / `unhide_songs_batch` 新增路径校验过滤越权路径
- 🐛 **元数据提取容错** — `process_normal_file` 提取失败时 `return None` 而非用 "Unknown" 覆盖已有正确数据
- 🔊 **OutputStream 恢复预热** — 超时重建 Sink 时追加 440Hz SineWave 预热，消除恢复后首次播放延迟
- 🧹 **代码简化** — 消除 Option 嵌套

### Verification
- ✅ Rust `cargo check` — 通过
- ✅ TypeScript — 0 errors

---

## v0.8.8 (2026-05-11)

### 🔧 代码审查修复 — 9 项 (5 P1 + 3 P2 + 1 文档)

#### P1 — 重要
- 🔗 **GitHub 仓库地址修正** — 3 处 `JereoZero/jlocal` → `JereoZero/JMusic`
- 📋 **函数重命名** — `copy_logs_to_clipboard` → `get_logs_as_text`（语义更准确）
- ⏳ **启动恢复 await** — `App.tsx` `restoreLastSong` 添加 `await`，等待完成后再初始化事件监听器
- 🛡️ **封面批量请求** — `get_song_covers_batch` 新增路径验证
- 🛡️ **播放计数** — `get_song_play_count` 新增路径验证

#### P2 — 次要
- 🔀 **随机播放 hidden 分支** — `playRandomSong` 新增 hidden 来源分支
- 🎯 **竞态保护** — `track_finished` 监听新增 `playOperationId` 竞态保护
- 🛡️ **回退封面** — `find_fallback_cover` 新增路径校验

### Verification
- ✅ Rust `cargo check` — 通过
- ✅ TypeScript — 0 errors

---

## v0.8.7 (2026-05-12)

### 🔒 安全修复
- 🛡️ **后端安全审计** — 逐文件审读 18 个 Rust 源文件，修复 6 项安全漏洞
- 🛡️ **路径验证统一** — 提取 `validate_path_in_music_folder()` 辅助函数，`delete_song`、`library.rs`、`add_play_history` 等命令全部增加路径边界检查
- 🛡️ **设置白名单** — `set_setting` 增加 `ALLOWED_SETTING_KEYS` 白名单，防止前端篡改关键配置
- 🛡️ **Batch 上限** — `get_song_covers_batch`、`hide_songs_batch` 增加 `MAX_BATCH_SIZE = 100` 防 DoS
- 🛡️ **错误吞掉修复** — 3 处 `let _ =` 改为 `if let Err(e) { tracing::warn/error! }`

### 📚 文档
- 📖 **PROJECT.md** — 创建项目架构文档 (696 行)，涵盖架构图/数据流/事件系统/测试/IPC 命令/设计决策等 13 个章节
- 📖 **docs/ 加入 .gitignore** — 本地文档不推送到 GitHub

### Verification
- ✅ TypeScript — 0 errors
- ✅ ESLint — 0 warnings
- ✅ Rust `cargo check` — 0 errors, 0 warnings

---

## v0.8.6 (2026-05-12)

### 🔒 安全修复
- 🛡️ **路径遍历防护** — `add_secondary_folder` 增加 `canonicalize()` 解析 + 路径存在性检查，防止符号链接指向任意路径
- 🛡️ **Panic 消除** — 移除 `main.rs` 中 3 处 `.unwrap()`，改为降级处理 + `.expect()`

### 🐛 Bug 修复
- 🏃 **竞态保护** — `resume()` 函数补充 `playOperationId` 竞态检查
- 📝 **错误日志** — 3 处空 `.catch()` 添加 `console.error` 日志输出

### 🧹 代码优化
- 🧩 **Clock 组件提取** — `Clock` 内联组件 → 模块级 `ClockIcon`，避免每次渲染重建

### Verification
- ✅ TypeScript — 0 errors
- ✅ Rust `cargo check` — 通过
- ✅ 7 方向代码审计完成

---

## v0.8.5 (2026-05-12)

### 🧹 代码优化
- 🗑️ **死代码清理** — 删除无人引用的 `SongListHeader.tsx` (121行) 和 `styles/tokens.ts` (101行)
- 📦 **组件拆分** — SongItem 提取为独立组件，SongList 从 432 行缩减到 220 行

### 🔧 代码修复
- 🛠️ **类型优化** — 用 `Set.has` 替代 `as string` 类型断言
- 🧹 **清理** — 移除 LocalView 中未使用的 `handleLikeSort`

### Verification
- ✅ TypeScript build — 0 errors
- ✅ ESLint `--max-warnings 0` — clean

---

## v0.8.4 (2026-05-12)

### 🎨 UI 重构与列对齐修复
- 📐 **Grid 布局重构** — 歌曲列表改为 CSS Grid，Header 与 SongItem 列宽统一计算
- 🧩 **组件合并** — SongListHeader 内置到 SongList 组件，消除容器宽度差异
- 🔧 **列配置管理** — 新增 `songListColumns.ts` 统一列定义函数
- ✅ **视图一致性** — 修复本地/喜欢/历史/隐藏四个视图的列显示一致性
- 🎯 **对齐优化** — 序号和时长列改为居中对齐

### ⚙️ 功能增强
- 🌐 **设置页面** — 新增项目地址展示
- 🔄 **检查更新** — 基于 GitHub Release API 的版本检测功能
- 🎨 **设计系统** — 新增 tokens.ts 设计令牌和 cn.ts 工具函数

### Verification
- ✅ TypeScript build — compiles clean
- ✅ Grid 列对齐 — 可视化调试验证通过

---

## v0.8.3 (2026-05-11)

### 🐛 Bug Fixes — v0.8.2 Regressions Resolved

- 🔊 **First-Play No Sound — Real Fix** — Root cause was in frontend `togglePlay()`: `restoreLastSong()` restored UI state but backend had no audio loaded. Added `backendLoaded` flag to distinguish "has loaded audio" vs "backend empty", ensuring first play calls `playSong()` instead of `resumeSong()` ([playerStore.ts](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/stores/playerStore.ts))
- 🖱️ **Window Dragging — Real Fix** — Abandoned Tauri 2 Overlay mode (wry kernel doesn't forward titlebar mouse events). Switched to native macOS `titleBarStyle: "Visible"`, system handles dragging natively with 100% reliability ([tauri.conf.json](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/tauri.conf.json))
- 🖤 **macOS Dark Native Titlebar** — `NSAppearanceNameDarkAqua` forced via objc2 FFI, native titlebar now matches dark theme ([main.rs](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/src/main.rs))
- 🧹 **Cleanup** — Removed all failed custom drag code from `App.tsx`, `LyricsView.tsx`, `Sidebar.tsx`, `index.css`

### Verification
- ✅ Rust `cargo check` — zero errors, zero warnings
- ✅ TypeScript build — compiles clean
- ✅ Logs confirm: `Set macOS window to dark appearance` at startup
- ✅ Logs confirm: `Playing:` (not `Resumed from 0.0s`) on first play

---

### 🔥 Critical Bug Fixes — Audio Engine Rewrite + Window Dragging

- 🔊 **First-Play No Sound Fixed** — CoreAudio pipeline now properly initialized with a `SineWave` tone warmup before first play; permanent Sink stays alive across the entire app lifecycle, never dropping the mixer connection ([player.rs](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/src/player.rs))
- 🖱️ **Window Dragging Fixed** — Triple-layer insurance: `data-tauri-drag-region` + CSS `-webkit-app-region: drag` + inline `WebkitAppRegion: 'drag'` style; sidebar conflict removed ([App.tsx](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/App.tsx), [Sidebar.tsx](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/components/Sidebar.tsx), [index.css](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/styles/index.css))

---

## v0.8.1 (2026-05-10)

### 🎨 macOS Dark Title Bar + Version Fix + Backend Optimization
- 🖤 **macOS Dark Title Bar** — Overlay transparent title bar mode, title bar area blends into dark background
- 🖱️ **Window Drag Fix** — Top area (sidebar/main content) now supports drag-to-move window via `data-tauri-drag-region`
- 🔗 **Backend Connection Optimization** — `get_audio_file` moved to `spawn_blocking` + 50MB size limit to prevent UI freeze
- 🚀 **Batch Cover Concurrency** — `get_song_covers_batch` processes 20 covers concurrently instead of sequentially
- 🔢 **Version Number Sync** — Fixed APP_CONFIG version out of sync (0.7.12 → 0.8.1)

---

## v0.8.0 (2026-05-10)

### 🎨 Brand & Stability Update
- 🎨 **New Logo** — Replaced with a cleaner, more modern logo design
- 🟢 **Neon Green Theme** — Added neon green (`#39FF14`) theme color
- 🛡️ **OutputStream Recovery** — Auto-retry & rebuild on audio device failure, no restart needed
- ⚡ **Blocking IO Isolated** — Scanner/metadata extraction moved to `spawn_blocking`, no more UI freeze on large libraries
- 🎯 **Race Condition Protection** — Play operation sequence number prevents state corruption on rapid song switching
- 🎚️ **Accurate Track End Detection** — Uses `sink.empty()` instead of time estimation for precise track transition
- 🔀 **Shuffle Rewrite** — Fisher-Yates pre-shuffle replaces runtime random pick, guarantees no repeats
- 🗄️ **Database Optimization** — `cleanup_nonexistent_songs` uses batch transactions + path-only queries
- 🔇 **Decode Error Tolerance** — Flac decoder gains consecutive error limits + logging
- 🧹 **HMR Compatible** — playerStore adds `destroy()` method for React Strict Mode/HMR
- 🖼️ **Screenshots Updated** — 7 new UI screenshots replace old ones
- 📘 **README Enhanced** — New "Interactions" section, full UI screenshot gallery

---

## v0.7.13 (2026-05-10)

### 🎨 Brand & Theme Update
- 🎵 **New Logo** — Replaced "Only" text with blue musical note icon (`logo/Jlogo.PNG`), sidebar now displays the brand logo
- 🎨 **New default theme: Blue** — Added `#00A8FF` (Logo blue) as the new default theme color, placed first in theme list
- 🎨 **Theme system expanded** — 4 themes → 5 themes: Blue (new), Orange, Khaki, Gray Blue, Olive Green
- 📝 **Settings history updated** — v0.7.4 changelog reflects the new logo change

---

## v0.7.12 (2026-05-09)

### 🔥 Bug Fixes — 15 issues fixed from comprehensive code review

#### P0 — Critical (3)
- 🐛 **SongListHeader always hidden** — Removed `hidden` class from table header grid, header column labels now visible ([SongListHeader.tsx](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/components/SongListHeader.tsx))
- 🐛 **`finalizePlayHistory` missing await** — Two call sites (playSongInternal, stop) now properly await before continuing, fixing playback history data loss on song switch ([playerStore.ts](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/stores/playerStore.ts))
- 🛡️ **CSP security disabled** — Replaced `"csp": null` with proper restrict-to-self policy covering default-src, img-src, style-src, script-src ([tauri.conf.json](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/tauri.conf.json))

#### P1 — Important (6)
- 🎨 **Single-pixel color sampling → colorthief Median Cut** — Replaced Canvas getImageData(1×1) with `colorthief`'s MMCQ quantization for representative album colors ([useAlbumColor.ts](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/hooks/useAlbumColor.ts))
- ⚡ **`useSongCovers` individual requests → batch API** — Changed N sequential `getSongCoverFull` calls to single `getSongCoversBatch` RPC ([useSongCover.ts](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/hooks/useSongCover.ts))
- 📦 **Duplicate types eliminated** — `ViewType`/`PlayMode` now defined only in `types.ts`, imported by `constants/index.ts` ([constants/index.ts](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/constants/index.ts))
- ⚙️ **Config deduplication** — Merged `PLAYER_CONFIG` into `APP_CONFIG.player`, fixed inconsistent `progressInterval` value (250ms → 500ms) ([config/index.ts](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/config/index.ts))
- 🪟 **Window now resizable** — Removed fixed maxWidth/maxHeight restriction, set minWidth=900 minHeight=600 with `resizable: true` ([tauri.conf.json](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/tauri.conf.json))
- 🔗 **Rust `is_path_in_music_folder` deduplicated** — Removed duplicate in `settings.rs`, unified to `path_validator.rs` version ([commands/settings.rs](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/src/commands/settings.rs))

#### P2 — Code quality (6)
- 🧹 **Unused deps cleaned** — Removed `clsx`, `tailwind-merge` (frontend) and `config`, `regex` (Rust) from package manifests
- 🔧 **`useSongSort` type cast hack fixed** — Added `path: string` to `SortableItem` interface, eliminated `as unknown as` ([useSongSort.ts](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/hooks/useSongSort.ts))
- 🔁 **HistoryView useEffect stable reference** — Wrapped `loadPlayHistory` in `useCallback` to prevent unnecessary re-fetches ([HistoryView.tsx](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/views/HistoryView.tsx))
- ⏱️ **Volume debounce** — Added 100ms debounce to `setVolume` backend calls using `es-toolkit/debounce` ([playerStore.ts](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/stores/playerStore.ts))
- 🚀 **`getLikedSongs` backend SQL JOIN** — Replaced client-side filter (fetch all → filter in JS) with SQL INNER JOIN for O(1) lookup ([database.rs](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/src/database.rs), [library.ts](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/api/modules/library.ts))
- 🗑️ **Batch unlike in clearAllData** — Added `clear_liked_songs` RPC eliminating per-song DELETE loop in SettingsView ([database.rs](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/src/database.rs), [SettingsView.tsx](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/views/SettingsView.tsx))

### CI & Build
- 🔧 **Windows CI 暂时移除** — `lto = true` 与 Windows MSVC 链接器不兼容，CI 矩阵改为仅 macOS，Windows 支持后续处理
- 🖥️ **GitHub Actions runner** — `windows-latest` → `windows-2022` 测试（已回滚）

### Lint & Verification
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings
- ✅ Rust `cargo check` — clean compile

---

## v0.7.12-patch (2026-05-10)

### 🔥 Additional Fixes — Post-release code review

#### P0 — Critical (3)
- 🐛 **Windows build failure** — `lto = true` in `[profile.release]` causes MSVC linker error on Windows; changed to `lto = "thin"` with `codegen-units = 1` ([Cargo.toml](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/Cargo.toml))
- 🐛 **Player sink lifecycle bug** — `sink.take()` on track completion consumed the sink without stopping it, leaving state inconsistent; now properly stops sink and clears `duration` ([player.rs](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/src/player.rs))
- 🐛 **`get_song_play_count` type mismatch** — `fetch_one` + `unwrap_or(0)` mixed `sqlx::Error` with `i64`; changed to `fetch_optional` + `?` + `unwrap_or(0)` ([database.rs](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/src/database.rs))

#### P1 — Important (3)
- 🎚️ **ProgressBar stale closure** — `handleMouseUp` captured stale `displayTime` from closure, causing seek to jump to old position after drag; fixed with `displayTimeRef` ([ProgressBar.tsx](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src/components/player/ProgressBar.tsx))
- 🔇 **`scan_folder` silent error swallowing** — `upsert_songs().unwrap_or((0,0))` hid database errors, preventing encrypted songs from being auto-hidden; replaced with explicit `match` error handling ([commands/song.rs](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/src/commands/song.rs))
- ⚡ **Player thread CPU usage** — `recv_timeout(50ms)` caused busy-loop; increased to 100ms to reduce idle CPU ([player.rs](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/src/player.rs))

#### P2 — Documentation (1)
- 📝 **Symphonia blocking IO noted** — `get_duration_from_symphonia` performs sync file I/O in async context; added comment warning for future `spawn_blocking` refactor ([scanner.rs](file:///Volumes/JZMAC-1T/trae/mus1/Jlocal/jlocal/src-tauri/src/scanner.rs))

---

## v0.7.11 (2026-05-09)

### 🔧 CI 构建修复
- GitHub Actions 构建因 `npm install` peer dependency 冲突失败 → 改用 `--legacy-peer-deps`
- 修复后 `tsc`、`vite build` 全部通过，Rust `cargo build` 编译成功

### 📝 文档归档
- BUGS.md 归档：21 个已修复 CODEX 从详细描述精简为紧凑汇总表，完整记录移至 BUGS_HISTORY.md

---

## v0.7.10 (2026-05-09)

### P1 Bug Fixes (CODEX Final Round)
- 🎯 **Synchronous audio format probe** (CODEX-1) — `probe_audio_file()` verifies file is decodable via Symphonia/Rodio *before* queuing to player thread; corrupt/unsupported files now return immediate error to frontend
- 📁 **Startup music_folder persistence** (CODEX-2) — auto-scan on first launch now creates default directory and writes `music_folder` to DB, preventing "Music folder not configured" errors
- 🛡️ **Lyrics path protection** (CODEX-7) — `get_lyrics` returns proper errors for missing config and path violations instead of silent `Ok(None)`

### P3 Bug Fixes
- 🖼️ **Cover cache COALESCE** (CODEX-17) — `upsert_songs` now preserves existing cover art when re-scan yields no new cover

### Documentation
- 📝 BUGS.md fully updated — 21/23 CODEX items resolved (19 + 2 deferred for E2E/Windows)
- 📝 All docs synced to v0.7.10 (README, CHANGELOG, DEVELOPMENT_LOG)

### Previous CODEX Summary (v0.7.9 cumulative)
> Full CODEX fix history: CODEX-3~19, 21~23 resolved across 3 review batches.
> 2 deferred: CODEX-20 (E2E tests, low priority), Windows-only #3/#4.

### Testing & Verification
- 🧪 142 tests (11 files) — 100% pass rate
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ ESLint `--max-warnings 0` — 0 warnings

---

## v0.7.9 (2026-05-09)

### Rust Backend Optimizations
- 🔧 **Log level correction** — 7 error paths in `player.rs` changed from `info!` to `warn!`/`error!` for proper severity classification
- 🔇 **Scan log noise** — per-song `info!` downgraded to `debug!` in scanner, prevents terminal flooding on large libraries
- 🔇 **Play history log** — `add_play_history()` `info!` downgraded to `debug!`
- 📦 **Vec pre-allocation** — scanner vectors use `with_capacity(500/50/20)` to reduce memory reallocations

### React Frontend Optimizations
- ⚛️ **useCallback for view handlers** — `handleViewChange`/`handleToggleSettings`/`handleToggleLyrics` in App.tsx now memoized, preventing unnecessary Sidebar re-renders
- 🧹 **Inline arrow cleanup** — removed redundant `(path) => toggleHidden(path)` wrapping in LocalView/LikedView
- 🏪 **useShallow selectors** — 5 components (LocalView, LikedView, HiddenView, HistoryView, PlayerBar) optimized with `useShallow` to avoid cascade re-renders from store signal changes
- 💾 **Sort persistence** — sort state saved to `sessionStorage` via new `viewKey` parameter, survives view switches
- 🎵 **DSD playback** — removed `dsd` from UNSUPPORTED_EXTENSIONS in SongList (SymphoniaDecoder already handles it)

### Testing & Verification
- 🧪 142 tests (11 files) — 100% pass rate
- ✅ TypeScript `tsc --noEmit` — 0 errors
- ✅ Rust `cargo check` — clean
- 📊 12 files changed, +161 / -65 lines

---

## v0.7.8 (2026-05-08)

### Theme System
- 🔧 All play buttons, badges, borders, filter tabs now follow theme color dynamically
- 🔧 Sidebar nav items, refresh button, search focus ring use theme primary color
- 🔧 ErrorBoundary retry button uses theme color
- ✨ New `hexToRgba` utility for dynamic opacity support

### Refactoring (Code Quality)
- ♻️ Toast system → `sonner`: deleted 3 files (toastStore + ToastContainer + test) -115 lines
- 🎨 Album color → `colorthief`: Median Cut algorithm replaces single-pixel sampling
- 🎹 Keyboard shortcuts → `react-hotkeys-hook`: +Scope/combo key support, deleted dead hook
- 🛠️ Debounce → `es-toolkit`: 2x faster than lodash, treeshaken ~3kB
- 🔤 Encoding detection → `chardetng` (Mozilla/Firefox): auto-detect GBK/EUC-JP/Shift_JIS
- 🔗 Rust constants unified: SYMPHONIA_EXTENSIONS shared across player/scanner/constants
- Total net code reduction: ~216 lines removed

### Features
- ▶️ LikedView: "Play All" button, independent play queue per view (local/liked/hidden/history)

---

## v0.7.7 (2026-05-08)

### Bug Fixes — 34 bugs fixed across 4 review rounds

#### Round 1: Player Core & Format System (15 bugs)

**Player & Audio:**
- 🐛 Smooth progress bar: eliminated dual-track update race between rAF timer and backend `playback_progress` event. Progress only syncs from backend when gap > 0.3s or position is ahead.
- 🐛 Player thread busy-wait eliminated: replaced `tokio::sync::mpsc` with `std::sync::mpsc`, changed `try_recv() + sleep(50ms)` to `recv_timeout(Duration::from_millis(50))`.
- ✨ Extended audio formats: added AIFF (.aif/.aiff), Opus (.opus), CAF (.caf) support. Unified frontend/backend format constants.
- 🐛 Volume mute sync: added `useEffect` in VolumeControl to sync `previousVolume` state when not muted.
- 🐛 HistoryView: `handlePlayFromHistory` now directly calls `playSong(song)` instead of useless `searchSongs(song.path)`.

**Code Quality:**
- 🔧 Dead code removal: 305 lines eliminated across player commands (`play_next`, `play_prev`), DB methods (`get_next_song`, `get_prev_song`), API functions, and mock implementations.
- 🔧 Library store: removed unused `toggleLikeWithContext` and `toggleHiddenWithContext` methods.
- 🔧 Naming: `SymphoniaFlacDecoder` → `SymphoniaDecoder` (reflects multi-format support).
- 🔧 Scan result: added `metadata_errors: Vec<String>` field to `ScanResult` for better error visibility.

---

#### Round 2: Memory & Error Handling (5 bugs)

**Play Queue:**
- 🐛 Shuffle `removeFromQueue`: changed from index-based deletion to path-based lookup.
- 🐛 `moveInQueue`: `originalQueue` now synchronized with queue operations.

**Error Handling:**
- 🐛 Empty catch blocks eliminated: all `.catch(() => {})` replaced with `handleError(error, context)` or `createErrorHandler('context')`.
- 🐛 10 `console.error` calls in playerStore replaced with `handleError(error, context)`.

**Memory & Lifecycle:**
- 🐛 Timeout management: SettingsView's single ref pattern preventing stale closures.
- 🐛 LyricsView: `currentSongRef` pattern avoids stale closure bugs.

**API Consistency:**
- 🔧 Field name fix: `LyricSource.source` → `type` (with `#[serde(rename = "type")]`).
- 🔧 Lyric source values: `"lrc_file"` → `"external"`.
- 🔧 Rust safety: `unwrap()` → `if let` in lyrics decoder.

---

#### Round 3: Play History & Data Processing (6 bugs)

- 🐛 Play history tracking: new `finalizePlayHistory()` records actual listening duration. Previously always recorded `duration=0, completed=false`.
- 🐛 `playback_progress` guard: `duration=0.0` from backend no longer corrupts frontend state.
- 🐛 Remaining `console.error` spots: 5 more replaced with unified `handleError()`.
- 🐛 `copyDebugLogs`: added clipboard error handling with toast feedback.
- 🐛 SettingsView: fixed two wrong error context strings.
- 🔧 `useAlbumColor.ts`: removed leftover `console.log` debug output.

---

#### Round 4: Folder/Song Management Refactor (8 bugs)

- 🐛 `cleanup_nonexistent_songs`: removed `base_folder` restriction, now checks ALL songs regardless of folder origin. Fixes orphaned songs from deleted secondary folders.
- 🐛 Symbolic link dedup: scanner uses `HashSet<PathBuf>` with canonical paths to prevent duplicate/cyclic scanning.
- 🐛 `upsert_songs`: now returns `(success, errors)` tuple instead of silently discarding failed inserts.
- 🐛 `delete_song` cascade: transaction-based cleanup of `play_counts`, `play_history`, `liked_songs`, `hidden_songs` before deleting from `songs`.
- 🔧 Audio format constants: split `NORMAL_AUDIO_EXTENSIONS` / `ENCRYPTED_AUDIO_EXTENSIONS` / `UNSUPPORTED_AUDIO_EXTENSIONS` for semantic clarity.
- 🐛 SettingsView error handling: 2 `console.error` replaced with `handleError()`, duplicate toast removed, auto-refresh after folder removal.

---

### AI Development Tools
- 🤖 Installed 3 Trae IDE Skills: `tauri-review`, `react-logic`, `music-audit` for automated code auditing.
- 📚 Reference: [jezweb/claude-skills](https://github.com/jezweb/claude-skills) (161⭐)

### Testing
- 🧪 Expanded from 7 files (64 tests) to 12 files (151 tests) — 100% pass rate.
- 🆕 New test files: `playQueueStore`, `toastStore`, `operationLogStore`, `errorHandler`, `songUtils`.

---

## v0.7.6 (2025-03-20)
> Test release for GitHub upload workflow

- ✨ DSF/DFF/DSD format support: playback and duration via Symphonia decoder
- 🔧 Scan optimization: auto-cleanup deleted songs from database
- 🐛 Fixed main/secondary folder management
- 🎨 Adjusted color transition time to 0.7s
- 🐛 Fixed database read-only issues with file permissions

## v0.7.0

- ✨ Dynamic background colors: extract theme color from album covers
- ✨ Multi-folder support: main folder + secondary folders
- 🎨 Smooth transition animations between views
- 🐛 Fixed player core stability issues

## v0.6.5

- ✨ Lyrics display feature
- 📝 LRC lyrics file parsing support
- 🎵 Embedded lyrics extraction from audio files

## v0.6.4

- ✨ New lyrics view
- 🔧 Optimized hide/like logic
- 🎨 Improved sidebar and player bar UI

## v0.6.0

- 🎨 New UI design
- ❤️ Like/unlike songs support
- 📊 Multiple sort options for song library

## v0.5.0

- 🔊 Player core refactor: Actor pattern architecture
- 📋 Playlist support
- 🔁 Loop mode support: single, list, shuffle

## v0.4.0

- 🗄️ SQLite database integration
- 🔍 Fast library scanning with metadata extraction
- 🎨 Album art thumbnail generation
- 🖼️ Virtual scrolling for large libraries

## v0.3.0

- 🎵 Basic audio playback (MP3, FLAC, WAV)
- 🎛️ Volume control and seek support
- 📂 Folder-based music library scanning

## v0.2.0

- 🏗️ Tauri 2 + React project scaffold
- 🎨 Dark theme foundation with Tailwind CSS
- 🖥️ Fixed window layout (1200x750)

## v0.1.0

- 🎉 Initial commit
- 📦 Project structure setup
- ⚙️ Rust + TypeScript toolchain configuration
