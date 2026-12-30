# Changelog

## v1.16.2 (2026-12-31)

> 1.16.2 小版本：按用户指令将 9 号正常检查的 1号与 2号改动直接并入 main 并推进小版本，不再等待 9号大检查。先 `--no-ff` 合入 1号 `session/1-arch-governance @ 1eaeed57`（merge `6b4a3b6e`，保留 6 个提交：`1921c01c`、`a19140ff`、`80ea9bea`、`3cda95c7`、`6c3b3060`、`1eaeed57`），再 `--no-ff` 合入 2号 `session/2-sidebar-nav @ 5065cfa0`（merge `a11a594a`，保留 7 个提交：`940f4d80`、`055f98b3`、`4ea3c9f6`、`be596d88`、`77c968f4`、`18952309`、`5065cfa0`）；两次合并均无冲突。推进前 9号复检 2号最新提交 `5065cfa0` 判为阻塞：2号在 `viewLoaders.ts` 将 `loadArtistsView` 加入 `IDLE_COMMON_PREFETCH_LOADERS`，但 `useStartupWarmup.test.ts` 未同步 `ArtistsView` mock，标准/Pro/Aura 三版全量单测均在预热用例失败（并纠正上一轮对 `77c968f4` 的 Pro/Aura 失败归因）。0号合入时在 `useStartupWarmup.test.ts` 补一行 `ArtistsView` 视图 mock（与其余视图桩件一致，9号探针已验证同文件 17/17 通过），不改生产代码。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史；仅本地 commit + tag，未 push、未构建/打包/安装。

### ✨ 主界面侧栏与导航

- 2号 `940f4d80` / `055f98b3` / `4ea3c9f6`：一级导航改为单层平铺并拆分专辑、歌手入口，顺序保持喜欢 / 歌单 / 本地 / 专辑 / 歌手 / 历史 / 隐藏；收起态 68px 仅保留喜欢 / 歌单 / 本地 / 歌手，展开态 148px 完整显示，底部仅设置按钮，空白区右键可收起/展开。
- 2号 `77c968f4`：修正收起态导航提示位置与导航胶囊裁切，完善导航悬停反馈。
- 2号 `18952309` / `5065cfa0`：一级视图切换时标题与列表文字保持原位，取消整页入场动画与透明度淡入，切换首帧即最终位置；二级详情 `detail-pane-in` 入场动效保留。

### ✨ 按压反馈与专辑浏览

- 2号 `be596d88`：统一主界面点击按压 0.97 与松手回弹反馈，覆盖侧栏导航、专辑卡与歌单卡。
- 2号 `940f4d80` / `055f98b3` / `77c968f4`：专辑与歌手拆为独立入口；专辑详情点击歌手进入独立歌手视图并可返回来源专辑详情，再次点击已激活的专辑回到网格根视图；专辑封面卡与浏览/定位逻辑同步调整。

### 🧱 架构治理

- 1号 `1eaeed57`：抽离封面（`songCoverCache`）与头像（`artistAvatarCache`）无 React 缓存服务，收口 stores→hooks 边界。
- 1号 `a19140ff` / `80ea9bea`：新增 `coverPlayerBridge` 断开 `coverStore` 与 `playerStore` 循环依赖，并接入前端运行时循环依赖守卫。
- 1号 `1921c01c` / `3cda95c7` / `6c3b3060`：统一三版前端门禁并补齐 `check:all` 覆盖；工作流 / Rust / 文档同步门禁改用跨平台 Node 入口；CI 补齐三版前端与架构检查。

### ✅ 验证与版本

- 0号合入后复验（日志 `E:\AI-dev-app\JLocal\logs\v1.16.2-local-verify\`）：`npm run check` 通过（297 passed + 1 skipped 文件 / 2332 passed / 20 skipped）；`npm run check:pro` 通过（298 passed 文件 / 2343 passed / 9 skipped）；`npm run check:aura` 通过（297 passed + 1 skipped 文件 / 2330 passed / 22 skipped）；`check:arch` 通过（473 个生产 TS/TSX 文件 / 1592 条运行时依赖边 / 0 循环 / 0 未解析 / stores→hooks 通过）；`check:workflows` 通过（1 个工作流文件）；`cargo metadata --locked --offline --no-deps` 与 `git diff --check` 通过。未执行三版构建、Rust 全量测试、打包/安装或 macOS 实机。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.16.2`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.16.1 (2026-12-30)

> 1.16.1 小版本：按用户指令合入 5号 `fix/5-mini-material @ 0324bb7e`（merge `d684b9da`，保留 11 个提交历史：`bf0d50aa`、`bbe4c785`、`d5b0023e`、`7db8cac6`、`7a3bd856`、`044b0105`、`0942f8c8`、`5330d5dd`、`38c129c9`、`295c008c`、`0324bb7e`）。分支基于 v1.15.6，合并时仅 `SettingsGeneralTab.tsx` 冲突：保留 v1.16.0 新版 S1 设置页结构，并将 5号 `MiniScrimTestCard` 挂在「常规」与「高级维护」之间。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史；仅本地 commit + tag，未 push、未构建/打包/安装。

### ✨ Windows 小窗液态玻璃

- `7a3bd856` / `044b0105`：重做 Windows 小窗液态玻璃折射材质，改用封面副本实现折射并强化边缘扭曲。
- `0942f8c8` / `5330d5dd` / `295c008c`：玻璃按钮清晰度改为三层径向渐变过渡，边缘高光改为左上定向弧光，提升按钮边缘通透度。
- `38c129c9` / `0324bb7e`：模式键图标改纯白，喜欢键按主题色提亮降饱和并补喜欢动效，完善小窗按键悬停/按压反馈；保留老版薄白材质基线（`7db8cac6`）与深色玻璃回归修复（`bf0d50aa`）。

### ✨ 小窗歌词与遮罩测试

- `bbe4c785`：去掉小窗歌词文字的大半径投影黑块。
- `d5b0023e` / `bf0d50aa`：补充多档小窗遮罩测试与测试 HUD；测试开启时 Esc 只关闭测试 HUD，不误退整窗。
- 设置「通用」新增临时「小窗遮罩测试」卡片（`MiniScrimTestCard`），可切换多档遮罩/自定义峰值并查看测试提示。

### ✅ 验证与版本

- 0号合入后复验（日志 `E:\AI-dev-app\JLocal\logs\v1.16.1-local-verify\`）：`npm run check` 通过（293 passed + 1 skipped 文件 / 2310 passed / 20 skipped）；`npm run check:pro` 通过（294 passed 文件 / 2321 passed / 9 skipped）；`npm run check:aura` 通过（293 passed + 1 skipped 文件 / 2308 passed / 22 skipped）；`git diff --check` 与 `cargo metadata --locked --offline --no-deps` 通过。未执行三版构建、Rust 全量测试、打包/安装或 macOS 实机。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.16.1`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。5号本次未附 9号正式验收交接包，本轮由用户指令直接推进并补跑三版前端检查。

## v1.16.0 (2026-12-30)

> 1.16.0 大版本（第二段 15→16）：按用户指令本地推进并只打 tag，不打包、不安装、不 push。先 fast-forward 合入 9号大检查候选 `accept/9-20261230-10s-2-8-bigcheck @ 0bc58fae`（保留 6 个候选提交历史，含 3号 `session/3-lyrics-10s @ 63b5ba62`、2号 `fix/2-lyrics-cover-blur @ 7e97b4ed`、2号 `fix/2-mac-mini-mode-motion @ 4d34083a`、8号 `fix/8-p14-rail-albums-covers @ 8f012ae7` 与 9号集成修复 `ff638426`/`0bc58fae`），再合入设置细调 `fix/settings-help-shortcut @ b6eb11c5`（merge `2c054ad3`）。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史；用户要求不打包，因此未构建安装包、未安装。

### ✨ 歌词与封面动效

- `ca4db641` / `63b5ba62`：标准版全屏歌词菜单精简为 1 光场版 / 12 黑胶测试档 / 6（Apple 风格）；Pro 保留 1/2/3/4/6/7-1/7-2 并新增 12；测试版窗口标题改为 `测<编号>-<序号>`（正式版标题不变）。
- `1a22f195` / `7e97b4ed`：修复普通歌词页大封面飞行发糊，补齐普通歌词页与全屏歌词之间的封面连续转场；保留 2号 portal/morph 结构并兼容 3号 classic variant。
- `b4c78124` / `a85728c2` / `4d34083a`：歌曲行悬停操作按钮加入 opacity 过渡；右键菜单退场后再打开歌单浮层；补齐 Aura Mini 与全屏歌词封面连续转场及「加入歌单」二级菜单时序。
- `61a9a2b9` / `8f012ae7`：侧栏、专辑详情与歌单封面复用已缓存兜底图；过滤不支持格式占位歌曲的封面预热与回退。
- `0bc58fae`：Agent 歌词样式范围校验接入 12，标准/Pro 白名单同步；`ff638426` 为纯 Prettier 格式整理。

### ✨ 设置页细调

- 快捷键入口从「通用」移到「关于与帮助 → 使用指南」，弹窗精简为 8 条常用快捷键；原全局热键未删除。
- 「初次使用」两条提示词改为横向并排；「复制给 AI 修复」使用主按钮样式更醒目，两个按钮均标明用途，点击后可复制。
- 设置项控件统一靠右；播放页「高级」与通用页「高级维护」改为标题行右侧胶囊按钮；调试页开发者模式、复制日志等控制同步靠右。
- 修复 Pro 设置页测试中对旧「复制日志」按钮 class 的断言（更新为 `inline-flex` / `h-8` 新样式）。

### ✅ 验证与版本

- 9号大检查（`0bc58fae`，详见 `acceptance/handoffs/v1.15.9-推进交接.md`）：三版前端全量、三版 dist 构建、Rust fmt/clippy/test 与隔离 UI 全通过；未在 macOS 构建/实机运行。
- 0号合入后复验（日志 `E:\AI-dev-app\JLocal\logs\v1.16.0-local-verify\`）：`npm run check` 通过（290 passed + 1 skipped 文件 / 2297 passed / 20 skipped）；`npm run check:pro` 通过（291 passed 文件 / 2308 passed / 9 skipped）；`git diff --check` 与 `cargo metadata --locked --offline --no-deps` 通过。未重新执行三版构建或 Rust 全量测试，未打包/安装。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.16.0`；设置页中英文版本历史新增 `src/config/versionHistory/v1_16.ts` 并接入，README、README-zh 与 CHANGELOG 同步；发版前复核 AI 提示词与设置说明无需改动（12 为测试档，不展开写入标准提示词范围）。

## v1.15.8 (2026-12-30)

> 1.15.8 小版本：按用户指令推进累计大检查与设置页 S1 改版。先 fast-forward 合入 9号累计大检查候选 `accept/9-20261230-7-6-bigcheck @ c3937373`（含 7号 `fix/7-base-formats @ 49722a0f` 与 6号 `session/6-automix-stage4 @ 7a850178`），再合入正常检查通过的 5号 `fix/5-toast-slim @ 1178abfd`（merge `47a4f267`），并合入设置页 S1 改版 `feat/settings-layout-s1 @ 4e00d658`（merge `a884d2ec`，解决 AutoMix 卡片/测试冲突并保留直白档位命名与 PRE-ALPHA 标记）。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### ✨ 设置页 S1 改版

- 左侧目录分为「通用 / 界面 / 播放」，底部固定「调试 / 关于与帮助」，全部菜单按钮统一为最长项列宽；语言、快捷键等说明改为标题悬停提示，删除常驻说明并精简文案。
- 通用页最下方独立「高级维护」折叠卡并迁入自动监听文件夹；播放页 AutoMix 置顶，响度对齐（ReplayGain）收进「高级」，无缝播放移除开关并固定开启。
- 界面页背景主题恢复长条卡片布局；液态玻璃质感标记 Pre-Alpha，其余四个主题标记 Beta；AutoMix 标记 PRE-ALPHA。

### ✨ Pro AutoMix

- `58e276b3` 等：升级节拍锁调、调性/和声兼容、结构分析与过渡候选评分、等功率低频所有权交换；锁调时间拉伸仅在过渡重叠期变速，过渡结束自动恢复原速。
- `7a850178`：档位名称改用时长与频率直白描述；制作人模式入口迁至 Pro 歌词右键菜单底部「制作人模式（beta）」开关，移除设置页与播放模式右键旧入口。

### ✨ 提示与工程维护

- `1178abfd`：标准版 / Pro 右下角 Sonner 提示改为更细长外形（垂直内边距 16px→7px，高约 35px），背景、文字、圆角、位置与动效不变。
- `49722a0f` 等：补齐 Pro 独立开发/快速构建入口与 `dist-pro` 产物隔离；前端版次别名收敛到单一配置源；Pro 扩展格式清单改为单表驱动；恢复前端构建目标 `es2021`。

### ✅ 验证与版本

- 9号累计大检查（`c3937373`）：13/13 全量门禁、三版隔离 UI 冒烟与 Pro 制作人模式 7 步回归通过；5号 `1178abfd` 正常检查通过。
- 0号本地复验（含合并冲突处理、Prettier 格式整理与 Rust 未使用变量警告清理后）：`npm run check` 通过（283 passed + 1 skipped 文件 / 2248 passed / 20 skipped 用例）；`npm run check:pro` 通过（284 passed 文件 / 2259 passed / 9 skipped）；`npm run check:aura` 通过（283 passed + 1 skipped 文件 / 2246 passed / 22 skipped）；`cargo fmt --check`、`cargo metadata --locked --offline --no-deps`、`cargo check --locked --offline`、`cargo clippy --locked --offline --all-targets -- -D warnings` 通过。日志留存 `E:\AI-dev-app\JLocal\logs\v1.15.8-local-verify\`。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.15.8`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.15.7 (2026-12-30)

> 1.15.7 小版本：按用户指令合入 3 号 `session/3-lyrics-p4 @ e186bc7b`（merge commit `a7d55733`，基于 v1.15.5，含 3 个歌词提交 `5ff25482`、`38ee9eda`、`e186bc7b`）。9号对冻结 pinned 的正常检查通过（代码审计、定向测试、标准/Pro 隔离 UI 实测），合并前 `git merge-tree` 无冲突；合并后 0号复跑标准/Pro 定向测试通过。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### ✨ 歌词

- `5ff25482`：歌词一 P4 优化左侧歌曲信息与主控布局，长标题左栏省略并保留顶部完整歌名，长歌词自动收敛/换行、多歌手信息完整展示且不溢出；上一首/下一首恢复旧版双三角单层图标。
- `38ee9eda`：歌词 6 修复专辑封面悬停与播放/暂停缩放冲突，按压时不再缩小，暂停收束与恢复回弹更顺。
- `e186bc7b`：歌词 6 模糊背景改用预模糊 PNG 并叠加轻噪点层，减轻油画等封面在暗部的色带。

### ✅ 验证与版本

- 9号正常检查（冻结 pinned `e186bc7b`）：代码/差异审计无阻塞项；标准定向 6 文件 79 passed / 11 skipped、Pro 定向 6 文件 85 passed / 5 skipped；标准/Pro 隔离 UI 三首歌实测通过，歌词 6 悬停/暂停/恢复播放与背景噪点实测通过。
- 0号合入复验：标准版 `npm run check` 通过（281 passed + 1 skipped 文件 / 2242 passed / 18 skipped 用例）；Pro `npm run check:pro` 首次全量有 1 项 `PlaylistsView.test.tsx` 详情页 Esc 用例失败，单文件复跑 40 passed，全量重跑通过（282 passed 文件 / 2252 passed / 8 skipped）；Aura `npm run check:aura` 通过（281 passed + 1 skipped 文件 / 2240 passed / 20 skipped）；`cargo metadata --locked --offline --no-deps` 与 `cargo check --locked --offline` 通过；合并后标准/Pro 6 文件定向测试 79 / 85 passed。日志留存 `E:\AI-dev-app\JLocal\logs\v1.15.7-local-verify\`。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.15.7`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.15.6 (2026-12-30)

> 1.15.6 小版本：修复 `main` 状态并落在「关于」页更新入口重构上（`ca25713` + `8a27e61`）。将关于页的 AI 安装入口升级为独立的「软件更新」卡片，主按钮改为「复制给 AI 更新」，版本检查仍作为次要入口；项目地址改为只复制网址，由用户自行在浏览器打开；检查更新失败不再显示技术红字。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### ✨ 设置「关于」与软件更新

- `ca25713`：关于页补充常驻的 AI 更新提示词入口，为后续独立软件更新区打底。
- `8a27e61`：新增独立「软件更新」卡片，显示当前版本，主按钮为「复制给 AI 更新」，点击复制完整更新指令并提示粘贴给 AI；「检查更新」保留为次要入口。
- `8a27e61`：检查更新失败时改为中性提示「暂时无法联网检查更新，可直接用上面的 AI 更新。」，不再显示 `Releases: Load failed; Tags: Load failed` 等技术错误。
- `8a27e61`：GitHub 项目地址改为显示网址与「复制项目地址」按钮，复制后提示用户自行到浏览器打开；移除不再使用的 `open_external_url` 能力。
- `8a27e61`：更新提示词起点说明、英文翻译、设置页版本历史与相关测试同步。

### ✅ 验证与版本

- 0号本地验证：`npm run check` 通过（280 passed + 1 skipped 文件 / 2235 passed / 18 skipped 用例）；`npm run check:pro` 通过（281 passed 文件 / 2245 passed / 8 skipped）；`npm run check:aura` 通过（280 passed + 1 skipped 文件 / 2233 passed / 20 skipped）；`cargo check` 与 `cargo metadata --locked --offline --no-deps` 通过；关于页与设置页定向测试 60 passed。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.15.6`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.15.5 (2026-12-30)

> 1.15.5 小版本：按用户指令合入 9 号大检查候选 `accept/9-20261230-bigcheck-2 @ df53ebfd`（merge commit `4fb8cc6f`，基线 v1.15.4 `2d8cde3d`），并补提交 0 号 v1.15.4 综合性能回顾文档 `14ed41ce`。候选包含 2 号 P1 动效缺口补齐 4 个提交（`41e232d6`、`ff127588`、`e584aad6`、`6f03bd5c`）。未纳入 5 号版次边界契约（`966aec65`）、3 号歌词 P4/歌词6（`1f82e185`）、6 号 AutoMix（`9a88ba15`）、7 号基础格式与音频健康、2 号后续 P2 残余动效（`03738446`、`3d37ad04`）等其余分支，留待后续检查/版本窗口。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### ✨ 列表与队列动效

- `41e232d6`：歌曲列表移除与封面网格删除加入退场残影与剩余项位移动画，删除时不再瞬间跳变。
- `ff127588`：播放队列「仅保留当前」与清空队列加入行退场和空态淡入过渡。
- `e584aad6`：文件拖入导入遮罩加入出入场过渡。
- `6f03bd5c`：歌词字号菜单、队列更多菜单、主题色取色浮层与 Aura 兜底右键菜单统一退场过渡，关闭后保留末帧淡出并禁用指针命中。

### ✅ 验证与版本

- 9号大检查（最终候选 `df53ebfd`，13 项门禁 + 三版隔离界面）：前端标准 2233 passed / 18 skipped，Pro 2243 passed / 8 skipped，Aura 2231 passed / 20 skipped；三套 build exit 0；Rust fmt、三套严格 clippy 与三套 Rust 全量测试（标准 520 / Pro 665 / Aura 462 passed，0 failed；2 / 7 / 2 ignored）通过；标准/Pro/Aura 隔离界面 0 exceptions / 0 consoleErrors。未覆盖：macOS 实机、真实 reduced-motion/低性能偏好切换、网格多选批量删除/滚动并发、Aura 兜底菜单自然 popup 失败回退；2号检查期间新增 `03738446`、`3d37ad04` 未纳入本候选，留到下一窗口。
- 0号合入复验（版本与文档同步后，日志 `E:\AI-dev-app\JLocal\logs\v1.15.5-local-verify\`）：`git diff --check`、Prettier 与 `cargo metadata --locked --offline --no-deps` 通过；`npm run check` 280 passed + 1 skipped 文件 / 2233 passed / 18 skipped，`npm run check:pro` 281 passed 文件 / 2243 passed / 8 skipped，`npm run check:aura` 280 passed + 1 skipped 文件 / 2231 passed / 20 skipped，均 exit 0。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.15.5`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.15.4 (2026-12-30)

> 1.15.4 小版本：按用户指令合入 9 号大检查候选 `accept/9-20261230-bigcheck-58 @ 35e4c6f8`（merge commit `7e74d427`，基线 v1.15.3 `2514c089`），并合入 0 号退出音频淡出修复 `bc717bf5`（merge commit `b692f139`）。候选包含 5 号 Aura 隔离与修复 10 个提交（`c2ff257d`、`164efbee`、`b3d5d848`、`9abc8318`、`05d1efdf`、`566d2cc9`、`1fb7cd3b`、`34e3dce8`、`d63c0d27`、`2df6ea48`）与 8 号扫描/封面性能 6 个提交（`ea116bdf`、`81911d2b`、`29f3be79`、`f3482004`、`1084bcdd`、`82b6f63e`）。未纳入 6 号 AutoMix（`c6c03512`）、7 号维护性收敛（`8a054164`）等其余分支。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### 📚 曲库与封面

- `ea116bdf` / `81911d2b` / `29f3be79`：扫描预热首屏缩略图，并让冷启动及专辑、歌手、歌单、EntityRail 等入口的首屏封面就绪后再显示；仅新增或封面 token 变化路径参与预热，缩略图缓存预算回收移到预热之后。
- `1084bcdd`：增量扫描复用目录枚举元数据，并跳过未变文件的重复去重处理。
- `82b6f63e`：并行批量读取缩略图，缩短冷启动首屏预载等待。
- `c2ff257d`：侧车歌词探测改用目录索引，降低曲库加载时的探测开销；补充相关单测。

### ✨ Aura (Beta)

- `164efbee` / `05d1efdf` / `566d2cc9` / `9abc8318`：编译期裁剪 Aura 中标准版/Pro 主界面专用的后端命令与模块（封面统计/歌手封面、日志/诊断、格式转换器、输出设备、原生窗口命令等），收敛 Windows 构建警告，并同步精简 Aura 右键菜单与状态。
- `b3d5d848`：修复 Mini 紧凑视口下「新建歌单…」浮层底部被裁切的问题。
- `1fb7cd3b`：macOS Aura 跳过未使用的原生 Swift dylib 编译并移出包体；`34e3dce8` 将 Aura 类型检查与前端产物目录（`dist-aura`）和标准版/Pro 隔离。
- `d63c0d27` / `2df6ea48`：修复 9 号指出的 Aura `clippy::duplicated_attributes` 阻塞，并清理共享模块在 Rust 1.95 下的 clippy 告警。

### 🔊 播放与退出

- `bc717bf5`：退出应用前先淡出停止当前音轨、已调度 gapless 下一首与 AutoMix outgoing（40ms），等待输出缓冲刷完（100ms）后再释放音频后端并结算播放历史，修复退出时类似拔麦克风的“呲”声/卡碟爆音。

### ⚡ 综合性能回顾（v1.12/v1.13 基线 → v1.15.4）

- **UI 切页与首屏封面（开发机 24 首同口径 dev 采样）**：从 v1.13.1（同口径对照 v1.12.4）到优化采样，首屏封面就绪由约 331～441ms 降至约 48～122ms；顶层热切页 paint P95 由约 113ms 降至 53～70ms，掉帧估算由约 22 次降至 4～6 次，最长帧间隔由约 61ms 降至 33～39ms。同一 UI 基准中主进程 RSS 峰值由 v1.12.4 的 174.3MB 至优化采样 149～163MB，未见上升。
- **扫描、首屏与首次拖动（141 首 FLAC release 同机实测，v1.15.0 → v1.15.4）**：首次导入扫描 12.22s → 8.16s（-33%），首屏内容就绪 2.10s → 1.55s（-26%），首次拖动启动 14.58s → 10.40s（-29%）；旧库空缓存首屏 9.94～10.67s → 3.91～3.97s（-60%～-63%），首次拖动 7.55～8.19s → 2.59～2.69s（-64%～-68%）。
- **综合粗估**：多数加载与浏览路径约快 1.5～2.5 倍，首屏封面约快 3～7 倍，切页响应约快 1.5～2 倍且掉帧减少约 70%～80%；提升主要来自减少重复 I/O、重复解码与重复探测、封面合并解码及有界并行和缓存上限，不是靠无节制消耗 CPU / 内存换速度。以上为开发机同口径基准与粗略估算，实际速度因曲库规模、磁盘、缓存状态与机器性能而异。

### ✅ 验证与版本

- 9号大检查（5号+8号联合候选 `35e4c6f8`）：前端标准 276 passed + 1 skipped 文件（2216 passed / 18 skipped），Pro 277 文件（2226 passed / 8 skipped，首轮 `PlaylistsView` Esc 偶发超时后独立复跑通过），Aura 276 passed + 1 skipped 文件（2214 passed / 20 skipped）；三套 build exit 0；Rust fmt、三套严格 clippy 与三套 Rust 全量测试（标准 520 / Pro 665 / Aura 462 passed，0 failed；2 / 7 / 2 ignored）通过；标准/Pro/Aura 隔离界面验证通过，0 exceptions / 0 consoleErrors。未覆盖：8号 141 首冷启动性能未独立复测；Mac Aura 实际打包包内无 dylib 与 Mac Aura 原生右键「加入歌单→新建歌单」实机待补；`PlaylistsView` Esc 偶发超时仍待跟进。
- 0号合入复验（版本与文档同步后，日志 `E:\AI-dev-app\JLocal\logs\v1.15.4-local-verify\`）：`git diff --check`、`cargo fmt --all -- --check` 通过；标准/Pro/Aura 三套 `cargo clippy --locked --all-targets -- -D warnings` 均 exit 0；标准 `cargo test --locked` 520 passed / 0 failed / 2 ignored；Pro `cargo test --locked --features pro-formats --bin jlocal player::` 158 passed / 0 failed / 5 ignored（覆盖合入的 `bc717bf5` 退出淡出相关播放/gapless/AutoMix 路径）；`npm run check:pro` 277 files / 2226 passed / 8 skipped exit 0。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.15.4`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.15.3 (2026-12-30)

> 1.15.3 小版本：按用户指令合入 9 号大检查候选 `accept/9-20261230-bigcheck @ d1e969a9`（merge commit `e789eb80`，基线 v1.15.2 `d25d34d5`）。候选包含 3 号歌词一 P4 光场渐变 `d5b19c0d`（merge `a5bbd327`）、2 号 P2-3/P3-1（`0e802094` 对应 `4ada84e6`、`59aa5818` 对应 `d869c804`）、4 号 Mac 右下角缩放热区 `6dd1a015`（replay 自 `86c5a67f`）与 0 号 macOS 原生 Mini 悬停/歌词遮罩恢复 `d1e969a9`（replay 自 `f0dd4c0`）。未纳入 5 号 Aura（`b0d7dc0f`）、6 号 AutoMix（`a642f4d0`）与 8 号封面缓存（`35b3a3dd`）。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### 🎤 歌词

- `d5b19c0d`：全屏歌词一 P4 背景改为由封面专辑色衍生的暖色/强调色双色光场渐变（`--p4-warm` / `--p4-accent` + 多层 radial-gradient）；切歌时背景与文字过渡采用双层交叉淡入同步衔接，过渡结束后回落单层 active；移除旧 preblur 背景图。

### ✨ 界面与动效

- `0e802094` P2-3：新增 `useSkeletonCrossfade`，加载骨架屏到内容切换时以短交叉淡入代替硬切，覆盖 `.skeleton-crossfade-in` / `.skeleton-crossfade-overlay` 样式与契约测试。
- `59aa5818` P3-1：清空搜索按钮、队列筛选清空按钮、界面缩放选中态与底部播放模式图标补齐统一微状态反馈与退场过渡。

### 🍎 macOS Mini

- `6dd1a015`（源 `86c5a67f`）：macOS 原生 Mini 仅保留右下角缩放热区。
- `d1e969a9`（源 `f0dd4c0`）：恢复 macOS 原生 Mini 专属悬停遮罩与歌词暗幕质感，不再沿用 Windows B 稳边渐变数值。

### ✅ 验证与版本

- 9号大检查（候选树 `d1e969a9`）：前端标准 271 passed + 1 skipped 文件（2197 passed / 16 skipped），Pro 272 文件（2207 / 6），Aura 271 + 1 skipped（2198 / 15）；三套 build exit 0；Rust fmt、三套严格 clippy 与三套 Rust 全量测试（标准 513 / Pro 658 / Aura 513 passed，0 failed；2 / 7 / 2 ignored）通过；标准版/Pro 版隔离界面验证通过（3 首带彩色封面样本曲库）：P4 光场换色与切歌双层交叉淡入、播停/切歌/退出全屏，2号清空搜索/队列筛选退场、播放模式图标微状态、界面缩放选中态与设置页签指示器、多选收拢回归均正常，0 exceptions / 0 consoleErrors。剩余人工确认项：骨架屏真实大曲库冷启动观感、P4 真实歌词与长曲名排版、动效帧率观感、Mac 合并后组合重编译验证、Aura 独立实机。
- 本地复验（版本与文档同步后）：`git diff --check` 通过；`npm run check` 271 passed + 1 skipped 文件 / 2197 passed / 16 skipped，`npm run check:pro` 272 文件 / 2207 passed / 6 skipped，`npm run check:aura` 271 + 1 skipped 文件 / 2198 passed / 15 skipped；`cargo check --locked`（jlocal 1.15.3）通过；日志存于 `E:\AI-dev-app\JLocal\logs\v1.15.3-local-verify\`。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.15.3`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.15.2 (2026-12-29)

> 1.15.2 小版本：按用户指令合入 9 号大检查候选 `accept/9-20261229-bigcheck-9 @ 0cfcdf0f`（merge commit `4d1c6b06`，基线 v1.15.1 `73096568`）。候选包含 3 号歌词一 P4 光场主控前置布局 `422f745d`（1 commit）与 2 号 5 个提交（P1-1 `22ae9033`、P1-3 `139bc4bc`、P1-2 `d9b7fa57`、P2-1 `49b6caed`、P2-2 `650bfcf3`）。快照后新增的 2 号 P2-3/P3-1（`4ada84e6` / `d869c804`，现 7 commits）、5 号 Aura 裁剪 6 commits、8 号性能优化 6 commits 以及独立预览分支 `fix/0-mac-mini-hover-restore` 均未纳入本版本。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### 🎤 歌词

- `422f745d`：歌词一全屏改为 P4 光场主控前置布局：左侧封面 + 无框主控台（标题、歌手/专辑、上一首/播放/下一首、进度条与两端时间）+ 右侧歌词玻璃面板；移除底部旧播放条与旧字号/随机按钮入口，字号仍通过整窗右键菜单调整；`ProgressBar` 同步适配 P4 主控台样式。

### ✨ 界面与动效

- `22ae9033` P1-1：新增 `useSlidingIndicator` / `SlidingTabIndicator`，设置页签与专辑/歌手页分段控件共用滑动选中指示器（280ms gravity-snap；减少动态效果/低性能关闭过渡）。
- `d9b7fa57` P1-2 / `139bc4bc` P1-3：新增 `useOverlayPresence`，全局搜索、歌曲属性弹窗、歌曲/专辑/歌手/歌单右键菜单与歌单选择浮层统一入场/退场（关闭后保留最后内容与定位 150ms 并退场，退场期间禁用指针命中）。
- `49b6caed` P2-1 / `650bfcf3` P2-2：多选勾选与播放行状态反馈加入过渡，多选工具条收起保留末帧再退场；播放队列筛选切换加入 `.queue-list-swap` 淡入替换，移除歌曲时保留退场残影与剩余行位移动画。

### ✅ 验证与版本

- 9号大检查（候选树 `0cfcdf0f`）：前端标准 266 passed + 1 skipped 文件（2179 passed / 16 skipped），Pro 267 文件（2189 / 6），Aura 266 + 1 skipped（2180 / 15）；三套 build exit 0；Rust fmt、三套严格 clippy 与三套 Rust 全量测试（标准 513 / Pro 658 / Aura 513 passed，0 failed；2 / 7 / 2 ignored）通过；标准版/Pro 版隔离界面验证通过，标准版验证 P4 光场主控前置布局、播停/切歌/退出全屏，2号设置页签滑动指示、全局搜索/右键菜单退场、多选收拢、队列筛选/移除 ghost 等路径，0 exceptions / 0 consoleErrors。剩余人工确认项：P4 真实封面/歌词与长曲名排版、2号动效观感/帧率、Pro classic 风格 P4、Aura 独立实机、Mac 跨端。
- 本地复验（版本与文档同步后）：`git diff --check` 通过；`npm run check` 266 passed + 1 skipped 文件 / 2179 passed / 16 skipped，`npm run check:pro` 267 文件 / 2189 passed / 6 skipped，`npm run check:aura` 266 + 1 skipped 文件 / 2180 passed / 15 skipped；`cargo check --locked`（jlocal 1.15.2）通过；日志存于 `E:\AI-dev-app\JLocal\logs\v1.15.2-local-verify\`。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.15.2`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.15.1 (2026-12-29)

> 1.15.1 小版本：按用户指令合入 9 号大检查候选 `accept/9-20261229-bigcheck-8 @ a03e3c64`（merge commit `957cac59`，基线 v1.15.0 `76000517`），并补入 Mac 端已验证的两个提交：`2f1b51db`（对应 Mac `254f67e`，窗口拖拽起点坐标转换修复）与 `00cda0b0`（对应 Mac `edd0dc5`，`.app` 完整 ad-hoc 签名配置）。候选包含 2 号视觉动效收口（`bb85c638` 等 14 个提交）、4 号 `fb9f0af4` Mini 右下角单热区、7 号 `fa13a1ea` Apple AAC iTunSMPB gapless 元数据解析。快照后新增的 2 号 P1 提交（`ec3e8b14` / `b7e50492` / `9a5fecdf`）与 4 号 Mac 分支 `86c5a67` 未纳入本版本。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### ✨ 界面与动效

- 详情切换连线与共享封面手感：补齐专辑、歌手、歌单详情切换的连线过渡与共享封面手感；卡片网格补充近邻 hover 联动。
- 「正在播放」长距离定位滚动：优化长距离定位惯性与落定，并恢复落定时的轻微过冲回弹。
- 播放栏与歌词转场：播放栏切歌文字、单行歌词与封面进出转场补齐淡入过渡；避免封面转场落点二次淡入，减少加载感。
- 侧栏 `EntityRail`：滚动时显示悬浮滚动条；优化 Dock hover 逐帧缩放与布局隔离，降低悬停联动时的布局开销。
- 滚轮惯性：底部播放栏进度条与歌词界面加入滚轮惯性滑行；非 Windows 端点击歌词行立即停止惯性。

### 🪟 Windows Mini

- `fb9f0af4`：仅保留右下角缩放热区，移除其余边缘缩放热区，避免误触缩放。

### 🎼 基础格式

- `fa13a1ea`：解析 Apple AAC `iTunSMPB` gapless 元数据并增强健壮性；新增 `aac_apple_gapless_48.m4a` 测试夹具覆盖 Apple AAC 无缝播放元数据路径。

### 🍎 macOS

- `2f1b51db`（对应 Mac `254f67e`）：`window_health.rs` 将 `NSEvent.mouseLocation` 屏幕全局坐标经 `convertPointFromScreen:` 转为目标窗口 base 坐标后再构造 mouseDown 事件，修复主窗口顶部拖动起拖瞬间窗口跳位。
- `00cda0b0`（对应 Mac `edd0dc5`）：`tauri.conf.json` 的 `bundle.macOS` 增加 `"signingIdentity": "-"`，启用 `.app` 完整 ad-hoc 签名；Mac 端已用 `codesign --verify --deep --strict` 验证通过。

### ✅ 验证与版本

- 9号大检查（候选树 `a03e3c64`）：前端标准版 258 passed / 1 skipped 文件（2159 passed / 16 skipped），Pro 259 文件（2169 passed / 6 skipped），Aura 258 passed / 1 skipped 文件（2160 passed / 15 skipped）；三套 build 均通过；Rust fmt、三套严格 clippy 与三套 Rust 全量测试（标准 513 / Pro 658 / Aura 513 passed，0 failed；2 / 7 / 2 ignored）通过；标准 / Pro 隔离界面冒烟通过，标准版实测 Mini 右下角单热区拖拽 240→291、播放/切歌/打开歌词页正常，全流程 0 exceptions / 0 consoleErrors。Aura 独立实机、2号部分动效观感、EntityRail 溢出滚动条与 Apple AAC 真实听感为剩余人工确认项。
- 本地复验（版本与文档同步后）：`npm run check` 通过（258 通过 / 1 跳过文件，2159 passed / 16 skipped）；`npm run check:pro` 通过（259 文件，2169 passed / 6 skipped）；`npm run check:aura` 通过（258 通过 / 1 跳过文件，2160 passed / 15 skipped）；`git diff --check` 通过。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.15.1`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.15.0 (2026-12-29)

> 1.15.0 大版本：按用户指令合入 9 号大检查候选 `accept/9-20261229-bigcheck-7 @ 648f77d2`（merge commit `142abf42`，基线 v1.14.8 `cf9defb`）。候选包含 3 号 `fa74085` 歌词 6 定稿 62B6、4 号 `3052f2d` Windows Mini 悬停交互层修复、5 号 `69bc2cd` / `8590978` / `4843c21` Aura 空曲库首启引导与右键菜单/弹窗基础边界拆分及入口/显示名收口。快照后提交（4 号 `8a8cbdb8`、5 号 `2e03ce7` 等）未纳入本版本。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### 🎤 歌词

- 歌词 6 定稿 62B6：60 系列收敛为唯一正式歌词 6（Pro / 标准版共用）。背景行 6.8° 轻 3D 后仰，当前行按 3 字小黏连续过渡带逐字扶正；扫光改为 114° 斜扫并随光边仅对字顶做 0.8% 纵向微涌，左右边界与基线稳定。
- 取消样式 6 进度条下方的字号加减与快捷操作区；旧 6 子档偏好自动迁移为 `apple-css`（正式歌词 6）。

### 🪟 Windows Mini

- 将 Mini 悬停交互层与进度条从 `[data-mini-album-surface]` 迁出至缩放把手之上的独立交互浮层（`z-50`，`pointer-events-none` 穿透，仅按钮本身可命中）；缩放热区在按钮之外仍正常拖动缩放，返回键 / 喜欢键悬停与点击反馈恢复，不改变现有视觉。

### ✨ Aura (Beta)

- 空曲库首启：Mini 无当前歌曲且曲库为空时显示「选择音乐文件夹」，点击调用系统目录选择器选择主音乐文件夹并静默扫描；已有曲库但无当前歌曲时显示「播放本地音乐」，点击切到本地音乐歌单开始播放。
- Aura Mini 右键菜单与弹窗从共享代码完全迁出到 `src/aura/mini/`：新增 Aura 专属原生两级菜单、Windows 弹窗面板、兜底菜单与 popup host；共享 `SongContextMenu` / `MiniPopupView` 等移除 Aura 分支，通过 `@edition-mini-menu` 版次别名在标准 / Pro / Aura 之间隔离。
- Aura HTML 入口归位到 `src/aura/htmlEntry.ts`；应用显示名改为各版次 profile 独立提供（标准 `JlocalMusic`、Pro `JlocalMusic Pro (Beta)`、Aura `Aura (Beta)`），`SettingsAboutSection` 统一读取 `EDITION_PROFILE.displayName`。

### ✅ 验证与版本

- 9号大检查（候选树 `648f77d2`）：前端标准版 2130 passed / 16 skipped，Pro 2140 passed / 6 skipped，Aura 2131 passed / 15 skipped；三套 build 均通过；Rust fmt、三套严格 clippy 与三套 Rust 全量测试（标准 510 / Pro 655 / Aura 510 passed，0 failed）通过；标准 / Pro 隔离界面冒烟通过。Aura 独立实机与歌词 62B6 观感为剩余人工确认项。
- 本地复验（版本与文档同步后）：`npm run check` 通过（254 通过 / 1 跳过文件，2130 passed / 16 skipped）；`npm run check:pro` 通过（255 文件，2140 passed / 6 skipped）；`npm run check:aura` 通过（254 通过 / 1 跳过文件，2131 passed / 15 skipped）；`git diff --check` 通过。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.15.0`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.14.8 (2026-12-29)

> 1.14.8 小版本：按用户指令合入 9 号大检查候选 `accept/9-20261229-bigcheck-6 @ 3715615`（merge commit `bcc01fd`，基线 v1.14.7 `e25c50a`）。候选包含 4 号 Mac 原生 Mini 悬停与歌词阴影 B 稳边同步、5 号 Aura Mini 两级右键菜单与歌单/设置动作，以及 Pro 构建跳过仅标准/Aura 适用的 6-1 歌词样式用例的测试口径修正。快照后提交（3 号 `fa74085`、5 号 `d2aab17`、6 号 `9cf2ee2`、7 号 `c57445e`、8 号 `06d1f27` 等）未纳入本版本。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### 🪟 Mac 原生 Mini 与 Aura (Beta)

- macOS 原生 SwiftUI Mini 同步 Windows B 稳边方案：悬停时仅顶部与底部贴边渐变，中段不铺遮罩；歌词模式隐藏底部悬停带，歌词底部渐变峰值降至 0.44、文字阴影降为 0.72/0.44、非当前行 0.42。
- Aura (Beta) Mini 右键菜单改为两级结构：二级子菜单补齐「切换歌单」（我喜欢、本地音乐、自建歌单，按当前播放模式选择起点并开始播放）与「设置 ▸ 选择文件夹」（系统目录选择器选主音乐文件夹，确认后静默更新设置、扫描并刷新曲库，不展示扫描进度界面）。
- 同步菜单在窗口边缘与视口的定位/高度适配、操作反馈与中英文文案。

### ✅ 验证与版本

- 9号大检查（候选树 `3715615`）：前端标准版 2121 passed / 17 skipped，Pro 2132 passed / 6 skipped，Aura 2122 passed / 16 skipped；三套 build 均通过；Rust fmt、三套严格 clippy（标准/Pro/Aura）与三套 Rust 全量测试（标准 510 / Pro 655 / Aura 510 passed，0 failed）通过。
- 本地复验（版本与文档同步后）：`npm run check` 通过（249 通过 / 1 跳过文件，2121 passed / 17 skipped）；`npm run check:pro` 通过（250 文件，2132 passed / 6 skipped）；`npm run check:aura` 通过（249 通过 / 1 跳过文件，2122 passed / 16 skipped）。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.14.8`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.14.7 (2026-12-29)

> 1.14.7 小版本：按用户指令合入 9 号第五轮大检查候选 `accept/9-20261229-bigcheck-5 @ 5f1e1ff`（merge commit `df382a3`，基线 v1.14.6 `9ac5373`）。候选包含 2 号主视图方向性入场、macOS Mini 与主窗弹性过渡、列表↔详情共享封面过渡；3 号歌词右键菜单/字号按钮与菜单视口适配；4 号 Windows Mini 悬停/歌词暗幕 B 稳边；5 号 Aura (Beta) 独立入口、全屏歌词复用、右键/黑闪/圆角/窗口三键修复；6 号 AutoMix 双 Deck 低通短重叠、拍号/乐句、K 加权响度、后台预热与离线评测；7 号基础格式 P1（有损 seek 预卷、内容探测、Vorbis/AIFF/ADTS 收尾、RF64/BW64 + id3、Xing MP3 快速扫描）；8 号封面请求分槽与失效预热恢复。快照后提交（4 号 Mac 原生 Mini 同步 `ba2197e`、6 号后续模块拆分、7 号 rebase 重写哈希同内容 `ea8a3cf`、8 号 `6471090` 与 3 号未提交 WIP）未纳入本版本。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### 🎬 界面与动效

- 主视图切换加入方向性入场动效；专辑、歌手、歌单列表与二级详情共享封面过渡（cover morph），详情内切换实体后返回列表时按当前卡片与实时列数定位。
- 详情大封面移除点击色环并柔化悬停遮罩；详情顶栏对齐并扩大返回按钮热区；「正在播放」定位改为无描边柔和底色呼吸；移除歌曲条目旧按压反馈。
- macOS 原生 Mini 与主窗强化弹性交叉过渡，主界面按 Mini 相对位置方向性展开，记住并恢复往返前主窗位置；对齐 Windows 与 macOS Mini 切换节奏。

### 🪟 Windows Mini 与歌词

- Windows Mini 悬停阴影与歌词模式暗幕收敛为 B 稳边方案：顶部/底部贴边渐变，中段不铺遮罩；歌词模式隐藏底部悬停带并降低歌词底部渐变与文字阴影强度。
- 歌词页字号恢复加减圆钮并统一各歌词页右键菜单；菜单按真实高度夹回视口避免底部裁切；菜单与浮层反馈统一。

### ✨ Aura (Beta)

- 建立独立入口与版次能力表，增加 Aura 内部开发号并显示在主版本信息与日志；隔离原生 Mini 初始化并强制关闭到托盘。
- Aura 全屏歌词复用标准版样式与右键菜单并修正返回小窗；Mini 精简右键菜单；补齐操作反馈与歌单浮层挂载。
- 双端独立初始窗口配置；Windows 歌词态显示自绘三键，Mini 不显示三键、保持纯专辑卡片；Mac/Windows Mini 禁用最大化（macOS 绿键置灰），进入歌词恢复。
- 修复 Aura Mini 右键被拖拽区/事件冒泡吞掉、进入全屏歌词先黑闪、拖动 Mini 时圆角丢失。

### 🎧 Pro AutoMix

- 滤波交接改为每 Deck 独立低通 + 短重叠入场：旧曲低通淡出时新曲干声入场，3-1/3-2/3-3 离线渲染能量谷明显改善，4-2 保持拍点对齐。
- 支持 3/4、6/8 拍号与自适应 2/4/8 小节乐句；加强长静音边界分析；规划器按实际拍号/乐句推进。
- 接入 K 加权感知响度匹配、干声交接入场响度预增益与平滑释放、拍点调度精度埋点与滚动统计；整库后台预热分析与进度事件（仅 Pro）。
- 离线渲染与评测 harness 扩展：覆盖滤波交接各档位，统一规划与新过渡模型。

### 🎼 基础格式与解码

- 有损格式 seek 增加预卷对齐（MP3/Vorbis/AAC/Opus）；基础格式元数据支持按内容魔数探测并补齐 WAV/AIFF/CAF/ALAC/Vorbis/Opus/DSF/DFF 标签读取。
- Vorbis 按 Ogg 末页 granule 裁剪、AIFF 按 COMM 帧数收尾、裸 ADTS AAC 按完整帧计算时长并干净解码结束。
- 新增 RF64/BW64 WAV 元数据与标准版解码（data ≤ u32 范围），支持 RF64 内 `id3 ` 标签与封面；带 Xing/Info 总帧数的 MP3 扫描仅读首帧，避开整文件扫描。
- 新增基础格式封面/标签回归夹具与测试（Vorbis/Opus/DSF/DFF 封面、WAV ID3/INFO、AIFF、RF64 等）。

### 🖼 封面与性能

- 前后台封面请求分槽并恢复失效后全库预热；首屏可见窗口立即启用文件夹封面回退，减少滚动缺图等待。

### ✅ 验证与版本

- 9号第五轮大检查（候选树 `5f1e1ff`）：前端标准版 2105 passed / 17 skipped，Pro 2116 passed / 6 skipped，Aura 2106 passed / 16 skipped；三套 build 均通过；Rust fmt、三套严格 clippy（标准/Pro/Aura）与三套 Rust 全量测试（标准 510 / Pro 655 / Aura 510 passed，0 failed）通过。
- 本地复验（版本与文档同步后）：`npm run check` 通过（248 通过 / 1 跳过文件，2105 通过 / 17 跳过）；`npm run check:pro` 通过（249 文件，2116 通过 / 6 跳过）；`npm run check:aura` 通过（248 通过 / 1 跳过文件，2106 通过 / 16 跳过）。
- 合并后修正 `LyricsView.test.tsx` 的 Prettier 折行（纯格式，无行为改动）。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.14.7`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.14.6 (2026-12-29)

> 1.14.6 小版本：收口设置更新提示体验。移除侧栏设置键红点与启动自动检查/提醒，改为仅在用户主动进入设置页时静默检查，并在设置内「通用」页签显示提示点；更新提示词补齐系统与架构确认、最新有匹配安装包版本核对；关于页按钮文案改为「复制该段提示词给AI」。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建/安装正式包。

### 🔔 更新提示与交互

- 移除启动时自动检查更新及「发现新版本」toast，取消侧栏「设置」按钮上的更新红点；只在用户主动进入设置页后静默检查，提示点仅显示在设置内「通用」页签。
- 关于页复制按钮改为「复制该段提示词给AI」，复制成功提示与说明文案同步调整；说明明确应用只比较仓库版本号，最新版本不一定有匹配安装包。
- 更新提示词补充：先确认操作系统与真实 CPU 架构（Windows x64/arm64，macOS Intel 与 Apple Silicon，M 系列按 arm64，universal 包兼容，Rosetta 等转译环境以真实硬件为准）；逐个版本核对 GitHub Release 实际资产，区分仓库最新版本与三个产品各自「最新有匹配安装包的版本」；无匹配包或版本不高于当前版本时明确说明，不假设最新 tag 一定有包；下载前确认目标版本与安装方式。

### ✅ 验证与版本

- 标准版：`npm run check` 通过（typecheck、lint、format:check；236 个测试文件：235 通过 / 1 跳过，2024 用例通过 / 16 跳过）。
- Pro 版：`npm run check:pro` 通过（typecheck:pro；236 个测试文件，2036 用例通过 / 4 跳过）；`npm run typecheck:aura` 通过。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.14.6`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。

## v1.14.5 (2026-12-29)

> 1.14.5 小版本：按用户指令合入 9 号第二轮大检查候选 `accept/9-20261229-bigcheck-2 @ ca57db6`（merge commit `a8e133c`，基线 v1.14.4 `51e2214`），并追加设置更新提示词 `12215df` 与 Pro 用户可见名称标记 `f051402`。候选含 3 号歌词样式 1 控件与 B3 双栏右键菜单、5 号 Aura (Beta) 原型、6 号 AutoMix 自适应人声衰减/制作人模式选曲/分析持久化、7 号高采样率 M4A 与 MP3/AAC gapless、8 号封面预热与滚动回填、9 号 Agent/CLI 临时停用，以及无编号分支 `fix/win-mini-hover-snap @ fc96e33`（已按用户本轮合入指令纳入，提交人编号仍待补确认）。快照后提交（`ae0bf52`、`12b8500`、`ff40bf9`、`bc54207`、`4877d55` 等）未纳入本版本。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本完成版本推进与 tag，未构建/安装正式包。

### ✨ Aura (Beta) 与产品标识

- 新增 Aura (Beta) 纯听歌端原型：独立构建档位（feature `aura-beta`、`.env.aura`、`tauri.aura.conf.json`）、独立应用标识 `com.jlocalmusic.aura.beta` 与 Aura 图标；启动即 Mini 小窗，双击封面或展开键进入全屏歌词，退出按钮 / Esc 返回 Mini；主界面不渲染，共用标准版曲库、数据库与 `JlocalData`，可与标准版 / Pro 同时安装。
- 候选快照中的 Aura 全屏歌词按当时口径固定经典样式 1；5 号后续调整（`bc54207` 改为复用标准版歌词样式）在快照后，留待下一批验收。
- Pro 用户可见名称标记为 `JlocalMusic Pro (Beta)`（窗口标题、托盘提示、关于页应用名称、更新提示词与文档）；保留应用标识 `com.jlocalmusic.pro`、Windows 安装 `productName` 与 Windows 开机自启注册表值 `JlocalMusic Pro`，避免破坏既有 Pro 安装升级与自启项。

### 🎤 歌词与界面

- 歌词样式 1 播放键与字号控件改为薄玻璃圆钮；上一曲 / 下一曲手势与歌词样式 6 对齐。
- 歌词右键菜单改为 B3 无卡片双栏紧凑仪表盘，支持 0.5s / 50ms / 1ms 偏移档位；后端歌词偏移改按整数毫秒处理。
- 修复 Windows Mini 小窗悬停控制键离开后的亚像素跳变。

### 🎧 Pro AutoMix 与格式

- AutoMix 新增 1–4 kHz 人声频段分析，过渡时仅对旧曲按人声能量动态施加 -2 dB ~ -8 dB 衰减，降低人声打架且不整体压低鼓 / 贝斯。
- 制作人模式随机热播按当前曲 BPM 分档（±2% / ±4% / ±7%）优先选曲，候选池内才按热度加权；分析结果写入 `automix_analysis` 表并校验文件指纹复用。
- 基础格式新增高采样率 M4A 支持、MP3 真实帧时长与 LAME 编码延迟扣除，以及 MP3/AAC gapless 裁剪。

### ⚡ 性能、更新与工具停用

- 封面预热与滚动窗口回填补齐，扫描 / 刷新后的封面失效与预取逻辑细化，减少滚动缺图与重复加载。
- 设置 → 关于的检查更新改为：发现新版本只显示版本提示与「复制升级提示词」；提示词交由 AI 识别标准版 / Pro (Beta) / Aura (Beta)、检查本机安装、说明共存规则并在下载前确认一键安装或仅下载；移除下载链接、更新日志与忽略入口。
- 临时停用 Agent 控制与 CLI / Skill：`jlocal-cli.rs` 移至 `src-tauri/suspended/`，源码保留供后续恢复；`autobins = false` 仅保留 `jlocal` 主程序。

### ✅ 验证与版本

- 9 号候选大检查（Windows 实跑，日志 `E:\AI-dev-app\JLocal\logs\9-bigcheck-20261229-2\`）：标准 / Pro / Aura `check` 均 exit 0（标准 2014 passed / 16 skipped，Pro 2026 passed / 4 skipped，Aura 2014 passed / 16 skipped）；`build` / `build:pro` / Aura vite 构建与三套 Rust `clippy -D warnings`、`cargo test` 全部通过。
- 0 号本轮复跑（日志 `E:\AI-dev-app\JLocal\logs\v1.14.5-release\`）：`npm run check` exit 0（235 passed / 1 skipped，2021 passed / 16 skipped）；`npm run check:pro` exit 0（236 files，2033 passed / 4 skipped）；`npm run build:pro` exit 0；`npm run typecheck:aura` 与 Aura 定向 7 tests 通过；`cargo fmt -- --check`、`cargo check --features pro-formats --bin jlocal` 通过；`cargo test --features pro-formats --bin jlocal branding` 1 passed。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.14.5`；设置页中英文版本历史、README、README-zh 与 CHANGELOG 同步。
- 未覆盖：本轮未做 Windows 实机 UI / 听感逐项走查、未构建/安装 Windows 或 macOS 正式包；Aura 正式包（含括号 productName 的 NSIS / DMG）与 Mac 端复验留待后续；快照后的 3 / 5 / 6 / 7 号新提交留待下一批。

## v1.14.4 (2026-12-29)

> 1.14.4 小版本：按用户指令合入 9 号 v1.14.4 候选大检查 `accept/9-20261229-bigcheck @ 1cb9897`（merge commit `3bdf0ef`）。包含 8 组候选：Windows Pro 安装器图标与升级提示（`c7fc085`）、Apple 歌词 6/7 背景叠层与快速切歌排队（`5751877`）、macOS DMG 品牌背景 logo（`3f87df4` + `09e2446`）、macOS 主窗口拖动修复（`81c4e47`）、全曲库/歌手头像封面预热（`c615d3b` / `e7d8ecc` / `152fee5`）、Pro AutoMix 3-1 滤波收敛与 1-1/1-2/1-3 顺序交接（`3f5d772` / `96f752b`）、Pro 扩展格式 MKA 与 AC-3/E-AC-3/DTS/DTS-HD 裸流及 11 项运行时开关（`b59fc1d` / `43b7d68`）、歌词样式 6/7 试验分版与标准版歌词收敛（`c3c6115` / `47e5b86` / `866ea32`）；整合提交 `8aefa83` 修正 rustfmt，`1cb9897` 清理 Pro clippy 告警。按快照规则，快照后新提交（`fc96e33`、`cda992b`、`a26f779`、`53ea0c5`、`6ef1921`、`79e374c` 及 12-27 旧分支）未纳入本版本。同步 README、README-zh、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建安装包。

### 🎤 歌词与样式

- 修复 Apple 歌词 6/7 背景叠层撕裂与快速切歌排队重影：同曲配色平滑改为原地更新当前场景，快速连续切歌只保留底层与最新目标场景；色团改用径向透明遮罩模拟柔光，去掉大范围 `blur(96px)` 与 `mix-blend-mode: screen`。
- 歌词样式 6/7 试验分版：Pro 菜单提供 6-1-1、6-1-2、6-2、7-1、7-2；标准版按用户确认只保留样式 1 与 6-1，隐藏 6-2。
- 收敛样式 1 胶囊与左上角标识。

### 🎧 Pro 扩展格式

- 新增实验性 MKA 支持，以及 AC-3、E-AC-3、DTS、DTS-HD 裸流播放与元数据支持。
- 设置 → 调试 → 开发者模式新增 11 项 Pro 扩展格式运行时开关：WMA、APE、TAK、MPC、WavPack、TTA 默认开启，MKA、AC-3、E-AC-3、DTS、DTS-HD 默认关闭。

### 🎧 Pro AutoMix

- 3-1 标准滤波降低共振并提高截止下限：截止下限 320Hz → 520Hz，共振上限 0.72 → 0.32，收敛电话音/电吉他染色。
- 1-1、1-2、1-3 改为先收束后进入的顺序交接：旧曲全频平滑淡出到静音，下一首从首个可听点以约 20ms 微淡入进入，不再做 8/4/1.5 秒全频等功率重叠。

### 🖼 封面与性能

- 全曲库封面渐进预热，并保留已挂载视图的预取；后台封面预热收敛为串行，避免冷切页争抢；补齐歌手自定义头像封面预热。

### 🪟 Windows 与 macOS

- Windows：修复 Pro 安装包图标错误与升级安装时强制卸载提示；同步安装器脚本与 Tauri 配置。
- macOS：修复主窗口无法拖动；为 DMG 安装窗口补齐品牌背景 logo（标准版浅蓝底、Pro 深蓝 A 版与蓝调标签托底）。

### ✅ 验证与版本

- 9 号候选大检查（Windows 实跑）：`cargo fmt --check` exit 0；标准/Pro `cargo clippy -- -D warnings` exit 0；`npm run check` 2000 passed / 16 skipped，`npm run check:pro` 2012 passed / 4 skipped；`npm run build`、`npm run build:pro` exit 0；标准版 `cargo test --bin jlocal` 473 passed / 0 failed / 2 ignored，Pro 577 passed / 0 failed / 6 ignored；隔离 dev 双版启动冒烟通过。
- 0 号合并后复跑：`npm run check:pro` exit 0（234 files / 2012 passed / 4 skipped）；`npm run build:pro` exit 0；Prettier、ESLint（`v1_14.ts`）、`cargo fmt -- --check` 通过；日志目录 `E:\AI-dev-app\JLocal\logs\v1.14.4-release\`。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.14.4`；设置页中英文版本历史新增 v1.14.4 条目；README、README-zh 与 CHANGELOG 同步。
- 未覆盖：Mac 专属项未在 Windows 重新验证（Mac 拖动需 Mac 编译实机，DMG 最终 A 版背景未重跑 bundle/Finder 实开，桌面 Intel DMG 未重打）；AutoMix 新听感未用户试听；Windows NSIS 实际打包/安装未执行；本版本未 push、未构建发布包。

## v1.14.3 (2026-12-29)

> 1.14.3 小版本：按用户紧急清理指令，将截至发话时间已提交且可无冲突合入的 6 组分支并入 `main`：8 号头像缓存精确失效与常驻视图性能优化（`c9b1e78`，merge `b618814`）、1 号悬停与按压反馈残留收口（`bd86e06`，merge `505eefe`）、侧栏收起展开动效优化（`62994f2`，merge `3285f54`）、Windows Mini 扩大箭头 B9 图标（`c2946ec`，merge `4d49af0`）、Mac 原生小窗控制与封面渲染修复（`9a7cb39`，merge `b5c7961`）、Pro AutoMix 新档位/听感修复/限幅器（`d81be24`，merge `5c70779`）。同步 README、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建安装包。

### ⚡ 性能与缓存

- 歌手头像缓存改为按实际变化精确失效，扫描或刷新曲库不再无条件清空；扫描完成后仅头像确实变化或旧载荷未知时刷新。
- 常驻顶层视图复用 React 元素并跳过壳层重渲染，`PlayerBar` 与 `MainBackground` 增加 `memo`；反馈文档记录热切 commit 中位 50.7→20.6ms、paint 64.5→37.3ms（Windows 24 首 A/B）。

### 🎨 界面与交互

- 清理封面播放键、Mini 队列关闭按钮与队列行的旧 `active:scale` 按压缩放，补齐全量非测试源码契约测试。
- 侧栏收起/展开过渡收敛，消除内部控件瞬跳；Windows Mini 扩大箭头切换为 B9 加粗样式。
- Mac 原生小窗迁移 B5 扩大键、返回轻弹与缩放交互；封面改用独立 CALayer 渲染，减少闪烁与撕裂。

### 🎧 Pro AutoMix

- 新增 1-4 长融、3-3 轻量长扫、2-3 乐句长混、2-4 乐句快接、4-2 短扫切档位，并同步中英文设置文案与测试。
- 调整过渡听感：移除过渡期基于两轨峰值之和的共同衰减，滤波交接改为滤波态淡出后再以干声起播，2-1 贴拍改为仅拍点对齐不变速。
- 新增主轨样本级前瞻峰值限幅器（5ms 延迟、ceiling=0.98、左右声道联动），仅在非滤波类双轨等功率交叉期间启用，降低过渡期峰值与削波。

### ✅ 验证与版本

- 0 号 Pro 侧门禁：`npm run check:pro` exit 0（232 files / 1983 passed / 2 skipped）；`npm run build:pro` exit 0；`cargo fmt -- --check` exit 0；Prettier `v1_14.ts` exit 0。
- Rust 定向：`cargo check --features pro-formats --bin jlocal` exit 0（1 条 `match_tempo_rate` dead_code 警告）；`player::automix` 54 passed / 0 failed / 4 ignored；`scanner::tests` 9 passed / 0 failed。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.14.3`；设置页中英文版本历史新增 v1.14.3 条目。日志目录 `E:\AI-dev-app\JLocal\logs\v1.14.3-release\`。
- 未覆盖：未在 Mac 上重新构建/实机验证 `JlocalNativeMini.swift`；未做 Windows 真机 UI 逐项目测与安装包构建。

## v1.14.2 (2026-12-28)

> 1.14.2 小版本：按用户紧急指令合入 9 号已复测的歌词分支 `session/3-lyrics-apple-6-options @ 4d89113`（8 个提交，merge commit `9bba3e9`）。同步 README、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建安装包。

### 🎤 歌词样式 6/7

- 歌词样式 6 新增 6-1 / 6-2 逐字上浮动效选项，并同步支持字号菜单与样式持久化。
- 完善样式 6/7 全屏背景、退出键与播控按钮反馈；调整心形按钮留白与圆形按键外圈尺寸，修正扫光直边背景板与全屏切换图标几何。
- 统一播控、退出键与「回到当前播放」的悬停/按压过渡和定位。

### ✅ 验证与版本

- 0 号 Pro 侧门禁：`npm run check:pro` exit 0（231 files / 1973 passed / 2 skipped）；`npm run build:pro` exit 0；`cargo fmt -- --check` exit 0。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.14.2`；设置页中英文版本历史新增 v1.14.2 条目。

## v1.14.1 (2026-12-28)

> 1.14.1 小版本：按用户紧急指令合入 9 号复核的 3 个候选修复（封面缓存精准失效 `d0ff187`、播放器封面悬停回缩抖动 `ed2801b`、Windows 小窗控制键与暗幕反馈 `0af079b`），并补入 1.14 Pro Windows 启动失败修复 `5a23c8b`（v1.14.0 发布后提交未合入）及 App 启动测试等待稳定性 `d493eb6`；另补齐启动测试用例自身超时。同步 README、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建安装包。

### 🪟 Windows 修复

- 修复 Windows Pro 版启动失败（重复创建 `main` 窗口）的问题，窗口标题正确显示为 `JlocalMusic Pro`。
- Windows Mini 小窗：优化进度条显示层级与悬停光感；上下暗幕改为整窗多段缓动渐变并降低歌词遮罩峰值；收小上一首/下一首的悬停与按压缩放反馈。

### 🎨 播放与封面

- 修复封面悬停放大回缩时的抖动：过渡帧保持连续亚像素尺寸，仅在停稳后按设备像素对齐。
- 扫描或刷新曲库后仅失效实际变化的封面缓存，减少当前封面与列表封面闪空重载；扫描前后封面快照缺失时安全回退全量失效。

### ✅ 验证与版本

- 0 号 Pro 侧门禁：`npm run check:pro` exit 0（229 files / 1941 passed / 2 skipped）；`npm run build:pro` exit 0；`cargo fmt -- --check` exit 0；`cargo test --features pro-formats --bin jlocal scanner::tests` 9 passed / 0 failed。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.14.1`；设置页中英文版本历史新增 v1.14.1 条目。

## v1.14.0 (2026-12-28)

> 1.14.0 大版本：按用户指令将 9 号冻结总候选 `accept/9-20261228-total-reconcile @ b39d109` 直接 fast-forward 合入 `main`（基线 `v1.13.7` `b32fe64`），纳入 1 号整体框架与弹层反馈、5 号 Windows Mini、7 号 Pro 扩展格式、6 号 Pro AutoMix、8 号性能优化及 9 号开发配置与门禁修复；同步 README、CHANGELOG 与设置页中英文版本历史。本版本仅本地 commit + tag，未 push、未构建安装包。

### ✨ Pro 扩展格式与 AutoMix

- 新增 APE、TAK、MPC 播放与元数据支持（Pro）：覆盖模式识别、时长解析、标签与封面、扫描占位与截断/异常文件失败处理；标准版保持占位隐藏并拒绝播放，`.mp+` / `.mpp` 仍拒绝。
- Pro AutoMix 扩展为柔滑（Smooth）、节拍（Beat）、滤波（Filter）、切点（Cut）四类过渡家族，新增 1-2 短叠、1-3 自然、2-2 快接、3-2 快切、4-1 直切等细分档位。

### 🎨 界面与交互

- Windows Mini 小窗：优化点击、双击、边缘缩放与扩大反馈；扩大图标采用 B5 定稿，右上角按钮先轻弹反馈再退出；放宽控制键与封面热区并调整双击判定，放大边缘与右下 L 形顶层缩放带优先响应，避免相邻透明热区互抢。
- 统一对话框与弹层按钮的悬停放大与按压回弹反馈，清理旧 `active:scale` 写法。

### ⚡ 性能与体验

- 顶层视图优化：预热后首次进入同步挂载、视图常驻改用 Activity、隐藏态虚拟列表缓存测量并保持滚动位置、侧栏悬停预热目标缓存、恢复视图时不重复拉取详情与动画。
- 设置页优化：屏外卡片跳过布局绘制，降低设置页渲染开销。

### 🧱 工程与构建

- 1 号整体框架：拆分 `versionHistory` 与英文词典静态模块，补齐 Pro 独立 tsconfig 类型检查并去重双版门禁。
- 开发配置：精简 Cargo dev/test 调试信息；清理 AutoMix clippy 告警并完善标准版 Rust 条件编译门禁；补全双版 AutoMix 别名契约测试。

### ✅ 验证与版本

- 9 号冻结树 `b39d109` 最终门禁：`cargo fmt --check` exit 0；标准版 clippy/test 455 passed / 2 ignored / 0 failed；Pro 版 clippy/test（FFmpeg 9.1 PATH）540 passed / 6 ignored / 0 failed；标准版 `npm test` 227 files / 1927 passed / 6 skipped；Pro 版 `npm run test:pro` 227 files / 1931 passed / 2 skipped（首跑仅 `AppStartupToast` 5000ms 超时，单文件 5/5 通过、全量复跑通过）；`npm run build` 与 `npm run build:pro` exit 0。
- 0 号合并后复核（2026-12-28）：`npm run check` exit 0（227 files / 1927 passed / 6 skipped）；`npm run check:pro` exit 0（227 files / 1931 passed / 2 skipped）；`npm run build` exit 0；`npm run build:pro` exit 0。
- 版本同步：`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src/config/index.ts` 均为 `1.14.0`，新增 `src/config/versionHistory/v1_14.ts` 并接入版本历史聚合入口。

## v1.13.7 (2026-12-28)

> 1.13.7 小版本：按用户指示合并 9 号测试清理分支 `fix/9-test-cleanup @ 5a417f5`（两笔提交：`b325163` 合并重复 Tailwind v4 兼容契约测试、`5a417f5` 修复 `folder_watch` TTL 测试对系统启动时长的依赖）。仅测试与测试体调整，不改应用运行逻辑；同步 README、CHANGELOG 与设置页宏观版本介绍。本版本仅本地 commit + tag，未 push、未构建安装包。

### 🧪 测试与稳定性维护

- 合并 `LyricsTailwindCompat.test.ts` 与 `UiTailwindCompat.test.ts` 为共享规则表的 `TailwindCompat.test.ts`，保留歌词与 D1 视图/组件两套扫描范围。
- `folder_watch` 存储缓存刷新测试改用未来时间点构造 TTL 场景，消除对系统启动时长（`Instant::now() - 6h` 下溢）的依赖，生产逻辑未改。

### ✅ 验证与版本

- 9 号分支验证：`npm run check` 217 files / 1860 passed / 6 skipped；`npm run check:pro` 217 files / 1864 passed / 2 skipped；`cargo fmt --all -- --check`、`cargo test --offline` 449 passed / 0 failed / 2 ignored。
- 0 号合并后复验：`npm run check:pro` exit 0（217 files / 1864 passed / 2 skipped；首次运行 `AppStartupToast.test.tsx` 单项因并发负载 5000ms 超时，单文件复跑 5/5 通过且全量复跑通过）；`npm run build:pro` exit 0（Vite built 9.65s）；`cargo fmt --all -- --check` exit 0；`cargo test --offline folder_watch::tests::storage_cache_refreshes_on_root_change_ttl_or_unreachable -- --nocapture` 1 passed / 0 failed（450 filtered）。
- 版本 1.13.7 已同步 `package.json`、`package-lock.json`、`src/config/index.ts`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 及设置页版本历史。

## v1.13.6 (2026-12-28)

> 1.13.6 小版本：按用户指示合并 9 号已验收候选 `accept/9-20261228-devcfg-motion @ 1ef16f7`（含开发配置第 3 项 `abc8c96` 与歌单新建占位卡反馈 `1ef16f7`），以及 0 号自行修改并自测的日志诊断精简修复 `fix/log-copy-only @ 9261ab2`。同步 README、CHANGELOG 与设置页宏观版本介绍；本版本仅本地 commit + tag，未 push、未构建安装包。

### 📋 日志与诊断精简

- 设置页“日志与诊断”仅保留“复制日志”按钮，移除日志时间线、筛选、搜索、刷新、历史日志、清空与“导出诊断”入口。
- 点击“复制日志”由后台生成完整诊断文本（当前会话内存日志、持久化日志、前端操作日志与最近崩溃报告，按平台能力）并写入剪贴板，失败时提示“复制失败”。

### 🎨 歌单界面反馈

- 统一歌单新建占位卡的悬停放大与按压回弹反馈，内层加号跟随分组缩放。

### ✅ 验证与版本

- 9 号候选取证：`check` 218 files / 1866 passed / 6 skipped、`check:pro` 218 files / 1870 passed / 2 skipped、双版构建通过、隔离界面 15/15 PASS（见 Windows 全量反馈 17:15 记录）。
- 0 号自测（日志精简分支）：标准版 `npm run check` 217 files / 1860 passed / 6 skipped；Rust `commands::logs` 2 项通过；合并后复跑 `npm run check:pro`（218 files / 1865 passed / 2 skipped）、`npm run build:pro` 与 Rust 日志命令测试 2 项通过。
- 版本 1.13.6 已同步 `package.json`、`package-lock.json`、`src/config/index.ts`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 及设置页版本历史。

## v1.13.5 (2026-12-28)

> 1.13.5 小版本：按用户指示合并 9 号已验收的两条 v1.13.4 基线候选——7 号 followups `accept/9-20261228-followups-v1314`（`4af0eb1`）与 Windows Mini `accept/9-20261228-win-mini-v1314`（`498d18c`）。两项改动文件无重叠，`git merge-tree` 预检无冲突；同步 README、CHANGELOG 与设置页宏观版本介绍。本版本仅本地 commit + tag，未 push、未打包安装包。

### 🪟 Windows Mini 小窗

- 重做 Windows Mini 小窗玻璃质感与悬停反馈，播放键居中对齐、控制键布局更统一，播放队列支持平滑滚动并自动居中当前曲目，切歌后保持当前行可见。
- 进入或退出 Mini 时清理残留 toast 提示，避免主界面提示带入小窗。

### 🎵 歌词与队列修复

- 修复无歌词/空歌词解析结果写入负缓存，导致追加歌词文件后切回歌曲仍不显示歌词的问题。
- 修复暂停态撤销清空队列时短暂恢复播放的问题。
- 修正队列移除操作日志记录到相邻歌曲的问题，并清理 Mini 窗口尺寸持久化残留。

### ✅ 验证与版本

- 9 号验收：followups 候选与 Windows Mini 候选均通过双版 check/build 与隔离界面回归（followups 37/37 PASS；Windows Mini 主回归与控键 7/7 PASS）。
- 合并后 0 号复跑 `npm run check`（217 files / 1865 passed / 6 skipped）、`npm run check:pro`（217 files / 1869 passed / 2 skipped）与 `npm run build:pro` 均通过。
- 版本 1.13.5 已同步 `package.json`、`package-lock.json`、`src/config/index.ts`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 及设置页版本历史。

## v1.13.4 (2026-12-28)

> 1.13.4 小版本：按用户指示转正 9 号已验收的 4 号播放队列持久化候选分支 `accept/9-20261228-queue-persist`（基于 v1.13.3 `2a9490c`，HEAD `e933602`）。同步 README、CHANGELOG 与设置页宏观版本介绍；本版本仅本地 commit + tag，未 push、未构建。

### ⚡ 播放队列体验

- 播放队列持久化拆分为轻量会话快照与队列结构快照：切歌只更新当前曲目会话，减少高频写入与序列化开销，同时保留队列与当前歌曲重启恢复
- 启动首屏仅读取轻量会话快照，完整队列随后水合补齐
- 旧版整包播放队列快照自动迁移到新格式，保留当前歌曲、队列顺序与来源上下文

### ✅ 验证与版本

- 9 号验收通过（候选 `e933602`）：双版 check/build 通过，隔离界面 42/42 PASS（切歌结构 key 字节不变、重启恢复、清空删除 key、旧 `play-queue` 迁移）
- 版本 1.13.4（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.13.4`，未 push、未构建
## v1.13.3 (2026-12-28)

> 1.13.3 小版本：按用户指示转正 9 号悬停动效收口第 4 组候选分支 `accept/9-20261228-motion-g4`（基于 v1.13.2 `ea11e6b`，HEAD `95990b4`）。同步 README、CHANGELOG 与设置页宏观版本介绍；本版本仅本地 commit + tag，未 push、未构建。

### ✨ 悬停与按压反馈

- 歌手详情可点击统计胶囊统一 Dock 悬停放大与按压回弹（`95990b4`）
- 专辑页「浏览方式」「歌手排序」「专辑排序」分段筛选统一采用柔和按压与状态层反馈（`95990b4`）
- 「清除歌手筛选」X 按钮统一 Dock 悬停 / 按压缩放（`95990b4`）

### ✅ 验证与版本

- 9 号隔离界面实测：`verify-g4.mjs` 18/18 PASS（分段筛选 8/8、统计胶囊 7/7、清除歌手筛选 X 4/4）
- 自动门禁：`npm run check` 212 files / 1839 passed / 6 skipped；`npm run check:pro` 212 files / 1843 passed / 2 skipped；候选分支 `build` / `build:pro` 通过；本轮仅改前端组件 / 样式契约测试，未重跑 Rust 测试
- 版本 1.13.3（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.13.3`，未 push、未构建
## v1.13.2 (2026-12-28)

> 1.13.2 小版本：按用户指示转正 9 号悬停动效收口大测试通过的候选分支 `accept/9-20261228-motion-polish`（基线 v1.13.1 `68d6e5e`，HEAD `865e035`，含首轮 3 组提交 `25a95e2`、`a7d36eb`、`5f50fa4` 及共享 CSS 修复 `865e035`）。同步 README、CHANGELOG 与设置页宏观版本介绍；本版本仅本地 commit + tag，未 push、未构建。

### ✨ 悬停与按压反馈

- 歌词页与歌词菜单按钮统一 Dock 悬停缩放（`25a95e2`）
- 歌单 / 歌手封面选择器悬停放大缩略图（`a7d36eb`）
- 队列清空筛选与全局 / 本地 / 歌单 / 歌手详情清空搜索按钮统一 Dock 缩放（`5f50fa4`）
- 修复 `.dock-hover-scale` 默认倍率覆盖组件自定义倍率的问题，恢复设置页标签、Apple 歌词播控、Mini 播放器、PlaylistCards、AlbumCoverCard 等既有控件的悬停 / 按压反馈（`865e035`）

### ✅ 验证与版本

- 9 号隔离界面大测试：修复后 `bigtest-final.mjs` 26/26 PASS（歌词第 1 组、封面选择器第 2 组、清空 X 第 3 组及设置页既有显式倍率抽查）
- 自动门禁：`npm run check` 212 files / 1838 passed / 6 skipped；`npm run check:pro` 212 files / 1842 passed / 2 skipped；`npm run build` / `build:pro` 通过；本轮仅改前端 CSS / TSX / 测试，未重跑 Rust 测试
- 版本 1.13.2（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.13.2`，未 push、未构建
## v1.13.1 (2026-12-28)

> 1.13.1 小版本：按用户指示转正 9 号验收集成分支 `accept/9-20261228-lyrics-bigtest`（基于 v1.13.0 `05db385`，合入 3 号 `session/3-lyrics-apple` `466b8a8` 整分支及 4 项歌词 UI 修复 `ff1342b`、`d7e4885`、`db78485`、`43bcda3`，候选 HEAD `43bcda3`）。同步 README、CHANGELOG 与设置页宏观版本介绍；本版本仅本地 commit + tag，未 push、未构建。

### 🎼 Apple 歌词样式

- 新增歌词样式 6（标准版 / Pro 版均可用，CSS Mask 版）与样式 7（Pro 版专属，增强 LRC 逐词 Token），标准版不包含样式 7 组件与资源
- 增强 LRC 逐词时间标签解析；样式 6/7 补齐播放 / 暂停弹动与封面联动、切歌完整淡出再淡入、播放模式循环、喜欢、字号、退出控件、扫光与进度条合成层优化
- 标准版 / Pro 版歌词样式菜单、Agent 提示词与 CLI 文案同步新样式范围

### 🛠️ 歌词界面修复

- 样式 6/7 上一曲 / 下一曲滚动动画只作用于被点击按钮（`ff1342b`）
- 极低进度进度条保留圆角最小宽度，避免起始 / 最左端呈方形（`d7e4885`）
- 歌词全屏“加入歌单”圆形按钮图标略右移居中（`db78485`）
- 样式 6/7 播放键图标放大居中并消除悬停顶部细缝（`43bcda3`）

### ✅ 验证与版本

- 9 号集成大检查：`npm run check` 212 files / 1833 passed / 6 skipped；`npm run check:pro` 212 files / 1837 passed / 2 skipped；双版 `build` 通过；Rust 标准 449 passed、Pro 471 passed（各 2 ignored），fmt / clippy 通过
- 9 号 4 项修复后：双版 `check` / `build` 通过
- 0 号版本整理后复跑：`npm run check` 212 files / 1834 passed / 6 skipped；`npm run check:pro` 212 files / 1838 passed / 2 skipped
- 版本 1.13.1（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.13.1`，未 push、未构建

## v1.13.0 (2026-12-28)

> 1.13.0 大版本：按用户指示仅推进版本号并整理文档，无新增代码合并（未等待 9 号版本前集成大测）。版本基于 v1.12.5 `287f8a4`，保留其封面 / 头像修复与 Pro Agent 边界；同步 README、CHANGELOG 与设置页宏观版本介绍。本版本仅本地 commit + tag，未 push、未构建。

### 📦 版本整理

- 无新增代码改动；沿用 v1.12.5 已包含的封面与头像修复、损坏封面自愈及 Pro 版专属 Agent 控制 / CLI 边界

### ✅ 验证与版本

- 本轮仅改版本号与文档，未改业务代码；`npm run check` 通过（208 files / 1792 passed / 5 skipped）
- 版本 1.13.0（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.13.0`，未 push、未构建

## v1.12.5 (2026-12-28)

> 1.12.5 小版本：合入 9 号第 6 批已验收通过的 5 笔提交（`252a7fa`、`6fc399f`、`26a8b8f`、`08f585c`、`01e4652`）；未纳入尚未验收的 7 号修复与第 7 批。文档从简同步 README、CHANGELOG 与设置页宏观版本介绍。本版本仅本地 commit + tag，未 push、未构建。

### 🖼️ 封面与头像

- 封面回退按专辑归属歌手匹配，归一化专辑回退候选并同步同专辑回退状态，统一批量回退顺序（`ac9d0d3`、`8a1a1af`、`26be219`）
- 清理已删除的歌手头像缓存；损坏封面自愈，局部刷新后扩大缓存失效范围（`26be219`、`9e591f6`）

### 🧩 Pro 边界

- Agent 控制与 Agent CLI 仅在 Pro 版保留，标准版不再编译或提供相关入口（`07cd377`）

### ✅ 验证与版本

- 前端标准：`npm run check`（typecheck / ESLint / Prettier + Vitest）通过，208 文件 / 1792 passed / 5 skipped
- 前端 Pro：`npm run check:pro` 通过，208 文件 / 1796 passed / 1 skipped
- Rust：`cargo fmt --check`、`cargo clippy --all-targets --offline -- -D warnings`、`cargo test --offline --bin jlocal`（449 passed / 0 failed / 2 ignored）与 `cargo test --offline --features pro-formats --bin jlocal`（471 passed / 0 failed / 2 ignored）通过
- 转正门禁修正：`bc08a71` 修正封面自愈测试中的 `clippy::cloned_ref_to_slice_refs`（仅测试代码，不改变行为）
- 版本 1.12.5（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.12.5`，未 push、未构建

## v1.12.4 (2026-12-27)

> 1.12.4 小版本：合入 9 号 22:21 分批验收回执中已落盘通过的 17 笔提交（2 号主题 / 无障碍 / 歌单浮层 / 设置 5 笔、4 号播放错误 1 笔、3 号歌词 7 笔、1 号界面别名规范化 1 笔、8 号封面与头像 3 笔），未纳入 9 号判定不通过的 `645860e`、`2c0d46f`（仅格式门禁未通过）、`4fe6f24`，也未继续等待其后批次。同步 README、设置页宏观版本介绍与 CHANGELOG。本版本仅本地 commit + tag，未 push、未构建。

### 🎨 主题与界面

- 主背景取色完成后由上一首封面色平滑过渡到新主题色，避免取色过程中闪回默认色（`8ae4ce3`）
- 主容器、侧栏、底栏、窗口控制与背景设置消费同一展示色，切换时表面过渡统一（`3f9130d`）
- 歌单选择 / 添加浮层移除外层滚动条，仅内部选项列表收缩滚动，底部操作按钮始终可见（`a992d18`）

### ♿ 无障碍与低性能

- 新增运行时媒体查询订阅工具，系统「减少动态效果」「降低透明度」变化立即同步，无需重启；开启减少动态效果时颜色过渡与背景旧层淡出立即落到最终状态（`6e9bd99`）

### 🎵 播放与错误处理

- 播放失败事件携带操作代号并丢弃过期事件，避免旧错误事件影响当前播放操作状态（`c5780ed`）

### 🎼 歌词

- 歌词解析为空时显示具体原因并写 warn 日志，不再只显示默认「暂无歌词」（`43c73b0`）
- 无时间轴歌词改为静态文本展示，保留原文并提示「无时间轴歌词 · 静态显示」（`a979701`）
- 无歌词提示文字透明度类名统一为合规 Tailwind 档位（`e8d5245`）
- 提升无 BOM UTF-16 中文歌词端序识别健壮性，补充低 ASCII 占比中文歌词用例（`5c09993`）
- 支持读取 TXXX:LYRICS 与 SYLT 内嵌歌词（SYLT 仅接受歌词类型与毫秒时间戳帧），补充回读用例（`e3c89ce`）
- 仅有翻译后缀歌词文件时自动作为主歌词兜底，并在译文超大时给出提示（`ca2310a`）
- 补充 TXXX:LYRICS 与 SYLT 内嵌歌词写入后的文件回读回归测试（`47ef441`）

### 🖼️ 封面与头像

- 统一 Mini 专辑代表封面来源并刷新已挂载的歌手头像，避免切歌或局部刷新后停留在旧图（`a0b2fbc`）
- 头像迁移增加落盘标记与缓存去重，防止已删除头像被迁移回写；缩略图失效时即使磁盘文件缺失也同步清理内存缓存（`77e5200`）
- 运行时优先读取资料目录中的权威封面并保护封面同步状态，导入后封面结果与数据库及时更新（`c2102f7`）

### 🧹 界面底层整理

- 规范化 Tailwind v4 旧工具别名（`flex-shrink-0` → `shrink-0`、`placeholder-*` 等），不改变界面观感（`d65434b`）

### ⚙️ 设置

- 设置页「介绍」内容并入「通用」页并移除独立页签；标准版隐藏「调试」页签（Pro 保留），旧缓存停留在已隐藏页签时自动回退通用页（`cf24ad4`）

### ✅ 验证与版本

- 前端：`npm run check`（typecheck / ESLint / Prettier + Vitest）通过，208 文件 / 1791 passed / 5 skipped
- Rust：`cargo fmt --check`、`cargo clippy --all-targets --offline -- -D warnings`、`cargo test --offline --bin jlocal`（444 passed / 0 failed / 2 ignored）通过；`cargo test --offline --features pro-formats --bin jlocal`（458 passed / 0 failed / 2 ignored）通过
- 合入整合修正：9 号临时验收树在 `player.rs` 切设备恢复失败分支遗漏了把 `client_operation_id` 传入 `emit_playback_error`，0 号按原验收提交 `c5780ed` 的意图补回，保留播放失败事件操作代号并消除 unused variable
- 版本 1.12.4（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.12.4`，未 push、未构建

## v1.12.3 (2026-12-27)

> 1.12.3 小版本：合入 9 号验收通过的 19 笔已完成提交（1 号界面底层 3 笔、2 号主题与低性能 3 笔、4 号播放与 Mini 2 笔、7 号曲库 / Pro 5 笔、6 号播放线 6 笔），未纳入 9 号判定「部分通过」的 `hover-feedback-sweep` 与验收表外的测试版标识提交。6 号与 7 号都包含 FFmpeg EOF 补齐：合并时采用 7 号抽出的 `pad_silence_to_declared_end` helper，并补回 6 号的 `current_frame > 0` 保护，避免起始即失败的文件被整首静音当成成功播放。同步 README、设置页宏观版本介绍、CHANGELOG 与英文版本历史（补齐此前缺失的 v1.12.2 英文条目）；本版本不构建安装包、未 push。

### 🎨 启动与主题

- 启动即进入 Mini 时挂载独立主色同步并加载初始封面取色，不再等切歌后才恢复主色（`a5a1455`）
- 低性能模式不再给 `.m3-state:hover::before` 与 `.pb-btn:hover::before` 叠加模糊，避免晚于主题样式覆盖 Windows `backdrop-filter: none` 降载（`7b874fd`）
- 切歌待取色期间通过 `coverStore` 共享上一首已解析配色，新挂载组件也能拿到上一首封面色；清空歌曲后复位（`39e996b`）

### 🎵 播放与无缝播放

- 系统媒体封面按需发送：同一首歌同一封面只在首次 / 变更时发送，同步失败限流日志并允许下次补发；`playback_error` 不再由事件与发起命令重复 toast（`9617f1e`）
- `track_finished` 携带曲目 path 并忽略过期完成事件；切歌 / 加载中跳过自动下一首；后端未加载时忽略 seek，修正界面进度与重播位置不一致（`ec30e0c`）
- 预解码准备失败与暂停均清空 prepared / scheduled 并推进 epoch，避免过期下一首被调度（C-23，`e6472bd`）
- 单页 Ogg Opus 改用 Symphonia gapless 探测取末页 granule，修正 `delay == pre_skip` 时多算 120 帧的问题；新增 `single_page_5ms.opus` 回归夹具（`e6472bd`）
- 无缝播放调度失败恢复：无输出 manager 时保留 prepared 供重试，`mgr.play` 失败广播 `gapless_schedule_failed` 供前端重置预解码 key；切设备失败与 manager 缺失统一回滚 Stopped / 位置 / 时长并结算当前会话（C-18，`99eac74`）
- 标准版 Opus 支持 3 声道及以上 channel mapping family 1 多流解码并下混为立体声，不再在起播时因 `UnsupportedChannelConfiguration` 失败；新增 5.1 Opus 夹具（`ecb4a68`）

### 🎼 曲库、格式与 Pro

- 扫描封面链路移除 base64 往返与整文件封面比对：封面写入复用已规范化字节，内容寻址文件名只按长度复用已有文件，减少扫描热路径读取与转码（S9-14，`1a7cf6a`）
- Pro 版 WMA / TTA 在 lofty 不支持封面时通过 FFmpeg 提取内嵌封面，并补充带标签夹具测试（`5a7c81d`、`82683b9`）
- Pro 版 FFmpeg 在 EOF 后按声明帧数用静音补齐尾部（每次最多一个 chunk），避免容器时长略大于实际输出帧数时被 Kira 判为解码故障；合并后保留 `current_frame == 0` 保护（`764358a`、`ea89704`）
- 歌词来源路径断言规范化盘符分隔符（`1ec170c`）；扫描基准补充多格式内嵌封面统计，性能门禁仍以 wav profile 为准（`9ea85d5`）

### 🤖 Agent 控制

- 随应用分发的 `jlocal-cli` 缺失时跳过 Agent 控制服务启动并降低日志级别；开启 Agent 控制时返回明确错误提示（C-26，`5d2860e`）

### 🧹 界面底层整理

- Tailwind v4 关闭自动全项目扫描，改用显式 `@source` 仅扫描 `index.html` 与 `src` 生产源码，排除测试与文档（`8c2c65a`）
- 新增 D1 视图组件旧 Tailwind 类名静态守卫，防止 `rounded-sm` / `blur-sm` / `backdrop-blur-sm` / `shadow-sm` / `drop-shadow-sm` / `outline-none` 回流（`183e4c8`）
- 歌词沉浸视图、歌词面板与 Mini 播放器的 10 处旧 `bg-gradient-to-*` 别名迁移为 `bg-linear-to-*`，编译产物与观感不变（`8877149`）

### ✅ 验证与版本

- 前端：`npm run check`（typecheck / ESLint / Prettier + Vitest）通过，201 文件 / 1750 passed / 5 skipped
- Rust：`cargo fmt --check`、`cargo clippy --all-targets --offline -- -D warnings`、`cargo test --bin jlocal --offline`（424 passed / 0 failed / 2 ignored）通过；`cargo test --offline --features pro-formats --bin jlocal`（438 passed / 0 failed / 2 ignored）通过，覆盖 `ffmpeg_decoder` EOF 补齐与 WMA / TTA 元数据封面用例
- 合入整合修正：Prettier / rustfmt 格式修正；`cover_store::save_shared_cover_in_dir` 标注 `#[cfg(test)]`、`OpusDecoderMode` 增加 `clippy::large_enum_variant` 说明性 allow 以通过 `clippy -D warnings`
- 版本 1.12.3（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.12.3`，未 push、未构建

## v1.12.2 (2026-12-27)

> 1.12.2 小版本：合入 macOS 侧 19 笔已完成提交（播放列表拖拽提示、主题取色与清空队列回落、歌词配色隔离 / CSS 变量过渡、低性能玻璃降载、移除临时渲染诊断、macOS 原生玻璃覆盖层扩展、液态玻璃质感收敛、普通歌词页封面缩放微调、歌词偏移 / 翻译 / 内嵌歌词与超大歌词提示 8 笔、macOS 原生 Mini 首次悬停封面撕裂修复）与 Windows 侧 16 笔已完成提交（播放历史总时长、S5-04 IPC 归一、S5-21 加载中暂停意图、S5-22 播放故障保留当前歌曲、S5-18/S5-19/S5-20 播放器会话模块收口、2 笔 Windows 启动隔离、Pro WMA/TTA 元数据兜底与转换来源收口、M3U 非 UTF-8 解码、单曲刷新历史占位提升、Windows Mini 右键弹窗透明浮层修复、2 笔悬停缩放反馈）；补充 Mini 悬停提示统一改动与 1 笔非 Windows 构建兼容修正。本版本不构建安装包；收尾同步 README、设置页宏观版本介绍与 CHANGELOG 后推送 GitHub（仅源码与版本 tag）。

### 🎛️ Mini 小窗提示
- React Mini 与 macOS 原生 SwiftUI Mini 悬停提示统一为「双击返回 | 滚轮调整进度条」，位于「双击返回」右侧
- 移除进度条附近单独弹出的旧版「滚轮调节进度条」浮层及对应热区状态；macOS 最小 240px 宽度下提示行向左借回交通灯留白，保证完整显示
- 补齐英文翻译 `Scroll wheel to seek`，更新 Mini 相关测试覆盖

### 🎵 播放与播放历史
- 播放历史接口改为返回 `songs.duration` 歌曲总时长，不再暴露本次已播放位置；修正历史列表与队列恢复时长显示，并保留 `play_history.duration` 原始已播放位置
- 加载慢文件 / 连续切换播放暂停时按最终意图落定：加载期间登记暂停意图，加载完成后不会自动起播，并补发 `pause_song` 兜底（S5-21）
- `playback_error` 输出 / 设备故障时保留当前歌曲、时长与队列位置，仅停止播放并提示错误，可点击播放重新加载重试；切歌加载失败仍保留回滚队列索引语义（S5-22）
- 播放器拆分：`playerQueueSupport`（队列来源 / Gapless 辅助）、`playerSystemMedia`（系统媒体）、`playerSession`（播放会话动作与监听）从 `playerStore` 收口（S5-18/S5-19/S5-20）；`MiniPopupView` 的 invoke 统一走 `invokeRaw`（S5-04）

### 🎨 主题与歌词
- 切歌取色未完成时通过 `useDisplayCoverColors` 延续上一首背景配色，不再闪回默认无封面蓝；清空播放队列后专辑表面色回落默认值
- 歌词面板配色隔离并结合 CSS 变量驱动过渡配色，减少过渡期间逐帧重渲染（合并 `565057d` 与 `9e9cbe4` 两种实现，最终采用 CSS 变量方案并同步面板隔离测试预期）
- 低性能模式与降低透明度下关闭 `.main-glass-tint` 的重复全屏 backdrop blur
- 移除播放列表拖拽提示中一直无效的阴影类；移除设置调试页临时渲染效果诊断入口及对应 store / CSS / 测试

### ✨ macOS 原生玻璃与液态玻璃
- 原生玻璃质感覆盖层由仅底栏主播放键 / 侧栏激活项扩展到播放全部、底栏控制键、搜索与正在播放胶囊、设置卡片及弹层，并随主题色与控件悬停态更新（`NativeGlassOverlaySync` / `JlocalNativeGlass.swift`）
- 液态玻璃质感开关收敛：降低弹层、正在播放、侧栏、底栏与设置卡片的饱和度和白色罩层，改为更轻的薄色膜 + 柔边；「Mac 液态玻璃」整屏背景叠加极淡专辑色氛围，设置页预览同步调整
- 普通歌词页大封面缩放过渡由 400ms 调整为 420ms（放慢 5%）

### 🎤 歌词体验与 Mini 细节
- 歌词偏移菜单新增 0.1 秒精细提前 / 延后按钮；歌词偏移以资料目录侧车为权威源，不再受本地缓存 200 条上限淘汰
- 外部翻译 LRC 自带 `[offset]` 时按自身偏移对齐主行，未写时继承主歌词 `[offset]`；容忍翻译与主歌词之间的小幅时间戳漂移
- 内嵌歌词读取扫描文件全部标签；歌词文件或内嵌歌词超过大小上限时返回可见提示，不再静默显示无歌词；日志记录实际歌词来源与路径
- 歌词样式编号说明对齐官方标签（样式 2 = flat-fx 平面特效、样式 3 = Windows 适配版平面、样式 4 = 狂野平面）
- macOS 原生 Mini 修复首次悬停显示控制层时的封面错位 / 撕裂：hover 与标题提示动画从根视图移出，封面层隔离隐式动画事务

### 🔊 格式与曲库
- Pro 版 WMA / TTA 在 lofty 不支持时通过 FFprobe 兜底读取标题、歌手、专辑、专辑歌手、时长与音轨号（封面仍由后续封面链路处理）
- 转换器与扫描器改用按构建能力判定的 `is_unsupported_audio_extension`：Pro 版已原生支持的 WMA / WavPack / TTA 不再计入不支持来源、不参与占位或重复转码；标准版保持原行为
- M3U 导入与歌词读取共用 `text_decode::decode_text`：支持 UTF-8 BOM、GBK / GB18030、UTF-16LE 等编码的中文路径，UTF-16 末尾残缺字节安全丢弃
- 单曲刷新元数据与完整扫描对齐：当前构建已支持的旧版 / 标准版「不支持」占位（如 Pro 的 WMA / WV / TTA）解除占位并恢复显示

### 🪟 Windows Mini 右键弹窗
- 移除独立右键弹窗整窗 DWM Acrylic 与 `SetWindowRgn` 圆角裁剪链路（含 `set_mini_popup_glass_region` 命令及健康检测），避免 Win11 把系统背景材质铺满透明投影边距与圆角外形成灰底方块
- 恢复透明窗口自绘 16px 圆角浮层：面板采用较高不透明度主题表面色 + 顶部镜面高光 + 主题色晕染，不再在透明 WebView2 中声明无效 `backdrop-filter`

### ✨ 悬停与动效反馈
- 通用 `m3-state` 按钮统一按底栏上一首 / 下一首节奏缩放状态层（常态 0.9 / 悬停 1.16 / 按压 1.06，240ms），排除整行控件与自定义控件
- 带常驻底色 / 外边框的胶囊按钮（正在播放、添加歌曲）改由独立背景层缩放（1.045 / 0.96），文字与图标保持固定；正在播放背景层接管主题表面、毛玻璃与低性能规则
- 底栏左下角封面悬停放大由 1.06 提高到 1.10（按压 0.94）；设置页按钮、开关与主题选项统一整块 1.05 / 0.95 缩放并去除位移与双重缩放

### 🪟 Windows 启动隔离
- Windows 开发 / 测试构建使用独立的 WebView2 数据目录（`<identifier>-dev` / `-test`）与单实例锁命名空间，可与正式版同时运行；仅覆盖 Tauri `local_data`，共享 `app_data` 曲库指针
- 正式版启动前识别并清理旧版未隔离开发 / 测试进程占用；主窗口改在 setup 阶段创建，启动失败写持久日志并弹出可读错误对话框；编译期通过 `build.rs` 写入构建通道
- 启动隔离模块在非 Windows 构建下静默无用项告警，并统一按 `/` 与 `\` 识别 Windows 路径，确保 macOS 上 clippy 与单元测试通过

### ✅ 验证与版本
- 前端：`npm run check`（typecheck / ESLint / Prettier + Vitest）通过，199 文件 / 1736 passed / 5 skipped；`npm run check:pro` 通过，199 文件 / 1740 passed / 1 skipped（结果已覆盖全部 37 笔合入提交）
- Rust：`cargo fmt --check`、`cargo clippy --all-targets --offline -- -D warnings` 通过；`cargo test --bin jlocal --offline` 476 passed / 2 ignored（含 `libjlocal_native_glass.dylib` 与 `libjlocal_native_mini.dylib` arm64 编译）
- 版本 1.12.2（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.12.2`，推送 GitHub（仅代码与 tag，不含安装包）

## v1.12.1 (2026-12-27)

> 1.12.1 小版本：合入 3 笔待入主线提交（详情页右键菜单、标准版隐藏 Agent 与液态玻璃入口、版本历史清理）；修复 NCM 等可内置解密歌曲首次导入被误自动隐藏的问题，并恢复历史误隐藏记录；同步更新设置页初次使用提示词、Agent Skill 与介绍页到 v1.12.1。后续按用户要求在双端构建安装并交付 Intel DMG；本版本未 push。

### 🖱️ 详情页右键菜单
- 专辑、歌手与歌单详情页的封面、信息头与左侧列表支持右键菜单
- 歌单详情提供基础操作，不显示前移 / 后移一位

### 🧩 标准版入口收敛
- 标准版设置页隐藏 Agent 页签、「Mac 液态玻璃」整屏主题与液态玻璃质感开关；调试页保留隐藏功能过渡开关
- Pro 版保留全部入口，功能边界与原行为一致

### 🔊 格式自动隐藏修复
- NCM 等支持内置解密的加密歌曲首次导入后不再自动隐藏，直接显示在曲库中并可播放
- 扫描时自动恢复此前被旧版本误隐藏的可播放 NCM；解析失败占位与其他加密格式继续自动隐藏
- 普通版不支持的 WMA / WV / TTA、两版的 APE / WVC 等仍进入隐藏列表并标注「格式不支持」；Pro 版 WMA / WV / TTA 扩展格式回退保持正常

### 💬 提示词与设置说明
- 「修复曲库」「了解软件功能」同步当前版本、普通版 / Pro 版差异、详情页右键菜单、NCM 内置解密与隐藏规则、FixBox / JfixMusic 1.7.18+ 分工
- Agent Skill 不再写死 1.8，动态写入当前版本与构建能力，并补充详情页右键菜单与封面缓存概览
- 设置介绍页补充详情页右键菜单与格式支持说明

### ✅ 验证与版本
- 前端：`npm run check`（typecheck / ESLint / Prettier）通过，Vitest 197 文件 / 1710 passed / 5 skipped；`npm run check:pro` 通过，197 文件 / 1714 passed / 1 skipped
- Rust：`cargo check --manifest-path src-tauri/Cargo.toml --bin jlocal --offline` 通过并同步 `Cargo.lock`；NCM 自动隐藏回归定向测试 3 项通过
- 版本 1.12.1（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.12.1`，未 push

## v1.12.0 (2026-12-27)

> 1.12.0 大版本：合入 macOS 侧专辑封面去重与统一缓存路径、macOS 冷启动直接进入 Mini，以及 Windows Mini 控制键玻璃、图标与独立右键弹窗/进度提示共 5 个候选提交；同时重写设置页「歌曲管理 → 初次使用」的两段 AI 提示词，改为运行时注入主/副音乐文件夹路径与版本，并对齐 JlocalData 与 FixBox / JfixMusic 分工。本版本仅本地 commit + tag，未打包、未 push。

### 🖼️ 专辑封面缓存
- 专辑封面按统一规则去重并归一缓存路径，启动预热、列表封面预取与专辑 / 歌词 / 歌曲列表共享同一套缓存入口，减少重复读取与缓存占用

### 🍎 macOS 冷启动即 Mini
- macOS 冷启动默认直接进入 Mini 并恢复上次位置；原生 Mini 不可用或查询失败时回退到 React Mini 或主窗口

### 🪟 Windows Mini 细节
- 控制键毛玻璃边缘与就近预模糊目标隔离进一步细化，避免相邻按钮误触发预模糊
- 返回键玻璃圆改为指针接近时才显示；上一首 / 下一首改用与 macOS 原生 Mini 一致的实心图标
- 右键菜单改用独立 Acrylic 圆角半透明弹窗，按鼠标位置锚定并可超出 Mini 窗口范围；修复启动即 Mini 时首次右键无响应；进度条附近增加「滚轮调节进度条」提示

### 💬 初次使用提示词
- 「修复曲库」「了解软件功能」改为运行时生成：自动带入当前主音乐文件夹、全部副文件夹（含链接名与目标路径）及当前版本号；路径尚未加载时给出只读定位回退
- 修复曲库提示词明确 FixBox / JfixMusic 优先处理常规 95%–98% 问题、长尾再交执行型 AI；写入规则对齐 `JlocalData/{lyrics,album_covers,artist_avatars}`、偏移侧车与翻译歌词保留、`.cover-sync-state.json` 与数据库不触碰
- 了解软件功能提示词更新到当前普通版 / Pro 版差异、歌词与 mini、外观与隐藏开关、JlocalData 权威目录与外部工具协作方式

### ✅ 验证与版本
- 前端：`npm run check`（typecheck / ESLint / Prettier）通过；Vitest 197 文件 / 1704 passed / 5 skipped
- Rust：`cargo check --manifest-path src-tauri/Cargo.toml --bin jlocal --offline` 通过并同步 `Cargo.lock`
- 版本 1.12.0（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.12.0`，未打包、未 push

## v1.11.5 (2026-12-27)

> 1.11.5 小版本：合入 Windows 侧测试版 16 对应的 `198a0a2`（`feat(win-mini): align Windows mini chrome with macOS native mini`），集中对齐 Windows Mini 小窗与 macOS 原生 Mini 的外观、图标、歌词浮层与队列反馈；另修正 Mini 歌词透明度类以通过 Tailwind 兼容检查。本版本仅本地 commit + tag，未打包、未 push。

### 🪟 Windows Mini 小窗对齐
- 专辑封面框圆角统一为 18px；无封面占位改为主题色 42% 渐变 + 深色底，唱片图标按窗口自适应尺寸并改为白色半透明
- 控制键图标细化为描边风格（上一首/下一首改为 15px 空心 1.75 描边，喜欢键 1.5/2 描边，播放/暂停/返回采用双层投影并在悬停时切换轻投影）；悬停玻璃圆加入底阴影并缩短至 150ms，悬停放大 1.07 / 按压 0.88
- 悬停信息层提升到歌词之上并改为 220ms 淡入，副标题与「双击返回」提升对比度，长标题提示背景加深
- Mini 歌词浮层改为 95% → 62% → 透明三段渐变，当前句限制两行，非当前句降低为 42% 白色并提高空歌词文字对比度

### 🎵 Mini 播放队列与动效
- 队列滚动条滑块最小高度 24 → 28px；关闭按钮与歌曲行补充按压缩放/亮度反馈；缺失歌名回退显示「未知歌曲」
- 队列面板与退出/标题提示加入 200ms / 160ms ease-out 淡入动画

### ✅ 验证与版本
- 前端：`npm run check`（typecheck / ESLint / Prettier）通过；Vitest 194 文件 / 1680 passed / 5 skipped
- Rust：`cargo check --bin jlocal --offline` 通过并同步 `Cargo.lock`（本次仅前端与版本号改动）
- 版本 1.11.5（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.11.5`，未打包、未 push

## v1.11.4 (2026-12-27)

> 1.11.4 小版本：合入测试版 15 的 8 个提交（`1548799`..`c3a6379`）、分支 5 的 macOS 原生玻璃修复 `f2cc63e`，以及此前未进主线的 7 个提交（主题色 Logo 动态遮罩、右下角提示、经典沉浸歌词切歌修复等，其中 1 个仅为主题色 Logo 文件重命名）；另补齐 3 个合并后文件的 Prettier 格式。本版本仅本地 commit + tag，未打包、未 push。

### 🪟 Mini 小窗
- 进入 Mini 默认收起正在播放列表；调整 `useMiniShell`、`miniPanels`、`miniQueueStore` 与 Agent 控制默认状态，不再自动展开播放队列
- 进度条改为只读展示，移除左键点击 / 拖动跳转；改为在专辑封面框内滚动滚轮调进度（先预览进度条，停下 200ms 后合并一次 seek），React Mini 与 macOS 原生 Mini 同步生效，切歌时丢弃旧预览
- Windows Mini 播放队列滚动条降低滑块亮度与内高光，显隐/位置过渡更柔和
- macOS 原生 Mini 喜欢键未喜欢态改用 `light` 空心图标，上一首/下一首改用 13pt 描边符号，降低图标厚重感

### 🎨 歌词与界面视觉
- 歌词样式 3（内部沿用 style2 命名）对无空格单字/短词（如 `Wu`、`Yeah`、单个汉字）按至少 6 字宽估算字号，限制最大字号，避免被高度上限拉到接近半屏
- 侧栏 Logo 小写 `local` 由 15px 缩到 14px，与大写 `J` 顶对齐
- 专辑/歌手/歌单详情页封面悬停播放键改用与歌词页一致的毛玻璃样式（`CoverPlayButton`）
- 底栏左下歌曲信息区移除麦克风图标
- 主题色 Logo 改用动态白色 J 形遮罩叠加 `var(--primary-color)` 背景（`useThemedLogoMask` 替代 `useThemedLogoSrc`），切歌跟随全局主色通道平滑过渡，不再整张图硬切
- macOS 原生玻璃高光覆盖层改为事件驱动采样 + 队列串行/合并发送，失败时主动隐藏避免残留；窗口匹配限定 Tauri 主窗口，避免原生 Mini 面板被误认成主窗口
- 修复经典沉浸歌词切歌仍调用旧播放函数的问题

### 🔔 右下角操作提示
- 新增 `playbackFeedback` 工具：底栏/沉浸歌词上一首、下一首切歌后提示当前曲目；上一首播放超过 3 秒先回到本曲开头并提示；无上一首/下一首时给出提示
- 播放全部时按专辑/歌手/歌单/我喜欢/本地音乐显示当前播放模式与歌曲数量
- 加入歌单、加入播放队列、下一首播放完善右下角提示，支持来源名称与部分重复/已喜欢数量；空白处右键提示改为独立追加并统一叠放

### ✅ 验证与版本
- 前端：`npm run check`（typecheck / ESLint / Prettier）通过；Vitest 193 文件 / 1674 passed / 5 skipped
- Rust：`cargo check --bin jlocal --offline` 通过并同步 `Cargo.lock`（本次仅版本号 + 前端/Swift 改动，未改 Rust 逻辑）
- 版本 1.11.4（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.11.4`，未打包、未 push

## v1.11.3 (2026-12-27)

> 1.11.3 小版本：合入测试 9 检测后的 6 个后续提交（`28172d6`..`5c6da57`），修复歌词样式 2 退出胶囊位置、封面悬停清晰度、底栏文字跟随缩放与播放模式键反馈，并新增测试构建侧栏「测试版N」标识。本版本仅本地 commit + tag，未打包、未 push。

### 🎨 歌词与封面
- 歌词样式 2 退出胶囊收进玻璃框右上角内侧（`top: 72px; right: 36px`），与窗口三键保留 20px 间隔
- 底栏封面与歌词底栏退出封面改用 `useCrispHoverCover`：按真实布局尺寸逐帧缩放（悬停 1.06 / 按压 0.94），不再对已栅格化位图做 CSS `scale`，避免 Windows 下放大发糊；外层固定尺寸容器保证相邻控件不位移，并沿用 260ms 进入 / 560ms 回落节奏

### 🖱️ 底栏与播放控制
- 「播放全部」新增独立 `.play-all-pill-bg` 背景层，文字与图标固定、仅背景胶囊缩放（悬停 1.045 / 按压 0.96）
- 底栏歌曲信息区域新增 `.pb-song-info-bg` 背景层，文字固定、仅背景层缩放，避免文字随悬停位移
- 播放模式键恢复悬停/按压圆形反馈并移除激活态常驻圆底，当前模式仅以图标强调色区分；Mini 小窗播放模式键同步为 `MiniHoverGlass`
- 补齐歌词底栏退出封面清晰缩放、播放全部、底栏、播放模式键与 Mini 的测试覆盖

### 🏷️ 测试构建标识
- `scripts/windows-fast-build.ps1` 新增 `-TestBuild N` 参数并通过 `VITE_TEST_BUILD_NUMBER` 注入；测试构建在侧栏 Logo 版本号后显示「测试版N」，普通构建保持原版本号
- 新增 `getDisplayVersion` / `APP_DISPLAY_VERSION` 与侧栏版本号测试

### ✅ 验证与版本
- 前端：`npm run check`（typecheck / ESLint / Prettier）通过，Vitest 190 文件 / 1655 passed / 5 skipped（合并时补齐 3 个文件 Prettier 格式化并同步 reduced-motion 样式断言）
- Rust：`cargo fmt --check`、`cargo clippy --all-targets -- -D warnings` 通过；单测跳过既有 Windows 开机不足 6 小时触发的 `folder_watch` 下溢用例后 391 passed / 2 ignored；全量运行时唯一失败仍为该既有用例（本机 11:13:56 开机）
- 版本 1.11.3（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.11.3`，未打包、未 push

## v1.11.2 (2026-12-27)

> 1.11.2 小版本：合入 Windows 分支测试 9 的 7 个提交（截至 `26dc4cc`），集中修复 Windows Mini 小窗玻璃与拖拽/落点、沉浸歌词控件避让，以及底栏封面与普通歌词页动效。本版本仅本地 commit + tag，未打包、未 push。

### 🪟 Windows Mini
- 移除整窗 DWM 亚克力，改为深色半透明玻璃队列面板：补封面细描边与悬停玻璃反馈，修复面板四角尖角与粘连
- Mini 进度条底部 16px 热区支持点击/拖动跳转进度，与 macOS 原生 Mini 交互对齐
- 修复启动即 Mini 首开无法拖动；无保存位置时按主窗口居中偏左上反推默认落点并夹回工作区
- 退出 Mini 过渡幕布改为纯深色（`#09090b`），移除 Logo 与文字并缩短缓冲时长，避免退出瞬间闪 Logo；`startup-mini.html` 移除启动占位 Logo

### 🎨 歌词与底栏
- 沉浸歌词顶部控件下移；放大歌词样式 1/2 左下角封面圆角，并清理样式 4 残留样式
- Windows 沉浸歌词退出胶囊下移并内收；样式 2 歌词玻璃框顶部预留避让空间，避免与右上角窗口按钮和退出胶囊重叠
- 稳定底栏封面悬停缩放；普通歌词页封面与暂停条加入弹簧惯性，并收紧普通歌词页大封面缩放收尾时长

### ✅ 验证与版本
- 前端：`npm run check`（typecheck / ESLint / Prettier）通过，Vitest 190 文件 / 1650 passed / 5 skipped
- Rust：`cargo fmt --check`、`cargo clippy --all-targets -- -D warnings` 通过；单测 391 passed / 2 ignored（另有 1 个既有 Windows `folder_watch` 用例受本机开机不足 6 小时触发 `Instant` 下溢，与本次改动无关）
- 版本 1.11.2（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.11.2`，未打包、未 push

## v1.11.1 (2026-12-27)

> 1.11.1 小版本：合入歌词与界面视觉修复、统一 Dock 式悬停动效，并补齐 Pro 独立标识、图标与打包配置。本版本仅本地 commit + tag，未 push。

### 🎨 歌词与界面修复
- 修复歌词样式 1/2/3 左下角封面圆角缺失、样式 1 右侧大圆弧切口与样式 2 Windows 顶栏避让
- 修复刷新后或从原生 Mini 返回主界面时主色不同步：窗口隐藏/恢复可见时兜底落定目标色，聚焦时直接同步根变量
- 播放进度条改用宽度填充，保持左右两端圆头，不再被缩放压扁
- 统一列表、封面、Logo、导航与按钮的缓慢放大/回落悬停动效，左侧专辑/歌手/歌单竖栏保留 Dock 式互挤效果；Windows 全屏歌词退出按钮同步动效
- 补齐主色通道与歌词 Dock 控件定向测试

### 📦 Pro 独立打包与共享曲库
- 新增 `branding.rs` 与 `tauri.pro.conf.json`：Pro 版使用独立应用标识 `com.jlocalmusic.pro`、显示名 `JlocalMusic Pro`、单实例锁、登录启动项、日志路径及 Pro 图标/托盘图标；新增 `npm run tauri:build:pro`，默认 `tauri:build` 仍只构建普通版
- Pro 与普通版共享主音乐文件夹的 `.jlocal/music.db` 与 `JlocalData`：Pro 复用普通版数据目录的 `library-root` 指针，指向同一主音乐文件夹
- 保持普通版与 Pro 版同机并存，版本号保持一致

### ✅ 验证与版本
- 前端：`typecheck`、`lint`、`format:check` 通过；标准模式 186 文件 / 1636 passed / 5 skipped，Pro 模式 186 文件 / 1640 passed / 1 skipped
- Rust：`check:rust`（fmt / clippy / 测试）通过，标准 451 passed / 2 ignored；Pro feature 测试 458 passed / 2 ignored
- 版本 1.11.1（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.11.1`，未 push

## v1.11.0 (2026-12-27)

> 1.11 小版本：合入分支 5 的 macOS 原生玻璃与 Mini 收尾、9 号已验证的 Pro 歌词样式 4 / Pro 格式能力拆分，以及 Windows 启动即 Mini 与 Mini 视觉对齐；普通版与 Pro 版首次从构建层面隔离。本版本仅本地 commit + tag，未 push。

### ✨ 普通版 / Pro 版拆分
- 新增编译期档位 `APP_EDITION`（`.env.pro` 注入 `pro`，默认构建为 `standard`）以及 `npm run build:pro` / `test:pro` 脚本；默认 `build` / `tauri:build` 保持普通版
- 全屏歌词样式 4（狂野平面）：标准版仅保留样式 1–3，`@lyrics-wild` 在标准构建解析到返回 `null` 的占位实现，样式 4 组件、样式表与得意黑字体不进入普通版包体；Pro 构建开放样式 4，普通版读到 Pro 保存的 `wild` 偏好会回退到平台默认样式
- 音频格式：`pro-formats` 保持非默认 Cargo feature；普通版曲库/播放入口仅接受常规格式（新增 `oga`，保留 `opus` 原生解码）与加密格式，不编译 FFmpeg 回退后端；Pro 构建额外纳入 `wma / wv / tta` 并启用 FFmpeg 回退；`ape / wvc` 仍不支持
- 不支持格式提示：扫描为不支持的格式写入「无法播放 / 不支持的格式」占位记录，歌曲行与隐藏列表按当前构建能力统一标记；后端新增 `supported_playback_extensions` 能力查询供前端动态判断，旧占位记录在格式转为可用后自动迁移

### 🍎 macOS（分支 5）
- `60ae7a0` 新增 macOS 原生按钮玻璃高光覆盖层
- `abbf2cf` 完善 macOS 原生 Mini 交互与视觉（控制键悬停玻璃圆与按压反馈、原生拖动与缩放、队列面板圆角裁切与自绘滚动条等），并修复歌单网格滚动条抖动

### 🪟 Windows 启动即 Mini 与双端 Mini
- Windows 默认启动入口改为 `startup-mini.html`（320×320 透明无边框，默认隐藏至窗口尺寸、位置与封面首帧就绪后直接显示在最终位置）；首次无保存位置时显示在屏幕中央偏左上并可拖动；退出 Mini 时以深色幕布缓冲切回主界面，启动阶段延后曲库扫描
- 启动即 Mini 首屏默认收起歌词与正在播放列表浮层（`suspendMiniPanels`，不改写用户开关记忆）；再次从主界面进入 Mini 仍按用户偏好恢复
- Windows Mini 交互与视觉对齐 macOS 测试 10：返回键热区半径调整为 30，队列面板圆角裁切与自绘滚动条对齐等

### ✅ 验证与版本
- 前端：`typecheck`、`lint`（`--max-warnings 0`）、`format:check` 通过；标准模式 `npm test` 186 文件 / 1631 passed / 5 skipped，Pro 模式 `npm run test:pro` 186 文件 / 1635 passed / 1 skipped
- Rust：`cargo fmt --check`、`cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` 通过，`cargo test --bin jlocal` 391 passed / 2 ignored；顺手修复 Windows 标准构建下 clippy 暴露的跨平台 dead_code 与测试辅助项未使用问题
- 版本 1.11.0（`package.json` / `package-lock.json` / `src/config/index.ts` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`）；本地 commit + tag `v1.11.0`，未 push

## v1.10.2 (2026-12-26)

> 1.10 小版本：合入 5 号已提交的三批改进——macOS 原生 Mini 交互与播放列表优化、托盘 / Dock「显示界面」按当前模式唤回与主界面顺序播放图标统一、两端 Mini 右键菜单调整与 macOS Mini 最小化联动；仅本地提交与 tag，未构建桌面 / Windows、未 push。

### 🎛️ macOS 原生 Mini
- 控制键增加悬停玻璃圆底与按压缩放反馈，激活态常驻强调色圆底；播放模式图标与主界面 Lucide 风格统一
- 封面区域拖动与双击返回改用原生窗口拖动；窗口边缘 / 角落缩放改由原生指针事件驱动，扩大热区并支持对应光标与悬停高亮
- 播放列表面板改为圆角裁切、动态序号列宽，使用细窄自绘滚动条（滚动时弹性跟随、停止后淡出），不再显示系统粗滚动条
- 强调色前景按相对亮度自动提亮，并与主题主色同步（不再依赖封面取色）

### 🖥️ 界面唤回与图标
- 托盘与 Dock 菜单「显示主窗口 / 显示主界面」统一为「显示界面」：前端同步主界面 / 全屏歌词 / React Mini / 原生 Mini 状态，托盘左键与菜单、Dock 菜单、点 Dock 图标、单实例唤回、外部打开音频文件均按当前模式恢复，原生 Mini 下不再露出空白主窗口
- 主界面顺序播放图标改为与原生 / React Mini 一致的圆点加横线样式
- Mini 右键菜单调整：macOS / Windows Mini（含 React Mini 原生菜单、Windows 常驻弹窗与窗口内兜底菜单）移除「在访达中显示 / 在资源管理器中显示」，主界面普通右键保留；macOS 原位置改为「最小化」
- macOS Mini 最小化联动：React Mini 最小化主窗口；原生 SwiftUI Mini 新增 `native_mini_minimize`（ABI 4），右键「最小化」优先收进 Dock，0.6s 未进入最小化时退化为隐藏，托盘 / Dock「显示界面」或点 Dock 图标经 `present()` 恢复

### ✅ 验证与版本
- 0 号代检（用户指示，9 号当前有其它任务）：`npm run check` 通过（typecheck / ESLint / Prettier / 前端全量 180 文件 / 1587 用例）；`npm run check:rust` 通过（fmt / clippy / 438 passed / 2 ignored）；原生 Mini Swift 类型检查通过；顺手补齐两处 Prettier 格式与常量测试模块位置（clippy）
- 版本 1.10.2（package.json / package-lock / src/config/index.ts / tauri.conf.json / Cargo.toml / Cargo.lock）；仅本地提交与 tag，未构建桌面或 Windows、未 push

## v1.10.1 (2026-12-26)

> 1.10 小版本：包体与首屏优化三项——Logo 打包避让、`pinyin-pro` 按需加载、`framer-motion` 首屏预加载修正。本版本仅本地提交与 tag，未构建桌面 / Windows、未 push。

### 📦 包体与首屏
- 移除 `public/logo.png` 与 `public/assets/logo.png` 两份未使用的 2000×2000 大图（合计 3,683,927 B）：与仓库根目录 `logo/Jlogo.PNG`、`logo/only.png` 哈希一致，源文件保留；运行时仅使用 `logo-256.png` 与 `favicon.png`；同步更新 `index.html` 过期注释
- `pinyin-pro` 完整词典移出首屏：`src/utils/pinyinMatch.ts` 改为 `loadPinyinEngine()` 动态加载，加载前保持原文 / 英文子串降级且不写入不完整缓存，加载完成后清空缓存、递增版本号并通知订阅方；新增 `src/hooks/usePinyinEngine.ts`，各搜索 / 过滤 `useMemo` 接入词典版本依赖以自动重算；搜索框聚焦 / 输入、全局命令面板、歌单选歌面板与 Agent 命令入口按需触发加载
- `framer-motion` 退出首屏预加载：移除 `vite.config.ts` 中手动把 `framer-motion` 归入固定 chunk 的规则（Rolldown 会把入口同样使用的 `react/jsx-runtime` 并入该 chunk，导致入口静态引用整块 vendor）；9 处动效消费方保持原实现，由自动分包生成独立异步 chunk，首次打开弹层 / 歌词页 / 设置页时再加载
- 临时前端构建核验：首屏 JS 1,239,552 B → 833,388 B（gzip 444,253 B → 260,762 B），`dist` 总体积 7,607,949 B → 3,217,254 B；首屏 `modulepreload` 不再包含 `pinyin-pro` 与 `motion-*`；构建产物只保留 `favicon.png` / `logo-256.png` / `startup-bootstrap.js`

### ✅ 验证与版本
- `npm run check` 通过：typecheck、ESLint（`--max-warnings 0`）、Prettier 格式检查、前端全量测试 180 文件 / 1586 用例通过；新增 `pinyinMatchLazy.test.ts` 覆盖未加载降级与加载后通知
- 版本 1.10.1（package.json / package-lock / src/config/index.ts / tauri.conf.json / Cargo.toml / Cargo.lock）；仅本地提交与 tag，未构建桌面或 Windows、未 push

## v1.10.0.1 (2026-12-26)

> 小小版本：样式 2 高亮歌词句改用默认字体，移除站酷快乐体引用，得意黑保留；仅本地提交与 tag，未构建、未 push。

### 🎨 歌词字体
- `src/styles/background-theme.css` 的 `.lyrics-fx-hero` 改为继承默认字体（`font-family: inherit; font-weight: 600`），与非高亮歌词行一致；移除 Windows 单独覆盖
- `src/styles/base/fonts.css` 移除 `JLocal ZCOOL KuaiLe` 与 `JLocal Rounded CJK` 的 `@font-face`；站酷字体与授权源文件保留在 `src/assets/fonts/`，但不再进入新构建；得意黑 `JLocal Smiley Sans` 保留
- 定向校验：Prettier 检查与歌词布局 / 歌词面板测试（2 文件 / 23 用例）通过；版本号 1.10.0.1（Tauri / Cargo 保持 1.10.0）；未重建 `dist`、未 push

## v1.10.0 (2026-12-26)

> 1.10 大版本：收口 1.9 依赖升级后的 Tailwind v4 视觉兼容、歌词偏移同步修复与全量验收。本版本仅本地提交与 tag，未构建桌面/Windows、未 push。

### 🎨 Tailwind v4 视觉兼容收口
- 合并分支 3：`cea4e1f` 恢复歌词组件在 Tailwind v4 下的 v3 视觉兼容（各歌词布局、控制按钮、提示与测试），`88230a0` 修复 JlocalData 歌词偏移同步失败与竞态，保留本地偏移并在失败时重试
- 完成 29 个文件的 Tailwind v4 类名迁移（`outline-none → outline-hidden`、`backdrop-blur-sm → backdrop-blur-xs` 等），覆盖播放条、歌曲列表、设置页、歌词视图与专辑视图，恢复强制颜色模式焦点轮廓与 v3 模糊尺度

### ✅ 验收与版本
- 9 号在 `main@21e629c` 完成验收：9 项待验收任务自动化全过（前端 178 文件 / 1578 用例、Rust 430 passed / 2 ignored），分支 3 全量检查 179 文件 / 1585 用例通过；`S7-19` 旧缓存清理级联删除该路径收藏/历史的口径仍待用户单独确认
- 合并后轻量校验：`typecheck` / `format:check` / `lint` 通过，歌词与偏移定向测试 3 文件 / 14 用例通过
- 版本 1.10.0（package.json / package-lock / src/config/index.ts / tauri.conf.json / Cargo.toml / Cargo.lock）；自 v1.9 大版本以来的反馈与已验收任务已归档到 `doubao-work/history/feedback/v1.9/` 与 `history/tasks/v1.9/`；未构建桌面或 Windows，未 push

## v1.9.0.2 (2026-12-26)

> 1.9 依赖升级后的第二批收口：合并分支 5 的 Tailwind v4 级联层修复与分支 9 的 JlocalData 曲库持久化资料目录。本版本仅本地提交与 tag，未构建桌面/Windows、未 push。

### 🎨 Tailwind v4 层叠修复
- `src/styles/base/tokens.css` 将全局 `* { margin: 0; padding: 0; box-sizing: border-box }` 放入 `@layer base`，恢复 Tailwind v4 下工具类层叠优先级，避免未分层全局重置压过 `p-*` / `m-*` 等间距工具类
- 新增 `src/styles/__tests__/tailwindLayers.test.ts` 样式层叠契约测试

### 🗂️ JlocalData 曲库持久化资料目录
- 新增 `src-tauri/src/library_data.rs`：在主音乐文件夹下统一维护 `JlocalData`，保存外挂歌词、歌词偏移侧车、专辑封面与歌手头像；扫描/刷新双向同步，歌词优先读取资料目录，封面与头像以资料目录为权威，重定位歌曲时迁移对应资料
- 扫描、刷新、歌词、封面、头像、数据库与前端歌词偏移/store 相关调用方接入资料目录；不改原有歌曲目录、旧 `.jlocal` 与应用缓存目录

### ✅ 验证与版本
- 已通过 `npm run typecheck`、`npm run lint`、`npm run format:check`；定向测试 `tailwindLayers.test.ts`、`useLyricOffset.librarySync.test.ts` 通过
- 版本 1.9.0.2（package.json / package-lock / src/config/index.ts；Tauri / Cargo semver 保持 1.9.0）；未构建桌面或 Windows，未 push

## v1.9.0.1 (2026-12-26)

> 1.9 依赖升级后的首批兼容与分支收口：合并分支 1/2/5/6/7 已提交修复，覆盖设置与歌单失败态、Windows 按钮玻璃与 Tailwind v4 层叠、macOS SwiftUI 原生 Mini、播放/媒体控制与曲库缓存兼容等。本版本仅本地提交与 tag，未构建桌面/Windows、未 push。

### 🧩 分支收口
- 分支1（S1-16~S1-19 / C-02 / C-07 / C-08）：歌单加载失败重试与加入幂等；诊断/备份导出未知结果提示；设置操作错误提示去重并保留结构化失败日志；日志筛选失败恢复原筛选；调试缓存 30 秒 TTL 与手动刷新
- 分支2：Windows 按钮玻璃通透度与高光描边校准；恢复 Tailwind CSS v4 utilities 层叠语义并补齐按钮/占位符兼容
- 分支5：macOS SwiftUI 原生 Mini 阶段 1/2（拖动/缩放、悬停完整歌名、播放控制/进度/歌词/队列/右键菜单/快捷键与日志）及 macOS 26+ 原生 Liquid Glass 控件/面板
- 分支6（S6-17/S6-19/S6-20）：macOS 媒体控制错误回传；seek 上界随当前曲目同步校验；播放准备请求可取消且前台优先；`AppLog.fields` 兼容 ts-rs 12 固定生成类型
- 分支7（S7-19 + v1.9 兼容）：曲库缓存 manifest 精确命中与旧缓存替换清理、工具缺失回退；lofty 0.26 支持 `Lyrics` / `UnsyncLyrics` 内嵌歌词键并限制 WalkDir 句柄

### ✅ 验证与版本
- 按用户要求先收口各领域已提交分支并推进小版本：已通过 `typecheck` / `lint` / `format:check`、Rust `fmt` / `clippy`，分支自带定向测试通过；完整整体回归留待所有领域提交后统一进行
- 版本 1.9.0.1（package.json / package-lock / src/config/index.ts；Tauri / Cargo semver 保持 1.9.0）；未构建桌面或 Windows，未 push

## v1.9.0 (2026-12-26)

> 1.9 版本线起点：纳入 Tauri 与前后端依赖升级基线（Tauri 2.13.1 / tauri-build 2.8.1、React 19.3.1、Vite 8.4.6、Tailwind CSS 4.3.5、TypeScript 6.0.3、Vitest 5.1.2、ESLint 10.17.0、lofty 0.26、sqlx 0.9 等），并合并 main 的 v1.8.2.2 日志增强。后续 1.9 系列主要处理升级后的兼容性问题及其他问题。本版本仅推进版本号并打本地 tag，未构建桌面/Windows、未 push。

### 🚀 1.9 基线
- 合并 9 号依赖升级 `f6ee952` 与 main 的合并提交 `3d1399f`（Tauri / React / Vite / Tailwind CSS / TypeScript / Vitest / ESLint / lofty / sqlx 等升级到最新稳定版）
- 版本号推进至 1.9.0（package.json / package-lock / src/config/index.ts；Tauri / Cargo semver 1.9.0）

### ✅ 版本
- 仅版本号推进与本地 tag，不包含新的功能或兼容性修复；未构建 Mac/Windows、未 push

## v1.8.2.2 (2026-12-26)

> 1.8.2.2 日志增强：调试页日志拉取上限与刷新速度提升，系统 tracing 结构化字段与操作日志上下文更完整，支持搜索与查看持久化历史日志。本版本仅本地提交与 tag，未构建桌面、未 push。

### 🧾 调试页日志展示与刷新
- 系统日志拉取上限由 100 提升至 500（与 Rust 内存缓冲一致）；时间显示精确到毫秒；新增关键词搜索（匹配动作、目标、字段、错误）与结构化字段/耗时展示
- 调试页停留期间每 3 秒静默刷新，窗口聚焦或标签页切回时立即刷新；日志/日志路径/封面缓存统计缓存加入 30 秒 TTL，清空全部数据后使调试缓存失效
- 新增「历史日志」面板，可读取持久化日志末尾约 1000 行（含上一轮轮转备份），不受重启影响；级别筛选新增「调试」

### 🗂️ 操作日志覆盖与结构化
- 补齐主题/背景/液态玻璃/Logo/隐藏功能、界面缩放、侧栏、开发者模式与高级开关、语言、队列面板、窗口模式（Mini/正常）、播放与系统设置、扫描与文件夹、缺失歌曲重定位、备份/恢复/清空、歌单与播放队列编辑等操作日志
- 操作日志新增结构化 `fields`（from/to、歌曲/歌单标识、数量、路径等）、`durationMs` 耗时与自定义级别；音量滑块去抖后只记录最终值
- 操作日志上限由 200 提升至 500，并持久化到本地（重启后仍保留），统一时间线/复制/导出同步展示字段与耗时

### 🦀 Rust 系统日志
- `app_log` 采集 tracing 除 `message` 外的结构化字段（`key=value`），写入内存缓冲、持久化文件与诊断导出
- 新增 `get_persistent_logs` 命令读取持久化日志末尾内容；默认日志过滤器保持 info，可用 `RUST_LOG` 开启 debug/trace 明细

### ✅ 验证与版本
- 前端 169 个文件 / 1542 用例全部通过，`npm run typecheck`、`npm run lint`、`npm run format:check` 通过；Rust 400 passed / 2 ignored，`jlocal-cli` 6 passed；`cargo fmt` 通过
- 版本 1.8.2.2（package.json / package-lock / src/config/index.ts；Tauri / Cargo 三段 semver 保持 1.8.2）；未构建桌面、未构建 Windows、未 push

## v1.8.2.1 (2026-12-26)

> 1.8.2.1 旧版兼容清理：移除面向旧版本的迁移与回退代码，只保留当前最新格式；核心用户数据（喜欢、歌单、隐藏、播放历史与次数、基础设置、曲库数据库）保持完整。本版本仅本地提交与 tag，Mac arm64 桌面已构建并安装到桌面；未 push、未构建 Windows。

### 🧹 旧版兼容清理
- 封面与头像只使用当前 `file:` 封面 token、内容寻址缓存与统一缓存目录；删除旧 base64 / 旧 mtime 封面读取、旧头像目录迁移及启动后台迁移任务
- 曲库备份仅接受当前 schema v3：严格校验当前格式全部字段，旧 schema 与缺字段备份明确拒绝；保留当前备份恢复、路径映射与核心数据保护
- 移除旧背景/主题档位、旧 UI 缩放 5 档、旧歌词全局偏移 key 与旧标题排序迁移；旧值不再迁移，按当前字段校验回退默认
- 删除废弃兼容出口与参数：最近搜索 store、`songUtils` 兼容出口、`Tooltip` / `NowPlayingButton` / `ViewHeader` 废弃属性、`scanner` 旧重导出、`jlocal-cli` 缺失 `ready` 字段回退

### ✅ 验证与版本
- 前端 168 个文件 / 1535 用例全部通过，`npm run typecheck`、`npm run lint` 通过；Rust 400 passed / 2 ignored，`jlocal-cli` 6 passed；`cargo fmt` 通过
- 版本 1.8.2.1（package.json / package-lock / src/config/index.ts；Tauri / Cargo 三段 semver 保持 1.8.2）；Mac arm64 桌面已构建并安装到桌面；未 push、未构建 Windows

## v1.8.2 (2026-12-26)

> 1.8.2 播放与主题优化：正在播放按钮图标随播放态切换，并新增 Mac 液态玻璃第 5 主题与开发者高级开关。本版本仅本地提交与 tag，未 push、未构建。

### 🎵 正在播放按钮
- 「正在播放」按钮播放中左侧显示动态播放柱状图标，暂停/无歌曲禁用态保持定位图标；移除右侧动效条，按钮整体尺寸与文字不随播放态变化（`S4-20`）

### 🍎 主题与开发者开关
- 新增第 5 主题「Mac 液态玻璃（开发中）」（macOS / Windows 均显示，默认仍为渐变 1）：背景材质与控件液态玻璃开关相互独立，macOS 使用原生材质、失败或关闭时回退 CSS 透光，Windows 使用 Win11 风格背景兜底（`S9-16`）
- 开发者模式改为纯显示/隐藏门，不再影响子开关状态与生效；新增「高级开关」锁定键（默认开启、持久化），锁定仅禁止调节内部子开关，不改变其状态（`S9-16`）

### ✅ 验证与版本
- 9 号逐项验收合并：`S4-20`（`e9b8253`）、`S9-16`（`93b4f11`）；S9-16 全量 `npm run check` 170 文件 / 1559 用例、`npm run check:rust` 402 passed / 2 ignored 通过
- 版本 1.8.2（package.json / package-lock / Tauri / Cargo / Cargo.lock / src/config/index.ts）；未构建桌面、未构建 Windows、未 push

## v1.8.1 (2026-12-26)

> 1.8.1 日志与封面刷新优化：合并设置页日志与诊断时间线，并将曲库刷新时的封面缓存失效改为按路径精确处理。本版本仅本地提交与 tag，未 push、未构建。

### 🧾 设置页：日志与诊断
- 设置 → 调试页「日志管理」与「操作日志」合并为统一「日志与诊断」区：单一时间线按完整日期时间倒序展示，行内包含来源（系统/操作）、级别、target/action 与 message/error，错误高亮
- 支持来源（全部/系统/操作）与级别筛选，保留统一工具栏「导出诊断 / 复制 / 刷新 / 清空」；清空确认覆盖系统日志、操作日志及持久化日志文件
- 操作日志改为结构化记录（稳定 id、完整 ISO 时间、level/action/detail/error，保留 200 条上限），统一格式化与复制导出；不再在操作失败时重复写入系统日志 `[操作失败]`
- 清空日志时同步截断当前 `jlocal.log` 并删除 `.log.1` 备份、重置轮转计数

### 🖼️ 封面与曲库刷新
- `refreshSongPaths` 刷新曲库时不再全局清空所有封面与取色缓存，改为按路径精确失效（刷新歌曲路径 + 删除/迁移旧路径 + 新增路径）
- 单请求与批量预取均校验路径级修订号，旧在途封面/取色结果晚到不会覆盖新结果；未受影响的歌曲封面与颜色缓存保持复用，减少刷新/路径迁移后的封面闪烁与重复加载

### ✅ 验证与版本
- 9 号验收合并后全量检查：`npm run check` 170 个测试文件 / 1553 用例通过；`npm run check:rust` fmt / clippy / 396 passed / 2 ignored 通过
- 版本 1.8.1（package.json / package-lock / Tauri / Cargo / src/config/index.ts）；未构建桌面、未构建 Windows、未 push

## v1.8.0.8 (2026-12-26)

> 1.8.0.8 设置页文案与提示词更新：Agent 页内标题标注「（调试中）」，同步更新「介绍」页与歌曲管理提示词。

### ⚙️ 设置页
- 设置 → Agent 页内标题改为「Agent 控制（调试中）」，设置标签栏仍保持「Agent」；英文界面沿用既有后缀规则显示为 Agent control (Beta)
- 「介绍」页按当前 1.8 界面重写基础使用与特色功能，并同步中英文译文
- 歌曲管理「了解软件功能」提示词重写为 1.8.0.8 功能与限制清单；「修复曲库」改为先只读检查报告、用户明确同意后再修改，补充同目录封面、歌手标签与备份边界
- 通用页提示词卡片说明更新，功能提示词中的当前版本同步为 1.8.0.8

### ✅ 验证与版本
- 前端 `npm run check` 通过：169 个测试文件 / 1540 用例（typecheck / lint / format / Vitest）
- 版本 1.8.0.8（Tauri / Cargo 三段 semver 保持 1.8.0）；未构建桌面、未构建 Windows、未 push

## v1.8.0.7 (2026-12-26)

> 1.8.0.7 功能恢复版：按当前 1.8 界面恢复「设置 → Agent」与随软件提供的 `jlocal-cli` 本机白名单控制，同步更新 Skill、介绍页「AI 控制」与英文翻译，并交付 Mac arm64 试装包（Windows 暂缓构建）。

### 🤖 Agent 控制与 Skill
- 设置页 Agent 标签恢复可用：读取控制开关状态、一键复制含本机 `jlocal-cli` 完整路径的 Skill、展示 CLI 路径与 PATH 注册状态、预览 Skill 内容
- 恢复 `App.tsx` 的 Agent 界面桥接（抽为 `useAgentBridge`）：页面切换、歌词打开 / 关闭、全屏歌词样式 1–4、mini 模式、mini 歌词与正在播放列表、侧栏、播放队列与定位当前歌曲
- Skill 文案与「设置 → 介绍」的「AI 控制」卡片同步到当前 1.8 界面（侧栏喜欢 / 歌单 / 本地 / 专辑 / 历史 / 隐藏，专辑 / 歌手切换，mini 正在播放列表），补齐英文翻译与测试

### 🛠️ 本机 CLI 与控制服务
- `jlocal-cli` 源码从 `src-tauri/suspended/` 迁回 `src-tauri/src/bin/jlocal-cli.rs`，恢复与主程序的 Cargo 双 bin 构建并随 app 分发
- 恢复 Rust 侧 Agent 控制服务启动、5 个 Agent 命令注册、应用退出清理与 CLI 自动注册用户 PATH
- 清理 2 处未使用代码（`current_app_reachable`、仅测试使用的 `AgentFrontendResponse::ok`），`clippy --all-targets -- -D warnings` 恢复通过

### ✅ 验证与版本
- 前端 `npm run check` 通过：169 个测试文件 / 1540 用例；`npm run check:rust` 通过：fmt、clippy、395 passed / 2 ignored；`jlocal-cli` 单测 6 passed
- 版本 1.8.0.7（Tauri / Cargo 三段 semver 保持 1.8.0）；仅构建并交付 Mac arm64 到桌面，Windows 构建按用户要求暂缓

## v1.8.0.6 (2026-12-26)

> 1.8.0.6 Mac 修复版：修复右下角所有 Sonner 通知样式与层级（被歌曲行穿透、无内边距过细、外圈发虚），macOS 菜单栏图标左键直接显示主窗口；同时保留 Windows mini 的界面调整（Windows 暂不构建）。

### 🔔 右下角通知（Toast）
- Sonner 基础样式改为随构建 CSS 显式打包引入，不再依赖运行时注入 `<style>`，修复 CSP/WebView 下 Toast 失去内边距与 z-index 的问题
- Toaster 固定右下角音量条上方，显式提升层级并隔离层叠上下文，长提示不再被歌曲列表文字/红心压住穿透
- 通知边框由 0.12 提亮到 0.18 并加顶部内高光，恢复完整内边距，外圈不再细扁发虚

### 🍎 macOS
- 菜单栏托盘图标左键直接显示并聚焦主窗口；右键仍弹出原有菜单

### 🪟 Windows mini 播放器（保留改动，暂不构建）
- 专辑框在 Windows 改为 16px 圆角悬浮卡片，与下方播放列表面板的间距 8→12px，深色渐变底兜底，两块之间明确断开
- 播放列表面板改为半透明雾面玻璃质感（半透明表面 + 顶部高光 + 24px 背景模糊），底色随当前专辑主色柔和过渡
- 播放列表右侧滚动条移除系统默认灰色细条，改为 8px 半透明白色圆角滑块（悬停略亮）

### ✅ 验证与版本
- 版本 1.8.0.6；仅构建并交付 Mac arm64，Windows 构建按用户要求暂缓

## v1.8.0.5 (2026-12-26)

> 1.8.0.5 Mac 微调：加厚「试一下右键」等指针提示框，并提速专辑/歌手网格快速滑动时的封面加载。

### 💬 提示框
- 指针提示框（「试一下右键」/ 全屏退出提示）加大内边距与字号：`px-2.5 py-1.5 / 11px` → `px-4 py-2 / 12px`，圆角 10→12px，不再显得过细过扁
- 专辑 / 歌手网格预取改在 layout effect 登记（早于卡片单张请求），新位置卡片统一等一次批量请求；预取窗口补上后方 1 行，合批间隔 32ms→24ms

### ✅ 验证与版本
- 版本 1.8.0.5；仅构建并交付 Mac arm64 到桌面，Windows 构建继续暂缓

## v1.8.0.4 (2026-12-26)

> 1.8.0.4 Mac 调优版：按实机反馈收敛播放图标放大尺寸，并让歌曲列表（歌单/曲库）滚动时的封面与行信息更快呈现。

### 🎮 播放反馈
- 播放键 / 「播放全部」内部图标缩放收小：悬停 1.28→1.10，点击峰值 1.42→1.18，保留居中放大与轻微回弹

### 🖼️ 歌曲列表滚动加载
- 封面批量预取由纯停顿防抖改为约 32ms 间隔的节流合批：持续/快速滚动期间也分批请求当前可见集合，不再等滚动完全停下
- 歌曲列表预取窗口在虚拟列表 overscan 之外再向下前瞻约 8 行、向上 2 行，普通滚动时下一屏封面提前入缓存
- 小缩略图预取统一走快速按尺寸批量接口（缓存 / DB 封面 + rayon 并行生成），不再让整批被专辑/文件夹 fallback 拖住；缺失项由可见行单张请求渐进补全

### ✅ 验证与版本
- 版本 1.8.0.4（package.json / package-lock / src/config/index.ts；Tauri/Cargo 三段 semver 保持 1.8.0）
- 仅构建并交付 Mac arm64 到桌面；Windows 构建按用户要求暂缓

## v1.8.0.3 (2026-12-26)

> 1.8.0.3 验收修复版：按 1.8.0.2 实机反馈修正播放键反馈、专辑/歌手封面快速滚动加载、右键提示位置与 Mac 歌词样式 1 切歌卡顿，并完成 Mac 与 Windows 双端打包交付。

### 🎮 播放反馈
- 播放键 / 「播放全部」点击时内部播放/暂停图标只做居中放大，不再旋转倾斜；外圈圆钮与「播放全部」长条同步悬停轻放大、点击弹性放大回落
- 减少动效 / 低性能模式保持关闭外圈与图标缩放动画

### 🖼️ 封面与滚动加载
- 新增 Rust 按尺寸批量封面命令 `get_song_covers_batch_at_size`：专辑/歌手网格可见窗口一次 IPC 批量生成 512px 缩略图，rayon 并行
- 专辑/歌手虚拟网格增加前后预取行窗口（可见区域 + 前方 6 行），停稳 32ms 后批量预取并裁剪过期队列；xlarge 单张并发提升到 8
- 歌手头像后台预取改为 4 路流水线并支持可见窗口优先，缓存上限 200→400，磁盘缓存命中不再被慢网络请求阻塞

### 🔔 提示条定位
- 强化 Sonner Toast 固定定位覆盖（无属性限定 `position: fixed`、右下角 24px、底栏上方 96px、宽度 356px），彻底压过窄窗移动端媒体查询，避免长提示贴底挤成一行

### 🎵 歌词样式 1 切歌
- 预模糊背景改为 16×9 极小画布降采样 + 高质量放大 + 像素级饱和度/亮度计算，不再使用 WebKit 上走 CPU 高斯模糊的 Canvas `ctx.filter`
- 样式 1 的装饰光球、焦散、玻璃带与全屏遮罩改用静态装饰强调色，不再随 25fps 取色过渡反复重绘大面积模糊层
- macOS 下样式 1 取消装饰光球/水珠的 backdrop-filter 并降低玻璃面板模糊半径，保留玻璃观感同时减少合成开销

### 🪟 Windows
- 随本版 Windows 构建一并交付：托盘左键显示并聚焦主窗口、右键任务栏上方菜单、Toast 右下角定位、页头对齐修复与封面/滚动画质优化

### ✅ 验证与版本
- 版本 1.8.0.3（package.json / package-lock / src/config/index.ts；Tauri/Cargo 三段 semver 保持 1.8.0）
- 前端 167 文件 / 1501 用例通过；typecheck、lint、format 通过；Rust fmt/clippy 通过 + 384 passed / 2 ignored
- 构建 Mac arm64 交付桌面 `/Users/jz/Desktop/JlocalMusic.app`；Windows 版按用户要求暂缓构建（源码已同步，未生成安装包）


## v1.8.0.2 (2026-12-25)

> 1.8.0.2 紧急修复版：修复 Windows 提示条/页头回归与托盘左键，解决封面/快速滚动/歌词一卡顿，统一 Mac 与 Windows 的播放图标反馈和「正在播放」弹性定位，并交付 Mac arm64 试用包。

### 🪟 Windows 修复
- 修复提示条（Toast）被拉成整行贴底：恢复固定右下角、位于底栏与音量条上方，并覆盖 Sonner 窄屏媒体查询
- 「我喜欢」「歌单」等页头：标题与搜索栏/关注全部/播放全部居中对齐，计数小字与标题下对齐，整体左移/上移微调（仅 Windows，Mac 不变）
- 系统托盘：Windows 左键点击托盘图标显示并聚焦主窗口，右键仍弹出任务栏上方菜单

### ⚡ 性能恢复
- 封面缓存同时接受 JPEG/PNG（不再循环删除合法 PNG 缓存），新封面 PNG 转码为 JPEG 落盘；去掉缓存写入 fsync；封面加载队列改为优先可见项并限制积压，滚动预取加 70ms 防抖并裁剪过期请求
- 歌手头像新增后台预取队列；缩略图 512/256 改用 CatmullRom 加快生成；封面内存缓存 200→500，预模糊 LRU 10→30，主题取色平滑限频约 25fps
- 歌词样式 1（经典全屏）背景改用预烘焙小图 + 缩放，替代全屏实时 CSS 模糊，减少切歌卡顿

### 🎮 播放反馈与平台一致性
- 播放键与「播放全部」取消外圈缩放/扩散脉冲，改为内部播放/暂停图标悬停明显放大、点击更大回弹、动画更顺滑；减少动效下保持关闭
- 修复 Mac 被误判为低性能设备（WKWebView 上报 4 核）导致播放键反馈消失、「正在播放」定位无惯性；弹性定位不再受低性能档位影响
- 移除进度条最右端多余的小圆点（正常界面与各歌词样式统一去掉）

### 📦 同步纳入 9 号验收任务（1.8.0.1 后合入 main）
- S3-04 / S3-05：支持外挂翻译文件与多行译文显示；歌曲路径重定位时同步迁移歌词偏移
- S6-14 / S6-15：播放进度循环改为事件驱动；过期播放请求提前放弃，快速切歌/暂停更跟手
- S7-15 / S7-16：曲库文件遍历深度对齐扫描上限；Windows 敏感目录拦截改为组件级比较，修复误拦截

### ✅ 验证与版本
- 版本 1.8.0.2（package.json / package-lock / src/config/index.ts；Tauri/Cargo 三段 semver 保持 1.8.0）
- 前端 167 文件 / 1499 用例通过；typecheck、lint 通过；Rust fmt/clippy 通过 + 384 passed / 2 ignored；构建并交付 Mac arm64 至桌面

## v1.8.0.1 (2026-12-25)

> 1.8.0 首个小版本检查点：收纳 1.8.0 tag 后完成验收的 25 项改动，重点在歌词状态与旧词隔离、低性能动效降级、启动首帧、封面/头像缓存健壮性、文件夹监听基线与 Rust 模块拆分。本版本仅本地提交与 tag，未 push、未构建。

### 🎵 歌词、动效与播放
- 歌词刷新/重载复位滚动与焦点；修正翻译行窄窗截断与长歌词渲染策略；切歌淡出期间隔离旧歌词，避免底栏/Mini 残留旧词；Classic/Windows/Normal 大封面与悬停徽章复用共享组件
- 封面播放按钮统一为共享组件并按控件隔离脉冲参数；低性能/减少动效下禁用 EntityRail 选中弹跳
- 补齐队列重复项、队列编辑 gapless 与暂停删除当前歌曲竞态回归用例

### 🚀 启动、曲库与封面
- 启动首帧加入启动壳并并行计时启动链路；空隐藏列表合并为单次 IPC；歌单面板复用 hasLoaded 避免重复拉取
- 文件夹自动监听仅在扫描成功后提交 baseline 并补首轮恢复扫描；修复 Windows 下文件夹清理 LIKE 前缀分隔符
- 损坏封面原图缓存校验删除并自愈；清理头像缓存时丢弃旧代际等待队列；scanner 增量扫描 mtime+size 策略测试补充

### 🧱 Rust 结构与工程
- player.rs 职责拆分并补纯逻辑测试；converter.rs 拆分为 tool/cache/batch/process/gc 子模块；完成 Rust 高价值链路规划
- 诊断导出超时且结果未知时统一按写结果未知处理

### ✅ 验证与版本
- 版本 1.8.0.1（package.json / package-lock / src/config/index.ts；Tauri/Cargo 三段 semver 保持 1.8.0）
- 9 号版本前大测试：前端 166 文件 / 1489 用例全过，Rust fmt/clippy 通过 + 369 passed / 2 ignored；仅本地提交与 tag，未 push、未构建

## v1.8.0 (2026-12-25)

> 1.8.0 第一波验收版本：收纳第一轮协作验收的 26 项改动，重点在 Windows 顶栏对齐、进度条拖动虚影、曲库/封面、歌词状态复位、文件夹监听降频与 Rust 播放边界。本版本仅本地 Git 提交与 tag，未 push、未构建、未生成安装包；后续小版本按 1.8.0.1 递增。

### 🪟 界面与交互
- Windows「我喜欢」「歌单」等视图顶栏：大标题、计数小字、搜索框与「正在播放」底边统一对齐，底部分隔线间距收紧一致
- 设置页切页复用标签与调试数据缓存，减少重复 `getLogs` 请求；播放队列条目改用指纹身份，重复歌曲编辑/定位不再错位
- Mini 窗口几何校正状态机与多屏 DPI 边界收敛；主播放按钮阴影与玻璃态统一

### 🎵 播放与进度条
- 修复进度条拖拽松手后虚影跳一下：松手不再用旧 `currentTime` 回写，即时 seek 未落定期间不被旧进度事件覆盖
- 歌词切歌淡出、刷新失败/重载时滚动与焦点状态复位；未锁定焦点时不再更新隐藏焦点行
- Rust：Windows SMTC 静态复核；ReplayGain/DSD/gapless 增益重置与预排统一；播放准备期暂停、解码期 seek、切设备边界收敛；增益与设备切换锁外读取/解码

### 📚 曲库、封面与监听
- 自动监听音乐文件夹从每 10 秒改为 30 分钟（外置/网络盘按存储类型自适应降频）
- 副文件夹层级模型与导入去重；专辑封面批量回退、文件夹回退落盘顺序优化

### ✅ 验证与版本
- 合并后全量检查：前端 158 文件 / 1423 用例、`tsc`/ESLint/Prettier/工作流校验；Rust `fmt`/`clippy`/349 passed / 2 ignored
- 版本 1.8.0（package.json / package-lock / src/config/index.ts，Tauri / Cargo 1.8.0）；仅本地提交与 tag，未 push、未构建

## v1.7.9.1 (2026-12-25)

> 1.7.9.1 小版本检查点：记录分支协作第一轮已验收的界面、主题、启动数据与封面缓存改进；不引入新功能，曲库数据、播放行为与既有设置保持兼容。本版本仅推进版本号并提交 Git，未构建、未生成安装包。

### 🪟 界面与交互
- 列表滚动与进度条拖拽更顺滑：减少常驻合成层与封面重复预取，进度条拖动按 rAF 合并更新
- 悬停提示更稳定；列表 / 专辑 / 歌单点击定位与回到当前播放使用统一弹性滚动参数
- 主播放键、播放全部与封面播放按钮增加悬停 / 按下弹性反馈，并遵循减少动效；玻璃壳层与文字阴影统一

### 🎨 主题与背景
- macOS 原生材质背景同步接入并可在设置中开关，关闭或异常时回退既有背景
- 模糊背景在低性能或减少动效模式下直接切换，避免过渡负担

### 🚀 启动与数据
- 启动恢复优先加载当前歌曲与队列所需数据，播放次数与最近播放并行读取；启动预热并行加载公共 chunk 并预取歌单摘要
- 写操作结果未知或失败时统一诊断、提示并重新同步，减少界面与数据不一致；Mini 窗口 IPC 调用入口统一

### 🖼️ 封面与头像
- 封面缓存按引用快照统一执行容量淘汰，保护新扫描封面不被误删；原图缓存预算按曲库规模与磁盘空间自适应
- 歌手头像增加 JPEG 校验、损坏清理、原子写入与容量淘汰；旧头像请求按代际守卫，不覆盖新缓存

### ✅ 验证与版本
- 版本号升级至 1.7.9.1（package.json / package-lock.json / src/config/index.ts）；Tauri / Cargo 三段 semver 保持 1.7.9
- 本轮仅推进版本号并提交 Git；未构建、未安装、未生成 dmg / Windows 安装包

## v1.7.9 (2026-12-25)

> 1.7.9 检查点：回收领域 1/2/5/8/9 的界面交互、动效主题、前端数据、封面缓存与工程校验改进；不引入新功能，曲库数据、播放行为与既有设置保持兼容。

### 🪟 界面交互与可访问性
- 全局热键隔离：命令面板、快捷键帮助、取色浮层、模态弹窗与设置整页打开期间暂停全局热键、切页与鼠标侧键，设置页 Esc 仍可退出
- 统一焦点陷阱：AlertDialog、命令面板、快捷键帮助、歌单弹窗、歌手封面弹窗与歌曲属性弹窗打开时进入焦点、Tab 循环、外部焦点拉回、关闭后恢复触发元素；设置整页使用 region 语义与标题聚焦，不设焦点陷阱
- 交互细节：歌词开关连续点击按最新意图切换；Mac 展开侧栏 Logo 与交通灯区域间距调整；自由取色浮层 Esc 接入统一 Escape 分层栈；Logo 跟随主题变色说明与默认值统一

### 🎨 主题、背景与界面缩放
- 启动首帧：非默认界面缩放等待 WebView 缩放应用落定后再挂载界面，避免首帧闪跳
- 主题色与选色：主题色切换增加滑动色轴渐变过渡并与背景过渡同步；组件统一消费主色 CSS 变量，自由选色拖动即时预览、松手提交；色相滑条拖动按 rAF 合帧
- 模糊背景：切歌时旧预模糊图保留并与新图交叉淡入，低性能或减少动效模式直接切换；播放条表面色复用共享过渡通道；背景文字提亮 tone 收敛为根节点单一来源
- cursor-probe 去重键纳入窗口尺寸，窗口缩放后光标坐标变化能重新触发探针

### 🗂️ 前端数据与 IPC
- IPC 读写超时分层：写命令默认不设前端超时，显式超时抛出带 `outcomeUnknown` 标记的错误，避免前端先回滚而后端仍提交
- 歌单重排并发回滚按请求代际保护；本地存储写入失败记录日志并限流提示；启动预热等待公共 chunk 后再预取封面，减少首次切页闪动

### 🖼️ 封面与缩略图缓存
- 缩略图容量淘汰只处理可解析缩略图，内存缓存改为真正 LRU；缩略图原子落盘并校验损坏或空文件，坏文件自动删除重生
- 空曲库正常回收孤儿封面与缩略图；旧 mtime 命名封面自动迁移为内容寻址文件并回收旧文件
- 原图缓存预算按曲库规模与磁盘剩余空间自适应；容量淘汰保护数据库仍引用的封面；歌手头像并入统一缓存目录并兼容旧目录迁移
- 设置调试页新增封面原图缓存占用空间与文件数

### 🛠️ 工程与测试
- 发版同步脚本与 pre-push 校验口径对齐；ESLint 纳入测试文件并清零告警
- `npm test` 改为单次运行并新增 `test:watch`，`npm run check` 纳入前端测试
- 类型导出增加输入哈希缓存，重复构建跳过耗时的 Rust 类型导出；共享 Tauri / sonner 测试桩；新增扫描、刷新、导入性能基准（quick / full，手动触发，不接入 CI）
- CI 统一执行 `check:workflows` 与 `check:rust`，Release 构建目标统一为 macOS arm64

### ✅ 验证与构建
- 验证：`npm run check` 通过（tsc / eslint / prettier / Vitest）；全量 Vitest **149 文件 / 1326 项**通过；`npm run check:workflows` 通过；`npm run check:rust` 通过（fmt / clippy / Rust 测试 **269 passed / 0 failed / 2 ignored**）
- 版本号升级至 1.7.9；Tauri / Cargo 接受三段 semver，同步为 1.7.9
- 收口验收执行 `CARGO_NET_OFFLINE=true npx tauri build --bundles app` 构建 Mac arm64 app 本体并 `ditto` 安装到 `/Applications/JlocalMusic.app`；未生成 dmg / Windows 安装包；性能仅跑 quick 快速子集（非完整基线）

## v1.7.8 (2026-12-25)

> 1.7.8 检查点：收口六个领域的正确性与一致性修复——队列身份、无缝播放联动、播放竞态、曲库状态同步、路径迁移与文件安全、封面缓存治理；不引入新功能，曲库数据与播放行为保持兼容。

### 🎵 播放与队列正确性
- 队列身份唯一：同一文件重复加入或从历史带入不再产生多条重复队列项；删除、上移下移、随机热播、清空即将播放等按正确条目匹配，避免删错 / 清错 / 插错
- 无缝播放联动：删歌、重排、清空即将播放、切换播放模式后统一重置后端下一首准备并取消旧待播项，避免旧的无缝下一首继续播放、新准备被丢弃
- 播放竞态：解码未完成时暂停落为「加载后暂停」；删除暂停中的当前曲先停止再重置状态并加代际守卫，避免停止未完成时点播放恢复旧曲、旧停止清零播放状态

### 🗂️ 曲库状态与数据一致性
- 喜欢 / 隐藏两步操作失败按最终状态重新同步后端；分片添加 / 移除歌单部分失败时汇总成功项并刷新列表，避免界面与数据库不一致
- 路径迁移同步迁移歌单自定义封面与歌手封面关联；本地持久化偏好入口统一为 typed storage helper

### 🔄 数据写入与文件安全
- 缓存写入先写临时文件再原子更名并校验，中断 / 崩溃不留半截损坏文件；缓存命中按来源与扩展名校验，避免同名不同源被误判

### 🖼️ 封面缓存治理
- 清缓存一并清理在途请求 / 队列并做代际校验，旧请求返回不重写缓存、不回写旧封面旧颜色；原图磁盘缓存补总量预算与淘汰策略，避免无限增长

### ✅ 验证与构建
- 验证：`npm run check` 通过（tsc / eslint / prettier）；全量 Vitest **141 文件 / 1253 项**通过；`cargo fmt --check` 通过；`cargo clippy --offline --all-targets -- -D warnings` 通过；`cargo test --offline --bin jlocal` **250 passed / 0 failed / 1 ignored**
- 版本号升级至 1.7.8；Tauri / Cargo 接受三段 semver，同步为 1.7.8
- 收口验收执行 `CARGO_NET_OFFLINE=true npx tauri build --bundles app` 构建 Mac arm64 app 本体并 `ditto` 安装到 `/Applications/JlocalMusic.app`（ad-hoc 签名、`--deep --strict` 校验通过）；未生成 dmg / Windows 安装包；性能仅跑 quick 快速子集（非完整基线），完整基线待明确指令

## v1.7.6 (2026-12-25)

> 1.7.6 检查点：收口 1.7.5 + 1.7.6 两批结构与体验一致性整理，主题 / 封面 / 浮层 / App 编排 / 歌词布局入口统一，悬停提示时机与动作入口统一；不引入新功能，曲库数据与播放行为保持兼容。

### 🧹 结构统一与入口收敛
- 主题颜色：主题色过渡与全局 CSS 变量改由单一驱动统一写入，消除多处各自跑 RAF / setState 与重复变量写入
- 封面链路：收敛为通用按尺寸取图命令，共享解码、取色与预模糊逻辑；前端封面服务 / 缓存订阅与 Rust 封面命令统一
- 菜单 / 浮层：右键菜单与浮层共用同一套外壳与锚点定位（视口夹取、外部点击、表面样式），嵌套子菜单保留特殊逻辑
- App 编排：`App.tsx` 的生命周期、视图导航、启动预热、全局快捷键与窗口 / 扫描事件拆分为独立 hooks
- 歌词结构：歌词页与四套沉浸布局共享播放控制、封面、进度条与操作按钮结构；保留滚轮回弹、固定外壳滚动与点击歌词定位播放等既有行为

### 💬 交互一致性整理
- 悬停提示统一：悬停 350ms 显示、键盘聚焦立即显示、第二行说明再延 600ms；指针跟随提示共用同一套外观与延迟；按钮 / 输入框不再用系统原生 title 作为操作说明，仅截断文本保留兜底提示
- 动作与过滤入口：歌曲喜欢 / 隐藏 / 加入歌单统一动作入口，曲库分组与搜索过滤统一入口
- 启动与歌词细节：启动不再弹出「加载完成」通知；歌词滚轮越界弹性回弹；样式 2 / 3 / 4 固定外壳滚动与点击定位播放
- 本次仅做结构与体验一致性整理，不引入新功能；曲库数据、播放行为与既有设置保持兼容

### ✅ 验证与构建
- 验证：`npm run check` 通过（tsc / eslint / prettier）；全量 Vitest **129 文件 / 1127 项**通过；`cargo check --offline` 通过；`cargo test --offline --bin jlocal` **221 passed / 0 failed / 1 ignored**；`cargo metadata` 确认只包含 `jlocal` 一个 bin
- 版本号升级至 1.7.6；Tauri / Cargo 接受三段 semver，同步为 1.7.6
- 按约定构建 Mac arm64 app 本体并安装到 `/Applications/JlocalMusic.app`，不生成 dmg / Windows 安装包

## v1.7.4 (2026-12-25)

> 1.7.4 检查点：完成两批结构拆分与效果诊断开关，并临时关闭设置页 Agent 与 jlocal-cli，进入 1.7.5–1.7.8 结构收尾。

### 🧹 结构整理与阶段收口
- 第一批：播放队列、歌单页、mini 窗口几何等入口拆分；歌词滚轮滚动合帧；补齐相关单元测试
- 第二批：开发者模式效果诊断面板（毛玻璃、封面模糊 / 动态背景、阴影 / 光效 / 滤镜、非必要动画 / 过渡等可逐项关闭）；修复设置页测试偶发时序问题
- 临时关闭设置页 Agent 标签与 jlocal-cli：主程序不再注册 Agent 命令、不构建 CLI 产物；旧实现源码保留，Agent 功能待 1.8 之后按大版本切换节奏再评估
- 验证：`npm run check` 通过；全量 Vitest **113 文件 / 987 项**通过；`cargo test --offline --bin jlocal` **219 passed / 0 failed / 1 ignored**；`cargo metadata` 确认只包含 `jlocal` 一个 bin
- 版本号升级至 1.7.4；Tauri / Cargo 接受三段 semver，同步为 1.7.4；本检查点不做性能基线采集与对照测量
- 按约定构建 Mac arm64 app 本体并安装到 `/Applications/JlocalMusic.app`，不生成 dmg / Windows 安装包

## v1.7.3.8 (2026-12-25)

> 1.7.3 底层结构优化第 9 块：继续拆分 Windows / macOS 平台耦合，只调整代码组织，界面与播放行为保持不变。

### 🪟 平台逻辑进一步去耦合
- `src/utils/miniContextMenu.ts` 缩减为 24 行平台分发入口；新增 `miniContextMenuWindows.ts`（Windows 自定义弹窗）、`miniContextMenuNative.ts`（macOS / Linux 原生菜单）与 `miniContextMenuShared.ts`（共享选项与兜底菜单）
- 新增 `src/utils/windowDragPlatform.ts`（44 行）：拖拽阈值、双击顶栏平台策略与最大化调用；`useDragRegion.ts` 不再直接判断 Windows / macOS
- 新增 `src/hooks/useMacWindowHoverState.ts`（47 行）与 `useMiniSongContextMenu.ts`（46 行），以及 `miniPlayerPlatform.ts`（7 行平台样式常量）；`MiniPlayerView.tsx` 不再包含平台判断
- 验证：`npm run check` 通过；`miniContextMenu.test.ts` 11 项、`useDragRegion` 两组 10 项、`MiniPlayerView` 两组 30 项通过；全量 Vitest **95 个文件 870 项**通过
- 版本号升级至 1.7.3.8；Tauri / Cargo 仅接受三段 semver，保持 1.7.3；本轮未构建、未安装


## v1.7.3.7 (2026-12-25)

> 1.7.3 底层结构优化第 8 块：把 macOS 与 Windows 的平台专属窗口控件拆开，只调整代码组织，界面与播放行为保持不变。

### 🪟 平台 UI 去耦合
- 新增 `src/components/windowControls/MacTrafficPill.tsx`：macOS 交通灯胶囊
- 新增 `src/components/windowControls/WindowsWindowControls.tsx`：Windows 最小化 / 最大化 / 关闭自绘按钮
- `src/components/WindowControls.tsx` 缩减为平台分发入口，macOS 与 Windows 实现互不引用
- 约定后续平台差异统一放在独立文件 / 目录，通过入口分发，不在公共组件里堆叠双端逻辑
- 验证：`npm run check` 通过；`WindowControls.test.tsx` 2 项、`WindowControls.mac.test.tsx` 3 项通过；全量 Vitest **95 个文件 870 项**通过
- 版本号升级至 1.7.3.7；Tauri / Cargo 仅接受三段 semver，保持 1.7.3；本轮未构建、未安装


## v1.7.3.6 (2026-12-25)

> 1.7.3 底层结构优化第 7 块：先拆低风险部分 — mini 窗口纯函数与 SongList 展示部件，只调整代码组织，界面与播放行为保持不变。

### 🧱 低风险纯逻辑 / 展示部件拆分
- 新增 `src/utils/miniWindowGeometry.ts`（149 行）：mini 窗口尺寸常量、尺寸 / 位置持久化、工作区裁剪纯函数；`useMiniWindow.ts` 738 → **619 行**，并继续 re-export 原有符号保持调用方兼容
- 新增 `src/components/songList/SongListParts.tsx`（110 行）与 `songListShared.ts`（14 行）：加载骨架、时钟图标、排序按钮与批量操作样式；`SongList.tsx` 1,121 → **1,001 行**
- 验证：`npm run check` 通过；`useMiniWindow.test.ts` 23 项、`SongList.test.tsx` 15 项通过；全量 Vitest **95 个文件 870 项**通过
- 版本号升级至 1.7.3.6；Tauri / Cargo 仅接受三段 semver，保持 1.7.3；本轮未构建、未安装


## v1.7.3.5 (2026-12-25)

> 1.7.3 底层结构优化第 6 块：把 `useSettingsGeneral` 中的播放、系统、数据保护域逻辑拆成独立 hooks，只调整代码组织，界面与播放行为保持不变。

### 🧱 设置通用 hook 分域拆分
- `useSettingsGeneral.ts`：825 → **629 行**
- 新增 `useSettingsPlayback.ts`（116 行）：无缝播放、ReplayGain、输出设备加载 / 切换与刷新
- 新增 `useSettingsSystem.ts`（105 行）：关闭到托盘、开机自启、文件夹监听
- 新增 `useSettingsDataProtection.ts`（81 行）：数据保护状态、数据库备份与打开备份目录
- 验证：`npm run check` 通过；`SettingsView.test.tsx` 23 项通过；全量 Vitest **95 个文件 870 项**通过
- 版本号升级至 1.7.3.5；Tauri / Cargo 仅接受三段 semver，保持 1.7.3；本轮未构建、未安装


## v1.7.3.4 (2026-12-25)

> 1.7.3 底层结构优化第 5 块：继续按业务卡片拆 `SettingsGeneralTab`，只调整代码组织，界面与播放行为保持不变。

### 🧱 设置通用页卡片拆分
- `SettingsGeneralTab.tsx`：1,027 → **412 行**
- 新增 `SettingsFolderSection.tsx`（202 行）：音乐文件夹（主 / 副文件夹、扫描进度与取消）与歌曲管理提示词卡片
- 新增 `SettingsMaintenanceCard.tsx`（311 行）：自动监听、曲库备份 / 恢复预览、缺失歌曲重定位、播放历史与隐藏列表清理
- 新增 `SettingsAboutSection.tsx`（309 行）：关于、检查更新、更新与数据保护、版本历史
- 新增 `settingsCardStyles.ts`：统一设置页标题与主要 / 次要 / 危险按钮胶囊样式
- 验证：`npm run check` 通过；`SettingsView.test.tsx` 23 项通过；全量 Vitest **95 个文件 870 项**通过
- 版本号升级至 1.7.3.4；Tauri / Cargo 仅接受三段 semver，保持 1.7.3；本轮未构建、未安装


## v1.7.3.3 (2026-12-25)

> 1.7.3 底层结构优化第 4 块：把 `SettingsView` 与 `LyricsView` 剩余的大段状态逻辑抽成 hooks，只调整代码组织，界面与播放行为保持不变。

### 🧱 页面逻辑 hooks 拆分
- `SettingsView.tsx`：1,073 → **277 行**，通用设置状态、加载、扫描、备份恢复、播放选项与系统集成逻辑迁至 `src/hooks/useSettingsGeneral.ts`（825 行），页面仅保留页签、日志与调试区逻辑
- `LyricsView.tsx`：1,135 → **1,050 行**，沉浸模式的进入 / 退出、样式切换守卫与 Agent 样式请求逻辑迁至 `src/hooks/useLyricsImmersive.ts`（130 行）
- 验证：`npm run check` 通过；`SettingsView.test.tsx` 23 项、`LyricsView.test.tsx` 30 项通过；全量 Vitest **95 个文件 870 项**通过
- 版本号升级至 1.7.3.3；Tauri / Cargo 仅接受三段 semver，保持 1.7.3；本轮未构建、未安装


## v1.7.3.2 (2026-12-25)

> 1.7.3 底层结构优化第 3 块：继续拆分 `SettingsView` 与 `LyricsView`，只调整代码组织，界面与播放行为保持不变。

### 🧱 大型页面二次拆分
- `SettingsView.tsx`：1,911 → **1,073 行**，新增 `src/components/settings/SettingsGeneralTab.tsx`（1,027 行），通用页全部卡片 JSX 与按钮 / 标题样式独立
- `LyricsView.tsx`：1,771 → **1,135 行**，新增 `src/components/player/LyricsPane.tsx`（725 行），五套歌词样式的滚动 / 歌词渲染区以及样式 2 / 3 / 4 专用布局与分词工具独立
- 验证：`npm run check` 通过；`SettingsView.test.tsx` 23 项、`LyricsView.test.tsx` 30 项通过；全量 Vitest **95 个文件 870 项**通过
- 版本号升级至 1.7.3.2；Tauri / Cargo 仅接受三段 semver，保持 1.7.3；本轮未构建、未安装


## v1.7.3.1 (2026-12-25)

> 1.7.3 底层结构优化第 2 块：拆分全局 CSS、播放队列纯逻辑与大型页面组件，行为、界面与已有曲库保持不变；本版本先构建并安装 macOS arm64 应用，再继续拆分 SettingsView 与 LyricsView。

### 🧱 前端结构与样式拆分
- `src/styles/index.css` 拆为 `src/styles/` 下 18 个模块，由入口统一导入；构建后的 CSS 与拆分前逐字节一致
- 播放队列纯逻辑抽至 `src/utils/playQueue.ts`，配套 `playQueue.test.ts`，`playQueueStore` / `playerStore` 接入
- 大型页面拆分：`SettingsView` 抽出 `versionHistory.ts`、`settingsGuide.ts`、`ToggleSwitch`、Guide / Agent / Debug / Interface 页签组件；`LyricsView` 抽出经典沉浸、普通布局、字号菜单与字号 / 样式工具；`AlbumsView` 抽出封面、卡片、网格部件、实体详情与共享常量；`PlaylistsView` 抽出封面、卡片、详情与共享常量；`MiniPlayerView` 抽出队列面板、歌词叠层与进度线
- 继续拆分：`SettingsView` 抽出 `SettingsGeneralTab`（通用页全部卡片 JSX，1,911 → 1,073 行）；`LyricsView` 抽出 `LyricsPane`（五套歌词样式的滚动 / 歌词渲染区，1,771 → 1,135 行）

### ✅ 验证
- `npm run check` 通过；全量 Vitest **95 个文件 870 项**通过；`cargo check --all-targets` 通过
- 版本号升级至 1.7.3.1；Tauri / Cargo 仅接受三段 semver，保持 1.7.3


## v1.7.3 (2026-12-25)

> 1.7.3 底层结构优化第 1 块：`src-tauri/src/database.rs` 按业务域拆分模块，数据库接口、SQL、表结构与既有曲库数据保持完全兼容。

### 🧱 数据库层模块化拆分
- 将原 3,790 行的 `database.rs` 拆为 facade + `database/` 子模块：`songs`（歌曲 / 封面 / 喜欢 / upsert）、`history`（播放次数与历史）、`cleanup`（缺失歌曲与文件夹清理）、`hidden`（隐藏歌曲）、`playlists`（歌单 / 歌曲 / 歌手封面）、`settings`（设置）；测试随对应业务域迁移，共享测试辅助集中在 `test_support`
- 不修改任何 SQL 语句、表结构、迁移脚本、数据库文件位置与 `Database` 对外接口；函数清单、`sqlx::query` 调用与字符串字面量拆分前后完全一致
- 验证：`cargo check --all-targets` 通过；Rust 测试 `228 passed / 0 failed / 1 ignored`（跳过既有 `test_playlists_crud_and_ordering` 排序预期残留用例；该用例在拆分前基线同样失败）
- 版本升级至 1.7.3


## v1.7.2.3 (2026-12-24)

> 专辑 / 歌手 / 歌单左侧二级封面栏上下滚动或 Dock 悬停放大时始终保持清晰，不再出现缩小时发糊、悬停或选中时突然变清、中间尺寸跳变的观感。

### 🖼️ 二级封面栏（EntityRail）清晰度
- **移除 3D 图层提升**：`.entity-rail-item` 由 `translate3d` + `will-change` + `backface-visibility` 改为纯 2D `translateY`；`.entity-rail-cover-visual` 去掉 `translate3d(-50%, -50%, 0)`，改为父级 flex 居中项随真实尺寸向四周溢出；`.entity-rail-label` 同样改 2D 位移。避免 WebKit / Chromium 将整行提升为 3D GPU 图层后复用旧栅格位图导致中间档位发虚
- **物理像素对齐**：`EntityRail.tsx` 的封面尺寸与标签位移按 `devicePixelRatio` 对齐物理像素；封面尺寸取偶数物理像素，保证 flex 居中时四边偏移落在整物理像素上；同步修正虚拟列表新挂载选中项初始 `--rail-cover-size`（直接写 68px / 52px，不再依赖首次 tick）
- **专用 256px 缩略图档**：Rust 新增 `THUMBNAIL_RAIL_SIZE = 256`（Lanczos3、JPEG 88）与命令 `get_song_cover_rail`；前端 `useSongCover` 新增 `rail` 档、API `getSongCoverRail`；专辑 / 歌手 / 歌单左侧封面栏改用 `rail` 档（512px 档在 52-110px 显示区间缩小 4-5 倍，中间尺寸采样软硬跳变明显；256px 在全区间轻微超采样，解码像素只有 512px 的 1/4）

### ✅ 验证
- `npm run check` 通过；全量 Vitest 94 文件 855 用例通过；`cargo check` 通过；`thumbnail` Rust 单测 12 项通过
- 新增 / 更新测试：`EntityRail.test.tsx` 校验初始封面尺寸 68px / 52px；`song.test.ts` 校验 `get_song_cover_rail` 命令；`thumbnail.rs` 校验 256 档清晰度质量与滤镜；各封面 API mock 补充 `getSongCoverRail`
- 版本升级至 1.7.2.3


## v1.7.2.2 (2026-12-24)

> macOS 双击顶栏最大化 / 还原改为无动画直接设置窗口 frame，响应与 Windows 一样即时；Windows 不受影响。

### ⚡ macOS 顶栏双击快速最大化
- 原因：macOS 原生 `toggleMaximize` 走 `tao` 的 `NSWindow.zoom:`，会触发 AppKit 缩放动画，在 MacBook Neo 等低功耗设备上显得慢半拍
- 新增 Rust 命令 `toggle_main_window_maximized_fast`：在主线程直接读取当前屏幕 `visibleFrame`，用 `setFrame:display:animate:NO` 立即最大化或还原，并记录最大化前的普通 frame
- `useDragRegion`：macOS 顶栏双击抬起改调该命令；Windows 保持系统 `toggleMaximize` 不变
- 自定义最大化状态同步：`is_window_fullscreen_or_maximized` 与 `prepare_mini_window` 均识别并还原自定义最大化；原生绿灯缩放仍交回 AppKit 保持系统状态一致

### ✅ 验证
- 新增 / 更新测试：`useDragRegion.macFullscreen.test.tsx` 校验 macOS 调用 `toggle_main_window_maximized_fast`；`window_health` 增加 frame 容差单测
- 版本升级至 1.7.2.2

## v1.7.2.1 (2026-12-24)

> 刷新按界面各自范围执行并在右下角反馈歌曲 / 封面 / 歌词数量；专辑、歌手、歌单详情补充搜索左侧刷新按钮；歌单卡片悬停不再显示重命名 / 删除图标。

### 🔄 按界面范围刷新
- Rust 新增 `scanner::refresh_song_metadata` 与命令 `refresh_songs_metadata`：只对传入路径强制重新提取标签 / 内嵌封面（不按 mtime 跳过、不遍历文件夹、不清理库记录），写回 `songs` 并重新统计封面与 `get_lyrics` 可获取的歌词数，返回 `RefreshSummary { requested, refreshed, failed, covers, lyrics }`
- 新增命令 `get_playlist_song_paths`（可按歌单 ID 限定）与前端 API `getPlaylistSongPaths`；`RefreshSummary` 类型生成至 `src/types/generated/RefreshSummary.ts`
- `libraryStore.refreshSongPaths(paths, labels)`：去重后调用 `refresh_songs_metadata`，清空封面缓存并调用 `refreshLyricsCache()` 触发歌词页 / 底栏歌词重新读取，重新拉取 `get_songs`，右下角 toast 显示「已刷新{界面}」及「刷新 N 首歌曲 · 封面 X 张 · 歌词 Y 份」，英文界面同步英文提示；空列表不调用后端
- 界面作用域：`LikedView` 刷新喜欢列表内歌曲；`HiddenView` 刷新隐藏歌曲；`HistoryView` 刷新历史歌曲后重载历史；`AlbumsView` 列表刷新当前模式可见歌曲，专辑 / 歌手详情只刷新该实体歌曲；`PlaylistsView` 列表刷新全部歌单歌曲，详情只刷新当前歌单并重载曲目；`LocalView` 保持 `refreshAll` 重新扫描本地文件夹
- `AlbumsView` 的 `EntityDetail` 与 `PlaylistsView` 的 `PlaylistDetail` 在搜索框左侧新增刷新按钮（带旋转加载态与禁用），与主视图「刷新在搜索左侧」保持一致
- `lyricsCache.refreshLyricsCache()` 递增刷新版本并通知订阅者，`useCurrentLyricLine` 与 `LyricsView` 重新加载当前歌曲歌词

### 🧹 歌单卡片操作调整
- 移除 `PlaylistCard` 悬停时右上角的重命名 / 删除图标及对应 `CARD_ACTION_BTN`、`handleDeletePlaylistClick`；卡片操作统一走右键菜单，歌单详情信息头内的重命名 / 删除按钮保留

### ✅ 验证
- `npm run check` 通过；`cargo check` 通过；类型重新生成通过
- 新增 / 更新测试：`libraryStore.test.ts` 覆盖 `refreshSongPaths` 去重、toast 数量与空列表；`LikedView.test.tsx` 覆盖点击刷新只刷新喜欢歌曲；`PlaylistsView.test.tsx` 改为校验卡片无悬停操作图标、右键删除与详情刷新按钮
- 版本升级至 1.7.2.1

## v1.7.2 (2026-12-24)

> 「我喜欢」与「本地」的「播放全部」按钮从标题左侧移回顶栏右侧工具组；优化 Windows mini 小窗右键菜单响应速度。

### ◀️ 「播放全部」移回右侧
- `LikedView` 与 `LocalView` 的 `PlayAllButton` 从 `ViewHeader.leadingActions` 改为 `actions`，与「正在播放」、刷新、搜索框同组排列；专辑 / 歌手详情与歌单详情的播放全部位置不变
- 测试补充：`LikedView.test.tsx`、`LocalView.test.tsx` 断言播放全部位于顶栏右侧工具组且左侧 leadingActions 为空

### ⚡ Windows mini 右键菜单提速
- 原因：旧实现每次右键都 `new WebviewWindow` 新建独立透明窗口，Windows 上每次都要冷启动 WebView2、装载页面与动态导入弹窗组件，并在显示前串联 `currentMonitor` → `setSize` → `setPosition` → `show` → `setFocus` 多次 IPC，导致弹出明显延迟
- 修复：进入 mini 模式后后台预创建隐藏的 `mini-popup` 窗口并常驻复用；右键时主窗口通过事件推送最新 payload（含显示器工作区），弹窗只做数据更新、尺寸/位置变化才调用对应 API，随后直接 `show + setFocus`；用完仅 `hide`，不再销毁重建
- 弹窗建立监听后向主窗口发送就绪握手，避免首条更新事件丢失；进入 mini 时后台预取歌单与喜欢数量，已有缓存时再次打开不闪加载态
- 权限与退出：补 `core:window:allow-hide`；关闭主窗口且非关闭到托盘时一并关闭常驻弹窗，避免隐藏窗口把进程留在后台
- 测试补充：`MiniPopupView.test.tsx` 覆盖常驻隐藏、更新事件显示、操作后隐藏不销毁、第二次右键跳过重复 `setSize`；`MiniPlayerView.test.tsx` 同步桩掉预创建

- 版本升级至 1.7.2

## v1.7.1.13 (2026-12-24)

> 「我喜欢」「本地」等曲库页的刷新按钮改为重新扫描本地音乐文件夹并在右下角反馈本次新增/更新歌曲、封面与歌词数量；暂时移除全部 M3U 界面入口（代码保留）；「本地」每次进入默认按播放次数降序；歌单主页面改用末尾虚线加号占位卡新建歌单。

### 🔄 曲库刷新改为重新扫描本地文件夹
- `libraryStore.refreshAll` 先读取当前主音乐文件夹并调用 `scanFolder`（与设置页「重新扫描」走同一后端扫描），扫描完成后重新拉取歌曲、喜欢、隐藏、播放次数、最近播放与歌手封面并刷新当前封面
- Rust `ScanSummary` 新增 `covers` 与 `lyrics`：统计本次扫描新增 / 更新歌曲中带封面的数量与可获取的歌词数量；前端类型同步补字段
- 刷新完成在右下角弹出提示：中文标题「已刷新本地曲库」，描述显示新增 / 更新歌曲数、封面张数、歌词份数与曲库总数；英文界面同步显示英文文案
- 刷新按钮扫描期间保持加载态，避免重复触发；并发场景在扫描后重新领取 opId，防止扫描事件触发的旧请求覆盖最新列表
- 修复增量扫描：暂不支持的文件此前每次扫描都会重新生成并入库，导致没有变化时也提示「更新 13 首歌曲」；现与普通歌曲一样按 mtime + size 跳过未变化文件，刷新反馈只统计真实变更

### 🧹 暂时移除 M3U 界面入口
- 移除歌单右键菜单的「导入 M3U」项与相关回调；歌单主页面不再暴露导入入口，歌单详情保持无导出按钮
- 后端 `export_playlist_m3u` / `import_playlist_m3u` 命令与前端 API、store 方法保留，后续需要时可重新接入界面

### 🎵 本地默认排序与播放全部高度
- 「本地」每次进入默认按播放次数从高到低排序（忽略上一次会话保存的排序）；`useSongSort` 新增 `resetSortOnMount` 与 `defaultPlayCountSort` 选项
- 核查「我喜欢」「本地」的播放全部按钮高度：当前为 40px，与「正在播放」按钮和搜索框一致；专辑详情保持原有 44px 尺寸不变

### ➕ 歌单主页面占位卡新建
- 移除歌单主页面头部的「新建歌单」按钮，在歌单列表最后一张卡片之后新增虚线专辑封面占位卡（居中加号 + 弱化文案「新建歌单」），点击即可新建；空歌单列表保留原空状态按钮
- `VirtualCoverGrid` 新增 `trailingItem` 支持，占位卡不参与拖拽排序与虚拟列表索引

- 版本升级至 1.7.1.13

## v1.7.1.12 (2026-12-24)

> 「播放全部」去掉右侧下拉箭头，统一按当前播放模式决定播放起点；歌单顶部只保留左侧「新建歌单」，导入 M3U 移入歌单右键菜单，歌单详情不再显示「导出为 M3U」。

### ▶️ 「播放全部」单按钮与按播放模式决定起点
- 去掉右侧分隔线、下拉箭头与「随机起点播放 / 从头按顺序播放」菜单，同时取消 Shift+点击切换；按钮保持原有常亮主题色样式的单按钮，专辑、歌手、歌单、「我喜欢」「本地」全部统一
- 新增 `pickPlayAllStartSong`：随机播放 / 随机热播 / 单曲循环时从当前列表随机选一首作为起点（随机 / 随机热播的队列顺序仍由播放模式自身处理）；顺序播放且当前正在播放的歌曲属于当前列表时从第一首开始；顺序播放但当前歌曲不在当前列表（或没有当前歌曲）时也随机选起点
- 新增 `PlayAllButton` 替换 `PlayAllSplitButton`，并同步更新各视图与测试

### 🎵 歌单入口整理
- 歌单主页面「新建歌单」移到标题与数量右侧的左侧操作区；移除顶部「导入 M3U」按钮，改在歌单卡片右键菜单提供「导入 M3U」
- 歌单详情移除「导出为 M3U」图标按钮及相关回调；重命名、删除保留
- 版本升级至 1.7.1.12

## v1.7.1.11 (2026-12-24)

> Windows 端歌词样式 2 不再使用圆体 / 站酷快乐体，改为与界面一致的基础系统无衬线字体；macOS 样式 2 保持不变。

### 🎤 Windows 歌词样式 2 字体修复
- 根因：歌词样式 2 的当前播放句 `.lyrics-fx-hero` 使用 `ui-rounded / SF Pro Rounded + JLocal Rounded CJK（站酷快乐体）`；macOS 有系统圆体与之搭配，Windows 缺少圆体时中文全部落到随包站酷快乐体，显示成不常见的卡通海报字形
- 新增 `html.platform-windows .lyrics-fx-hero` 覆盖：Windows 端样式 2 改用 `Segoe UI Variable Display / Segoe UI / Microsoft YaHei UI / Microsoft YaHei` 基础系统无衬线字体，字重、字号、描边回声、动画与布局全部保留；macOS 样式 2 的圆体字族未改动
- 版本升级至 1.7.1.11

## v1.7.1.10 (2026-12-24)

> 「播放全部」从顶栏右侧工具组移到页面左前方、紧接标题与数量；Windows 端主界面左侧页标题放大一档并减重，macOS 保持不变。

### ▶️ 顶栏「播放全部」左移
- `ViewHeader` 新增 `leadingActions` 插槽：紧跟在页面标题与数量之后，与左侧标题组成一组；右侧保留「正在播放」、刷新与搜索框
- 「我喜欢」与「本地」的 `PlayAllSplitButton` 改走 `leadingActions`，不再夹在「正在播放 / 刷新 / 搜索框」之间；专辑 / 歌单 / 歌手 / 历史 / 已隐藏等没有播放全部的主列表页面布局不变

### 🪟 Windows 主界面页标题增大减重
- Windows 端主界面左侧页标题（我喜欢 / 本地 / 专辑 / 歌手 / 歌单 / 播放历史 / 已隐藏 / 设置）由 26px / 700 调整为 30px / 500、字距略收紧，增大的同时降低微软雅黑粗体带来的过厚笔画
- 仅 `html.platform-windows .view-header-title` 生效，macOS 标题仍为 26px / 700；版本升级至 1.7.1.10

## v1.7.1.9 (2026-12-24)

> 专辑聚合不再因合作曲把一张专辑拆成多份；Windows / macOS 顶栏搜索框向右贴近窗口右侧，右边距与搜索框下边距一致。

### 💿 专辑聚合按主歌手归并合作曲
- 根因：曲库中不少合作曲的 `artist` 写成「主歌手/合作歌手」（如 `Justin Bieber/BEAM`、`G.E.M.邓紫棋/周兴哲`、`王以太; Cream D`），与同专辑独唱曲的 `Justin Bieber` 等写法不同；旧逻辑按完整专辑歌手串分组，导致同一张专辑被拆成多张同名专辑
- `albums.ts` 新增主歌手归属键：优先 `album_artist`（ALBUMARTIST），缺失时取曲目歌手的第一位歌手；同一张专辑的独唱与合作曲只要主歌手一致就归为同一张专辑
- 专辑展示歌手取组内出现次数最多的完整写法（并列时优先显式 `album_artist`、再优先参与者更少的独唱写法），例如合并后仍显示「Justin Bieber · N 首」；全部参与歌手（含合作歌手）继续保留在 `artists` / `artistKeys`，搜索与歌手筛选仍能命中
- 同名专辑的不同主歌手仍保持分开（如「周杰伦《叶惠美》」与「其他歌手《叶惠美》」）；`albumKeyOfSong` 同步使用主歌手键，正在播放定位、从歌曲跳转专辑与播放来源一致
- 新增 `albums.test.ts` 用例覆盖合作曲归并、大小写/符号写法、参与歌手筛选、同名不同主歌手不误合并、平票展示规则；全量 Vitest 92 文件 / 828 项通过

### 🔍 Windows / macOS 顶栏搜索框右边距
- Windows 主顶栏：搜索框高 40px，顶栏内容行底部留白 8px → 右边距由 24px 收紧为 8px；macOS 主顶栏高 72px、上下各 16px → 右边距由 24px 收紧为 16px；两端都满足「搜索框右边到窗口右边的距离 = 搜索框下边到顶栏底边的距离」
- 专辑 / 歌单详情顶栏搜索框（36px 高，居中于 40px 返回键行）下边距为 10px → 两端右边距统一为 10px；搜索框 pill 圆角样式保持不变
- 仅调整右边距，不改变搜索框尺寸、左侧标题 / 按钮以及顶栏高度；版本升级至 1.7.1.9

## v1.7.1.8 (2026-12-24)

> 正常歌词页当前播放行减重：只比上下歌词略大并轻微加粗，不再过粗；全屏歌词与 macOS 其他界面不变。

### 🎤 正常歌词页当前行强调减重
- 根因：正常歌词页当前行同时叠加 1.25 倍字号、`font-semibold`（600）与 `scale-110`，视觉放大到普通行的 1.375 倍，与上下歌词（默认 24px / 400）反差过大、观感偏粗
- 普通歌词当前行改为 `NORMAL_CURRENT_LINE_SCALE = 1.18`、`font-medium`（500）、`scale-105`：默认 24px 基准下当前行字号约 28px（视觉约 29px），只比上下行略大并轻微加粗；保留白色高亮与平滑缩放过渡
- 仅影响正常歌词页；全屏歌词（经典 / 样式 2–4）与 mini 歌词字重、倍率未改；新增 `LyricsView.test.tsx` 断言；版本升级至 1.7.1.8

## v1.7.1.7 (2026-12-24)

> Windows 端顶栏内容整体下移，空出右上角窗口控制按钮带；搜索框移到窗口按钮下方并贴近窗口右侧，macOS 顶栏不变。

### 🪟 Windows 顶栏下移与搜索框靠右
- Windows 正常列表页顶栏由 60px 调整为 92px：顶部 44px 留给右上角最小化 / 最大化还原 / 关闭按钮（4–36px），内容行从 44px 开始、底部留 8px；专辑 / 歌单详情顶栏与设置头部同步使用 44px / 8px 内边距
- 内容行已位于窗口按钮下方，`.window-controls-safe` 右侧避让由 132px 收紧为常规 24px；搜索框落在窗口控制按钮正下方，右缘贴近窗口右侧
- 仅 Windows 生效（`html.platform-windows` 作用域）：macOS 顶栏高度、内边距与搜索位置保持原样；版本升级至 1.7.1.7

## v1.7.1.6 (2026-12-24)

> Windows 端右上角窗口控制按钮整体向右上角移动，贴近标题栏角落；macOS 保持现状。

### 🪟 Windows 顶栏窗口按钮位置
- Windows 右上角的最小化 / 最大化还原 / 关闭按钮由 `right: 12px / top: 14px` 调整为 `right: 6px / top: 4px`，更贴近窗口右上角，符合 Windows 标题栏按钮靠角的直觉
- 按钮尺寸、间距、配色与悬停反馈不变；`window-controls-safe` 安全留白保持 132px，顶栏搜索框与操作按钮不会被遮挡
- macOS 交通灯与窗口布局完全不变；版本升级至 1.7.1.6

## v1.7.1.5 (2026-12-24)

> 修复 macOS 与 Windows 在正常界面和全屏歌词界面双击顶栏无法最大化 / 还原窗口的问题。

### 🖱️ 双击顶栏最大化与还原
- 原因：自定义窗口拖动钩子只处理按下拖动，没有把顶栏空白处的双击接到窗口最大化 / 还原；macOS 非原生全屏下第二下按下还会被当作拖动起点
- 双击顶栏空白区域（正常界面顶栏、侧栏顶部、全屏歌词 / 歌词界面顶部）时，第二下按下记录坐标，抬起且未明显移动则调用窗口 `toggleMaximize()`，在最大化尺寸与原始尺寸之间切换；不触发原生全屏
- 交互按钮（搜索框、窗口控制按钮、顶栏按钮等）、可滚动列表区域、mini 窗口不参与顶栏双击最大化；macOS 原生全屏仍由双击顶栏退出全屏逻辑接管
- 版本升级至 1.7.1.5；仅构建并安装 macOS app 本体，Windows 待用户明确指令后再同步构建

## v1.7.1.4 (2026-12-24)

> 统一 Windows 歌词样式 2 的字体表现，并修复 Windows 底栏左下角专辑封面悬停放大时中途发虚的问题。

### 🔤 歌词样式 2 字体统一
- 原因：macOS 上样式 2 当前歌词实际由系统苹方渲染，Windows 上则加载了随包得意黑（Smiley Sans），两端字体不一致，且得意黑斜体字形在 Windows 上字面偏挤、观感异常
- 样式 2 当前歌词改用与界面一致的系统无衬线展示字族：macOS 落 SF Pro + 苹方，Windows 落 Segoe UI + 微软雅黑；仍保留逐句微倾角与自适应字号，macOS 观感不变

### 🖼️ Windows 底栏封面悬停放大清晰度
- 原因：Windows WebView2 在执行 `transform: scale()` 过渡时，会先把 48px 的合成层贴图直接放大，动画结束后再按目标尺寸重新栅格化，低缩放比的 Windows 屏幕上半途会明显发虚、结束后才恢复清晰
- Windows 下底栏左下角封面改为过渡宽高与圆角（48 → 53.76px，等同 1.12 倍），每帧按新尺寸重采样封面，悬停 / 按下反馈幅度不变且全程清晰；macOS 保持原有 transform 缩放
- 版本升级至 1.7.1.4；仅构建并安装 macOS app 本体，Windows 待用户明确指令后再同步构建

## v1.7.1.3 (2026-12-24)

> Windows 安装包改用软件 logo，托盘右键菜单整体显示在任务栏上方；本轮不向 Windows 同步，先在 macOS 继续开发。

### 🪟 Windows 安装包与托盘菜单
- `tauri.conf.json` 的 `bundle.windows.nsis.installerIcon` 指向 `icons/icon.ico`，`Setup.exe` 安装包文件图标由 NSIS 默认图标改为 JlocalMusic 软件 logo
- Windows 托盘右键菜单改为自定义定位：关闭 tray-icon 默认的右键弹菜单，在右键抬起时用原生 `TrackPopupMenu` 以光标所在显示器工作区底边（任务栏上沿）作为菜单底边，菜单整体显示在任务栏上方，「退出 JlocalMusic」不再被任务栏遮挡
- 菜单命令继续复用同一份 `Menu` 与 `on_menu_event` 事件链；左键菜单与 macOS 托盘行为不变
- 版本升级至 1.7.1.3；本轮仅构建并安装 macOS app 本体，Windows 待用户明确指令后再同步构建

## v1.7.1.2 (2026-12-24)

> 修复 Windows mini 右键弹窗被系统额外套一圈外框的问题。

### 🪟 去掉弹窗系统外框
- 原因：Windows 上无边框窗口设置 `shadow: true` 会被系统额外画一圈 1px 白边 + 圆角外框，叠在自绘圆角面板外看起来像「套了一圈」
- 弹窗创建改为 `shadow: false`，只保留透明窗口内 `.mini-popup-panel` 自绘的 16px 圆角、描边与外投影
- 透明阴影边距 `MINI_POPUP_SHADOW_PAD` 由 8px 增至 24px，外投影不再被窗口边界裁出硬边
- Windows 重新构建并安装 1.7.1.2；本次仅 Windows 弹窗行为变更

## v1.7.1.1 (2026-12-24)

> Windows mini 右键菜单与「加入歌单」面板视觉 / 交互统一为主界面右键菜单风格，去掉滚动条并一次性完整展开，返回主界面改用放大符号。

### 🪟 Windows mini 右键菜单统一
- 右键弹窗改为透明小窗 + 16px 圆角浮层面板（带外投影），沿用主界面右键菜单的 `var(--surface-2)` / `var(--hairline)` / 主题色表面色
- 菜单宽度、行高、字号、图标尺寸与主界面 `SongContextMenu` 对齐（208px 面板 / 36px 行高 / 15px 图标）
- 「加入歌单…」面板复用主界面 `PlaylistPickerPopover` + `AddToPlaylistPanel` 样式（280px 面板、标题 + 关闭、36px 封面行、底部「新建歌单 / 取消」、新建表单）
- 去掉歌单面板内部固定高度与滚动条，窗口按内容高度展开并夹在屏幕工作区内，右键后一次性完整显示；超出屏幕时保留无滚动条滚轮滚动
- 弹窗打开即预取歌单与「我喜欢」数量，点击「加入歌单…」无需等待加载

### ➡️ 返回主界面图标
- mini 右键菜单「返回主界面」左侧由左箭头改为放大 / 全屏符号（`Maximize2`），点击后放大回正常主界面；主界面 mini 兜底菜单同步替换

## v1.7.1 (2026-12-24)

> 1.7.1 收口版本：修复 macOS 台前调度收起窗口后列表仍响应鼠标的问题，并完成后续性能优化的前期调研（不改变界面功能与显示）。

### 🖥️ 台前调度合成 hover 修复
- `hover_probe.rs` 在非激活窗口合成 hover 前，新增 WindowServer 窗口几何校验：通过 CoreGraphics 读取窗口真实宽高与在屏状态，与 AppKit `NSWindow.frame` 不一致时（台前调度侧边缩略图、离屏窗口）直接发送 `inside=false`，不再按旧 frame 换算光标坐标
- 前端 `useCursorProbe` 收到 `inside=false` 后清空 `.js-hover` 与合成事件，歌曲列表 / 播放队列的悬停高亮不再被已收回的窗口误触发
- 新增 `hover_probe` 几何匹配单元测试（正常可见窗口 / 台前调度缩略图 / 离屏窗口）
- macOS 依赖补充 `core-foundation` 与 `core-graphics` 用于读取 WindowServer 窗口信息

### 🎨 主题设置布局精简
- 去掉「平面 / 渐变 / 模糊」分组小标题（左上角类似小标签栏的说明文字），所有可见主题合并到同一个两列网格中，四个默认选项排列更紧凑
- 每个主题卡片内部的选项名称（如「渐变 1（调试中）」「模糊 1（调试中）」）保持不变

### 🎞️ 二级封面栏滚动条稳定
- 条目不足一屏、静止时本来没有滚动条的专辑 / 歌手 / 歌单栏，悬停放大封面时不再临时挤出滚动条，避免整列封面向左被挤、中轴偏移或操作时漂移
- 滚动条隐藏只作用于「静止状态未占满视口」的列表，`overflow-y-auto` 保留，悬停放大后仍可正常用滚轮 / 触控板上下滚动；条目超出视口时照常显示细滚动条

### 📈 性能优化前期准备
- 新增 `docs/PERFORMANCE_RESEARCH_1.7.1.md`：审计主界面 GPU 合成、React 更新粒度、封面 IPC 与 Rust 后端结构，列出 Rust 化候选、前端结构优化优先级、风险与回滚方案；本阶段不测量具体资源占用
- 保存回滚基线：本地提交 `82a56a5` 与 tag `backup-v1.7.0.3`
- 版本升级至 1.7.1；仅构建并安装双端 app 本体，不生成安装包


## v1.7.0.3 (2026-12-24)

> 修复 macOS 台前调度把 mini 窗口收到侧边缩略图后，仍会识别鼠标 hover 的问题。

### 🖥️ 台前调度失焦 hover 保护
- mini 在 macOS 窗口失焦 / 隐藏（包括台前调度收回、切到其他应用）时进入 hover 暂停状态：悬停浮层、暂停 / 返回键就近模糊、进度线高亮、缩放热区与 Tooltip 全部停止响应
- 暂停状态通过 `data-mini-hover-paused` 同时在 JS 指针处理与 CSS 层生效；窗口重新获得焦点后恢复，需重新移动鼠标才会触发，避免侧边缩略图里误触隐藏按钮
- 新增 `MiniPlayerView.macos.test.tsx` 覆盖失焦暂停 / 聚焦恢复与失焦后不触发悬停提示
- 版本升级至 1.7.0.3；仅构建并安装 macOS app 本体，不生成安装包


## v1.7.0.2 (2026-12-24)

> 优化 mini 暂停 / 返回按钮的玻璃边缘与模糊质感，并让二级封面栏的 Dock 放大过渡更柔和。

### 🧊 mini 控制按钮玻璃边缘
- 暂停键与右上角返回键去掉均匀白色描边，改为方向性内描边（顶部最亮、左侧次之、右下次之）与柔和内阴影，并加深外投影，更接近桌面小组件的液态玻璃边缘
- 预模糊参数调整为 `blur(14px) saturate(1.7) brightness(1.02) contrast(1.06)`，蒙版边缘收紧，减少按钮圆角处的虚边
- 按钮底色改为轻微压暗，让受光边缘与预模糊底色对比更清晰

### 🎞️ 二级封面栏 Dock 过渡
- 悬停放大最大尺寸由 120px 调整为 110px，影响半径由 96px 放宽到 150px，鼠标所在项两侧的相邻封面同步明显放大，缩小中心项与两侧的尺寸落差
- 缩放 / 推开插值时间常数由 50ms 放缓到 60ms，跨条目过渡更平滑


## v1.7.0.1 (2026-12-24)

> 修复 Windows mini 右键菜单 / 歌单浮层被裁切、二级封面栏悬停放大模糊（Mac 与 Windows），以及 Mac mini 按钮缺少毛玻璃模糊的反馈。

### 🪟 Windows mini 自定义弹出菜单
- Windows mini 右键不再使用偏小的系统原生菜单，改为独立无边框小窗口承载与主界面一致的自定义菜单（更大行高 / 图标 / 字体），固定在鼠标屏幕位置并自动避开屏幕边缘
- 「加入歌单」在同一弹窗内切换为 328px 宽的完整歌单面板：列出「我喜欢」与全部歌单（可滚动）、支持新建歌单并添加；选择后通过事件回传主窗口执行并同步状态
- 新增 `mini-popup` 窗口能力与 `src/utils/miniPopup.ts` / `MiniPopupView.tsx` / `miniPopupProtocol.ts`；弹窗失焦、Esc 或完成操作即关闭

### 🖼️ 二级封面栏清晰度
- 专辑 / 歌手 / 歌单左侧封面栏悬停放大改为按实际显示尺寸布局绘制（不再用 CSS transform 放大 52px 图层），并使用 512px 封面源，修复 Mac 与 Windows 在滚动 / 悬停放大时的发虚
- 播放标记不再需要反向缩放，直接跟随封面视觉尺寸保持固定像素大小

### 🧊 Mac mini 毛玻璃
- `miniControlBlur` 实测 Canvas filter 是否生效；macOS WKWebView 不支持时改用 96px 采样 + 可分离高斯模糊 + saturate / brightness / contrast 调色再平滑放大到 360px，让暂停 / 返回按钮具备与 Windows 相近的玻璃模糊质感

### 📦 版本
- 版本升级至 1.7.0.1；仅构建并安装 app 本体，不生成安装包


## v1.7.0 (2026-12-24)

> 切换到 1.7 性能优化基线：下一阶段重点处理主界面 GPU 占用（喜欢 / 歌曲列表页约 40%–70%）与渲染开销；本版仅更新版本框架、轻量更新 Agent / 功能提示词，不改性能实现。

### 🚀 1.7 性能基线
- 版本号切换为 1.7.0，后续新功能与性能优化都归入 1.7 系列
- 1.6.1.20 及之前的 1.6 版本继续作为 Windows 端已验证的稳定基线
- 新增 `npm run tauri:build:win-fast`（`scripts/windows-fast-build.ps1`）Windows 快速验证构建：不改正式 release 配置，通过环境变量关闭 LTO、开启增量；实测热构建约 102 秒

### 📝 Agent / 功能提示词轻量更新
- 设置「介绍」页：歌单说明补充按住卡片拖动排序，歌词说明改为普通歌词页 + 四套全屏歌词样式，AI 控制补充正在播放歌曲的喜欢 / 隐藏 / 加入已有歌单
- 「了解软件功能」提示词：补充新用户默认外观设置、平面主题隐藏开关、歌单拖动排序与 Agent 当前歌曲操作边界
- Agent Skill：新增简短的「软件功能速览」说明，明确 1.7 性能基线版本与白名单边界

### 📦 版本
- 版本升级至 1.7.0；本轮仅切换仓库版本基线，不重新安装 macOS 应用，不生成安装包


## v1.6.1.20 (2026-12-24)

> 歌单卡片去掉六点拖动按钮；修复封面与文字间距被撑大的问题。

### 🎨 歌单
- 移除歌单卡片上的六点拖动按钮（`GripVertical`）；按住卡片任意位置仍可拖动排序，拖动时顶部仍显示「拖动调整位置」
- 修复间隔过大的根因：`.m3-state` 的 `position: relative` 覆盖了按钮的 `absolute`，导致隐藏的 32px 按钮占据封面下方的文档流，把标题与「N 首」整体下推；删除按钮后封面与标题恢复 10px 间距

### 📦 版本
- 版本升级至 1.6.1.20；仅重建安装 macOS app，未生成 DMG；Windows 暂缓


## v1.6.1.19 (2026-12-24)

> mini 播放键 / 返回键玻璃去掉发白的左上高光与按钮外模糊光晕；歌曲管理两段提示词列入长线维护项。

### 🧊 mini 玻璃
- `MiniGlassHighlights` 去掉左上角集中白色高光与顶部径向白斑，改为低透明度均匀玻璃色（10% → 3.5% → 7.5%）+ 细边缘内描边，按钮底色与边框同步收淡，让预模糊的封面颜色自然透出
- 暂停 / 返回按钮预模糊蒙版由外扩约 8px 收紧为贴合按钮圆角（半径 22px / 14px），消除按钮外一圈模糊光晕
- 预模糊参数微调为 `blur(11px) saturate(1.62) brightness(1.04) contrast(1.03)`，更接近真实 `backdrop-filter` 的通透感

### 📝 长线维护记录
- `src/config/libraryPrompts.ts` 顶部与 `docs/PROJECT.md`「已知待办项」新增维护约定：歌曲管理「修复曲库」「了解软件功能」两段提示词与 Agent Skill 一样随功能、默认设置、支持格式、目录与修复流程变化定期统一校对，不要求每个小版本更新

### 📦 版本
- 版本升级至 1.6.1.19；仅重建安装 macOS app，未生成 DMG；Windows 暂缓


## v1.6.1.18 (2026-12-24)

> 新用户默认设置调整（渐变 1 / Logo 跟随主题开 / 关闭到托盘默认开）；设置新增「歌曲管理 → 初次使用」常驻复制栏（修复曲库 + 了解软件功能两段提示词）；启动分步预热 mini 与歌词并补强 mini 玻璃高光；修复歌单「N 首」与下一行封面重叠。

### ⚙️ 默认设置
- 首次使用默认主题改为「渐变 1」（原「模糊 1」）；液态玻璃仍默认关闭；主题色默认第 1 个「随专辑」；界面缩放默认 1.0×
- 「Logo 跟随主题变色」默认开启；「关闭窗口时缩小到托盘」在未保存设置时默认开启（显式关过的用户保持关闭）；开发者模式保持默认关闭
- 开发者模式内新增「隐藏功能开关」：平面 1 / 平面 2 主题各一个独立小开关（默认关闭），只开开发者模式不会显示平面主题；关闭对应开关或关闭开发者模式时若正在使用该平面主题则回退「渐变 1」

### 🎵 歌曲管理 · 初次使用
- 设置 → 通用 → 音乐文件夹下方新增「歌曲管理」卡片，内含常驻「初次使用」栏（新老用户始终可见）
- 提供两段可复制提示词：①「修复曲库」交给能执行任务的 AI，修复缺失歌词、专辑封面、歌手头像与异常格式；②「了解软件功能」交给普通 AI，按功能与限制清单回答软件能力问题

### ⚡ 预加载与 mini 玻璃
- 启动后低优先级分步预热：先加载 mini / 歌词界面 chunk，再预取当前歌曲歌词（底栏 hook 与歌词页共享原文缓存，命中缓存时首次打开不再显示「加载歌词中...」），最后间隔串行预热其他视图与弹层
- mini 封面就绪后立即烘焙暂停 / 返回按钮预模糊底图（不等 48ms），新增玻璃高光渐变、顶部镜面反射与内描边，鼠标靠近前素材已就绪

### 🎨 界面修复
- 虚拟封面网格文字区高度 68 → 76px，窄窗口 2 列歌单页的「N 首」字符下沿不再被下一行封面圆角压住

### 📦 版本
- 版本升级至 1.6.1.18；仅重建安装 macOS app，未生成 DMG；Windows 暂缓


## v1.6.1.17 (2026-12-24)

> Agent 开放「正在播放的单首歌曲」喜欢 / 取消喜欢、隐藏 / 恢复、加入已有歌单；歌单排序改成手机 App 式拿起卡片拖动，实时让位并提示「拖动调整位置」。

### 🤖 Agent
- 新增白名单命令 `current like` / `current unlike` / `current hide` / `current unhide` / `current add <歌单ID或名称>`（协议命令 `current_like` / `current_unlike` / `current_hide` / `current_unhide` / `current_add_to_playlist`），只作用于当前正在播放的单首歌曲
- 喜欢 / 取消喜欢与隐藏 / 恢复复用曲库 store 的乐观更新与失败回滚，重复调用幂等；喜欢或加入歌单时隐藏歌曲会自动恢复显示
- 加入歌单支持歌单 ID 或名称，已存在时不重复添加；「我喜欢」要求改用 `current like`
- 边界进一步收紧：仍禁止删除歌单、删除 / 移动 / 重命名本地歌曲文件、移出歌单、批量改状态及任何本地文件读写；Skill 文本、设置页预览与 Rust / CLI / 前端测试同步更新

### 🎨 界面 / 交互
- 歌单拖动开始时把卡片「拿起来」：Portal 悬浮预览卡跟随指针（直接改 transform，不触发 React 重渲染），带轻微放大、倾斜与投影
- 源卡片位置显示虚线占位框；其余卡片按预览顺序用 240ms `transform` 平滑让位，跨行同样适用
- 拖动时在歌单网格顶部显示「拖动调整位置」提示 pill；靠近上下边缘用 rAF 持续自动滚动并实时重算目标槽位
- 拖动过程中按 Esc 取消；松手或取消后继续吞掉补发 click，避免误打开歌单详情

### 📦 版本
- 版本升级至 1.6.1.17；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.16 (2026-12-24)

> 歌单网格支持按住卡片任意位置拖动排序，右键菜单新增前移 / 后移一位；拖动时边缘自动滚动，松手不误触打开歌单。

### 🎨 界面 / 交互
- 歌单页整张卡片都可按住拖动排序（不再只限左上角小把手），移动超过 6px 才进入拖动，单击仍正常打开歌单；拖动中卡片轻微缩小变淡、目标卡片描边提示，松手后的补发 click 会被吞掉
- 拖动靠近歌单网格上下边缘时自动滚动，歌单较多时也能拖到视口外
- 歌单右键菜单新增「前移一位 / 后移一位」，首尾位置自动禁用；搜索过滤期间保留拖动 / 移动禁用，避免顺序歧义
- 重命名 / 删除按钮不触发拖动；窗口失焦时自动清理拖动状态

### 📦 版本
- 版本升级至 1.6.1.16；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.15 (2026-12-24)

> macOS 收起侧栏 Logo 顶部间距与左右留白对齐；优化侧栏收起 / 展开动画，去掉导航图标跳位并改用合成层缩放 Logo、延迟淡入文字、淡入淡出交通灯胶囊。

### 🎨 界面 / 交互
- macOS 收起态侧栏 Logo 上移 6px：交通灯胶囊下边线到 Logo 顶部为 14px，与 68px 窄栏左右各 14px 的留白一致；展开态不变
- 侧栏收起 / 展开动画：导航项去掉 `justify-center` / `gap` 切换，始终左对齐图标，仅过渡宽度、高度、外边距与左右内边距，图标不再在切换瞬间横向跳位
- Logo 收起 / 展开改为固定 48px 盒子 + `transform: scale(0.8333)`，不再逐帧修改宽高与圆角触发排版
- 侧栏文字收起时 150ms 快速淡出，展开时延迟 100ms 再 200ms 淡入，避免文字在窄栏裁剪阶段闪现
- macOS 交通灯胶囊在主界面保持挂载，收起 / 展开用 200ms opacity 过渡，不再瞬间出现或消失

### 📦 版本
- 版本升级至 1.6.1.15；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.14 (2026-12-24)

> mini 悬浮按钮预模糊改为按按钮就近独立触发；mini ↔ 主界面加入带回弹的非线性过渡；切换专辑 / 歌手二级菜单行高平滑让位、封面异步解码，减轻选中切换顿挫；Agent 补齐 mini 正在播放列表控制。

### 🎨 界面 / 交互
- mini 底部按钮毛玻璃重做：暂停与右上返回按钮各自在指针靠近时才显示对应预模糊区（10px 模糊 + 饱和/提亮），200ms opacity 过渡；不再整框悬停就同时糊两块，按钮补上玻璃描边、内高光与柔和阴影
- mini ↔ 正常模式非线性动画：进 mini 时封面层以 `scale(0.86) → 1` + 淡入 380ms 带回弹落位；退出时缩放至 0.92 淡出 140ms；返回主界面时以 12px 上移 + 淡入 340ms 非线性归位，换层时长同步为 140ms
- mini 歌词 / 正在播放列表面板切换与 mini 按钮模糊使用独立预计算层，不引入运行时 `backdrop-filter`

### ⚡ 性能
- 二级菜单选中项切换：条目容器 top / height 增加 200ms 缓动过渡，选中项变大时下方条目平滑让位，不再硬跳 20px
- 专辑详情 / 歌手详情 / 歌单封面增加 `decoding="async"`，512px 封面未就绪时先用二级菜单已缓存的 200px 封面兜底，避免主线程同步解码和切图空拍；二级菜单 `renderCover` 引用稳定化，配合 memo 封面组件跳过未变化条目的重渲染

### 🤖 Agent
- 新增 `jlocal-cli mini queue on | off | toggle`（协议命令 `mini_queue_open` / `mini_queue_close` / `mini_queue_toggle`），用于打开 / 关闭 / 切换 mini 正在播放列表；`on` 未进入 mini 时会先进入 mini
- `status` 的 `ui` 增加 `mini_queue_open`；打开 mini 正在播放列表会自动收起 mini 歌词，打开 mini 歌词也会收起列表（两者互斥）
- Agent Skill 文案、`jlocal-cli` 帮助与前后端白名单、单测同步更新

### 📦 版本
- 版本升级至 1.6.1.14；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.13 (2026-12-24)

> macOS 左上角交通灯圆角块再缩小并居中对齐，改为左上 / 右下圆角与右上 / 左下直角；二级菜单名称文字独立合成消除悬停顿挫，推开布局改为连续累积间距。

### 🎨 界面
- macOS 左上角交通灯遮罩调整为 88×32px，左上与右下 16px 圆角，右上与左下保持直角（`rounded-tr-none` / `rounded-bl-none`），三个按钮在块内居中对齐；仅在侧栏收起时显示，侧栏展开时不再包住左上角

### ⚡ 性能 / 交互
- 二级菜单条目、封面与名称文字分别使用 `translate3d` + `will-change: transform` 独立 GPU 合成层，避免逐帧位移时反复重栅格化文字导致顿挫
- 推开布局改为累积额外间距并按指针位置连续补偿，取消离散锚点切换；移除布局属性过渡，所有位移动画只走 transform

### 📦 版本
- 版本升级至 1.6.1.13；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.12 (2026-12-24)

> 左上角交通灯遮罩缩小为贴合窗口左上角的 88×32px 圆角块并居中对齐三个按钮；修复二级菜单悬停 / 滚动时的跳变与卡顿，名称文字单独合成避免逐帧重栅格化。

### 🎨 界面
- macOS 左上角交通灯遮罩改为贴合窗口左上角的 88×32px 圆角块（左上 16px 圆角对齐窗口圆角，其余圆角 12px），继续使用不透明侧栏底色遮住侧栏分割线，全屏自动隐藏

### ⚡ 性能 / 交互
- 修复二级菜单内联回调 ref 在每次重渲染时把 `--rail-scale` / `--rail-shift-y` 清零的问题：滚动刷新虚拟列表范围时不再重置缩放和位移，消除滚动 / 悬停时的跳动和断层
- 悬停放大改为时间常数插值（60Hz / 120Hz 手感一致），距离计算改用封面真实中心，放大波与鼠标位置对齐
- 每帧按当前 `scrollTop` 与指针 `clientY` 实时计算内容坐标，滚动与放大在同一帧同步；虚拟列表只在可见范围跨过条目边界时更新 React state，不再逐帧重渲染
- 推开布局改为累积额外间距 + 按指针位置连续整体补偿，指针跨过不同封面时不再切换离散锚点，消除整组上下跳变
- 边缘整组平移按指针到视口上下边缘的距离连续计算；封面与名称（含条目整体位移）改为独立 GPU 合成层（`translate3d` + `will-change: transform`），避免逐帧位移时反复重栅格化文字造成顿挫

### 📦 版本
- 版本升级至 1.6.1.12；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.11 (2026-12-24)

> macOS 左上角交通灯用不透明圆角矩形对称包住并遮住侧栏分割线；二级菜单选中项略大并加边缘描边，鼠标悬停 Dock 式放大到 120px。

### 🎨 界面
- macOS 左上角增加不透明圆角矩形（`data-mac-traffic-pill`，74×28px、圆角 10px，背景与侧栏一致并遮住侧栏边线）把原生三个交通灯按钮对称包住，全屏时自动隐藏；二级菜单悬停放大时不再弹出原生文字提示遮挡封面
- 歌手 / 专辑 / 歌单二级菜单：未选中封面 52px、行高 86px；选中项仅放大到 68px 并在封面边缘加 2px 主色描边，行高 106px
- 鼠标悬停时封面按 Dock 式平滑放大到 120px：名称保持原字号并跟随下移，相邻条目按所需最小间距依次推开（上下紧挨、不叠放），整组在视口边缘统一平移防裁切；滚动列表时按指针位置实时重算放大区域，滚轮滚动中放大波仍跟随指针、不会停在旧条目上
- 专辑 / 歌单封面圆角改为 22% 比例圆角，歌手保持圆形；正在播放标记随封面大小缩放

### 📦 版本
- 版本升级至 1.6.1.11；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.10 (2026-12-24)

> 二级菜单封面放大、留白收紧并去掉条目外框；macOS 收起侧栏在所有界面统一为整高连通表面，左上角不再被分割。

### 🎨 界面
- 歌手 / 专辑 / 歌单二级菜单加宽到 184px，专辑 / 歌单改为 80px 圆角方图、歌手改为 80px 圆形头像，改用 512px 封面档保证 Retina 清晰
- 条目高度收紧到 128px、上下内边距 8px；去掉选中 / 悬停的外部圆角底框与封面选中描边，只保留封面与名称，选中项放大到 1.16、悬停最高 1.26
- macOS 收起侧栏不再保留顶部 40px 透明交通灯切口与圆角上边线，所有界面统一整高侧栏表面 + 连续右边框，窗口左上角与侧栏连成一体

### 📦 版本
- 版本升级至 1.6.1.10；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.9 (2026-12-24)

> mini 悬停按钮恢复毛玻璃但改为后台预计算模糊，消除首次悬停闪黑灰；mini ↔ 正常界面、主界面 ↔ 歌词与各视图切换去掉整页 transform / scale 并缩短过渡；macOS 歌词界面收起侧栏左上角改为无缝整高表面。

### ⚡ 性能优化
- mini 暂停与右上角返回按钮的毛玻璃改为后台预计算的模糊封面（`src/utils/miniControlBlur.ts`）按按钮圆形蒙版叠加，hover 只做 opacity 过渡，不再在首次悬停时触发 `backdrop-filter` 导致先黑后灰
- 视图切换 `.view-enter` 从 460ms `translate+scale` 改为 180ms 纯 opacity 淡入；`.view-shell-pending` 去掉 scale，避免 WebKit 对包含大量文字、封面与玻璃层的整页逐帧重栅格化 / 重算模糊
- mini ↔ 正常界面过渡改为纯 opacity：正常界面退场 120ms、mini 入场 160ms、mini 退场 120ms、正常界面入场 160ms；退出 mini 时正常界面在窗口恢复阶段先以 hidden 预热挂载，窗口约束恢复与位置恢复并行，并等两帧视口稳定后淡入，减少空白与卡顿
- 沉浸歌词及样式 2–4 入场 / 退场去掉整页 scale，仅保留 opacity（180ms / 140ms）；普通歌词关闭与退出沉浸缩至 150ms / 140ms

### 🪟 macOS
- 歌词界面收起侧栏取消顶部 40px 透明切口与 12px 圆角上边线，改为整高侧栏表面 + 连续右边框，窗口左上角不再被分割（其他界面保留原圆角分隔）

### 📦 版本
- 版本升级至 1.6.1.9（合并 1.6.1.8 功能与本轮优化）；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.8 (2026-12-24)

> 搜索不再保留历史并修复历史浮层卡住；「正在播放」提示来源/模式并支持右键跳回来源定位；详情页二级菜单标记正在播放实体、左键切回并框住当前歌曲；二级菜单名称改回封面下方并强化选中放大。

### ✨ 新功能 / 优化
- 「正在播放」按钮悬停显示 `正在播放 <来源>（<播放模式>）`（如「正在播放 歌单 歌单2（随机播放）」），停留 700ms 后追加第二行「右键跳转」
- 右键「正在播放」跳回发起播放的来源界面并定位/高亮当前歌曲：支持我喜欢、本地、播放历史、已隐藏、歌手、专辑、歌单；歌单与实体详情跳转会等待曲目加载后定位
- 歌手 / 专辑 / 歌单详情页二级菜单为当前播放歌曲所属实体添加小标记；左键「正在播放」若当前歌曲属于二级菜单里的另一实体，会先切换选中实体再框住当前歌曲
- 二级菜单改回竖向布局（封面在上、名称在下），未选中项缩至 0.92、选中项放大至 1.16，保留 Dock 式悬停放大与搜索过滤

### 🐛 修复
- 移除各视图搜索框聚焦时的「最近搜索」浮层，修复为空搜索时浮层遮挡并卡住的问题；全局搜索同样不再展示和写入历史，启动时清理旧版 localStorage 残留

### 📦 版本
- 版本升级至 1.6.1.8；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.7 (2026-12-24)

> 二级菜单横向宽版 + Dock 式悬停放大、搜索可定位二级菜单实体、歌单网格拖动排序；mini 悬停按钮去模糊防闪烁并进一步优化模式切换流畅度。

### ✨ 新功能 / 优化
- 二级菜单改为 240px 宽横向条目（封面在左、名称在右），选中项放大高亮；鼠标上下移动时按距离做 Dock 式平滑放大（rAF 逐帧插值）
- 歌手 / 专辑 / 歌单详情页的搜索框同时过滤左侧二级菜单，支持中文 / 拼音 / 首字母，可直接搜到其他歌手、专辑或歌单并切换
- 歌单网格（非二级菜单状态）悬停左上角把手可拖动卡片调整相对位置，顺序持久化到数据库（新增 `playlists.sort_order` 迁移与 `reorder_playlists` 命令）

### 🐛 修复 / 性能
- mini 悬停浮层按钮、歌曲播放按钮与完整歌名提示去掉 `backdrop-blur`，改用纯半透明底色，消除首次悬停先黑后灰的模糊计算闪烁
- mini 进入 / 离开与返回正常界面的整页 `scale` 动画改为透明度 + 短位移，避免 WebKit 逐帧重栅格化文字与封面造成卡顿

### 📦 版本
- 版本升级至 1.6.1.7；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.6 (2026-12-23)

> 二级菜单第一步：歌手 / 专辑 / 歌单详情页左侧新增竖向封面栏；修复 1.6.1.5 清理 will-change 后 mini ↔ 正常模式切换掉帧。

### ✨ 新功能
- 歌手、专辑、歌单详情页左侧新增二级菜单：竖向专辑图 / 头像 / 歌单封面列表，可上下滚动，点击即切换右侧详情
- 二级菜单固定行高虚拟滚动，仅挂载视口附近条目并加载 112px 小图；不受列表搜索词影响，专辑菜单保留按歌手筛选上下文

### 🐛 修复
- mini 模式进入 / 返回正常界面重新拥有临时合成层：恢复 `.mode-fade-out`、`.mini-mode-leave` 的 `will-change`，并为 `.mode-enter-normal` 动画期间临时提升合成层（动画结束即释放）
- 窗口失焦暂停动画改为只针对常驻无限循环装饰动画（`.eq-bar`、歌词 / 液态玻璃等）；修复失焦状态下切换视图时入场动画被暂停导致主内容空白，同时不再影响 `.mode-fade-out` / `.mini-mode-leave` / `.mode-enter-normal` / `.mini-mode-enter`

### 📦 版本
- 版本升级至 1.6.1.6；仅重建安装 macOS app，未生成 DMG；Windows 暂缓
- P2 剩余项（`cover://` 协议、Rust 主进程解码归因）仅记录，后续处理

## v1.6.1.5 (2026-12-23)

> CPU / GPU 优化 P0–P1：移除前端 60fps 进度 rAF 循环，进度条改 ref + transform 直接更新；窗口失焦/隐藏时暂停装饰动画并撤掉大面毛玻璃；清理常驻 will-change 与设置卡片多余 backdrop-filter；主背景封面统一由 coverStore 提供。

### ⚡ 性能优化
- P0：`playerStore` 移除 60fps `requestAnimationFrame` 进度循环与每 100ms store 通知，播放进度改由后端 250ms `playback_progress` 事件直接驱动；播放历史累计按事件位置同步
- P0：`ProgressBar` 改为 ref 直接更新 `transform: scaleX()`、滑块位置、时间文字与 aria 数值，不再因进度触发 React 重渲染；底栏内部不加 CSS 过渡，按 250ms 事件直接刷新，避免 WebKit 在 backdrop-filter 内逐帧主线程重算
- P1：窗口失焦 / 隐藏时在 `<html>` 标记 `data-window-inactive`，暂停全部 CSS 装饰动画并撤掉主界面 / 歌词大面毛玻璃，回到前台自动恢复
- P1：清理 `index.css` 全部常驻 `will-change` 与侧栏文字 `will-change-transform`；移除设置卡片逐卡 `backdrop-filter`
- P2（部分）：`coverStore` 统一持有 512px 高清封面，`MainBackground` 直接读取，去掉重复的 `useRetainedSongCover` 订阅链

### 📦 版本
- 版本升级至 1.6.1.5；仅重建安装 macOS app，未生成 DMG；Windows 暂缓
- 尚未实施：`cover://` 自定义协议、Rust 播放解码增量归因

## v1.6.1.4 (2026-12-23)

> 歌词样式 3 去掉当前句文字的扫光 / 闪字特效，改为静态纯白字面。

### 🎨 歌词
- 移除样式 3 当前播放行的文字高光层（`.lyrics-fx-sheen`）与渐变扫光动画，只保留纯白文字、静态柔光和偏移回声
- 同步清理相关样式规则、暂停 / 减少动态效果选择器与测试断言

### 📦 版本
- 版本升级至 1.6.1.4；仅重建安装 macOS app，未生成 DMG；Windows 暂缓

## v1.6.1.3 (2026-12-23)

> 036 性能优化第一批（Logo 缓存、预模糊背景、取色降采样、封面通知合批、系统降透明降载、扫描并发与缩略图内存缓存），并修复搜索框放大镜被毛玻璃模糊的问题。

### ⚡ 性能优化（036）
- 主题色 Logo 改用 256px 源图并限制 LRU 8 色；favicon 独立为 64px
- 主界面「模糊」背景改为预烘焙 192×108 小图，去掉全屏 CSS filter 与滤镜过渡（不支持时自动回退）
- 封面主色提取先缩到 64×64；批量封面缓存写入合并为单次微任务通知
- macOS / Windows 系统开启「降低透明度」时自动命中低性能降载
- 扫描元数据线程数上限 6；Rust 缩略图增加 24MB 进程内缓存

### 🔍 界面修复
- 搜索框毛玻璃移到外层容器，放大镜图标不再被 `backdrop-filter` 模糊

### 📦 版本
- 版本升级至 1.6.1.3；仅重建安装 macOS app，未生成 DMG；Windows 暂缓


## v1.6.1.2 (2026-12-23)

> macOS 收起侧栏顶部右上角同步改为 12px 圆角，右侧竖线从圆角切点开始衔接。

### 🪟 macOS
- 收起侧栏顶部左上、右上两个角统一为 12px 圆角；右侧竖线下移到 52px 处起始，与圆角曲线自然衔接

### 📦 版本
- 版本升级至 1.6.1.2；仅重建安装 macOS app，未生成 DMG；Windows 暂缓


## v1.6.1.1 (2026-12-23)

> macOS 收起侧栏顶部边界圆角；补充 1.6 性能优化清单的实测基线与玻璃图层观察（性能改动留待 036）。

### 🪟 macOS
- 收起侧栏主体顶部左上角改为 12px 圆角，顶部发丝线并入主体边框并沿圆角弯曲；右侧竖线与主体上边界保持衔接

### ⚡ 性能复核
- 实测 1.6.1.1 构建体积与 macOS 常驻内存快照，记录 `backdrop-filter` 与常驻 `will-change` 的额外优化空间；本版本不实施性能优化

### 📦 版本
- 版本升级至 1.6.1.1；仅重建安装 macOS app，未生成 DMG；Windows 暂缓


## v1.6.1 (2026-12-23)

> 039：修复 mini 歌名悬停完整信息显示、右键菜单重排（歌词置顶 / 返回主界面置底）、移除 mini 顶部歌词图标。

### 🎤 mini 模式
- 修复鼠标停在歌名区域时切歌 / 歌名更新后，完整歌名与歌手提示不再重新显示的问题：指针仍在标题区时重新检测截断并刷新提示
- 右键菜单重排：分割线上固定 2 项（显示歌词、显示播放列表），线下 3 项（加入歌单、在访达 / 资源管理器中显示、返回主界面）；Windows 保留「最小化」，返回主界面固定最底
- 删除 mini 悬停顶部的歌词图标，歌词开关统一收进右键菜单；顶部只保留返回正常模式按钮

### 📦 版本
- 版本升级至 1.6.1；本版本仅更新 macOS app / DMG（Windows 按约定暂缓，后续安装包输出到 `E:\AI-dev-app\JLocal`）


## v1.6.0 (2026-12-23)

> 032 / 033 / 034 / 035：mini 歌词文字框与过渡阴影、整体代码检查与性能优化清单、稳定性与 Windows 适配回归，1.6.0 双端打包。

### 🎤 mini 模式
- 开启歌词时不加毛玻璃与底框，仅将底部渐变加深（`from-black/95 via-black/62`）并为三行白字叠加双层黑色 `drop-shadow`，亮色封面上也清晰可读
- 当前句 12.5px 白色加粗，上下句 11.5px 白 85%；「暂无歌词」占位同步使用双层阴影
- 顶部悬停歌名 / 歌手区域、完整标题提示框与按钮布局全部保持原样，不做卡片化或模糊处理

### 🔍 代码检查与性能清单
- 新增 `docs/PERFORMANCE_REVIEW_1.6.md`：记录已确认的良好基线，并按 P0 / P1 / P2 列出待优化项（主题色 Logo 主线程重着色与无界缓存、全屏 CSS 大半径模糊、封面主色提取与 base64 IPC、缓存通知扇出、资源体积、超大曲库派生计算、扫描并发与缩略图重复读盘等）
- 性能优化不在本版本实施，登记为 1.6 后续任务（036）；歌单 / 专辑二级菜单（037）与 Agent 问题（038）同步登记

### 🪟 稳定性与 Windows 适配
- 逐项检查前端平台分支与 Windows 专属配置（无边框窗口、自绘窗口按钮、延迟拖动、托盘菜单、mini 右键菜单、主题与字体）
- 修复 `src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` 版本仍停留在 1.5.1 的元数据不同步问题，统一到 1.6.0

### 📦 版本与打包
- 版本升级至 1.6.0（package / lock、config、Tauri / Cargo、设置页中英版本历史、CHANGELOG、README、README-zh、开发日志）
- 构建 macOS app / 安装包并输出到桌面；在 Windows 本机构建 NSIS 安装包并输出到 Windows 桌面


## v1.5.3.4 (2026-12-23)

> 029 / 030 / 031：小按钮点击热区扩大、Dock 菜单去除重复「隐藏」、主题「模糊 2」更暗更模糊。

### 🖱️ 交互
- 新增 `.hit-expand` / `.hit-expand-y` 透明伪元素热区工具类，以及给 `.pb-btn` 使用的 `.hit-proxy` 透明子元素；视觉尺寸与圆角不变
- 覆盖歌曲行多选与加歌单 / 喜欢 / 隐藏 / 移除、播放队列增删与关闭、搜索与队列清除、主题色块与缩放按钮、设置开关、歌词字号 / 偏移 / 上下首、mini 播放控制、底栏播放 / 喜欢 / 隐藏 / 加歌单 / 队列 / 静音按钮；按相邻间距设置 2–10px 扩展半径，避免热区互相覆盖

### 🖥️ macOS Dock
- 删除 Dock 右键菜单里自定义的「隐藏」项及无效的菜单代理清理逻辑
- 保留「显示主界面」「最小化」与正在播放控制区，底部系统菜单仍提供唯一一个「隐藏」；顶部菜单栏托盘的「隐藏」不受影响

### ✨ 主题
- 「模糊 2」预设：blur 92 → 112、scale 1.66 → 1.8、saturation 1.32 → 1.28、brightness 0.82 → 0.74、遮罩 0.46/0.66 → 0.52/0.72、tint 40 → 45，仍比「模糊 1」略亮
- 同步加深设置页模糊预览与说明文案（深模糊封面，暗调柔和）


## v1.5.3.3 (2026-12-23)

> 007 / 020 / 022 / 023 / 024 / 025 / 026 / 027 / 028：主题色可读性保护与亮度调节移除、选色逻辑优化、歌词与系统菜单细节调整、液态玻璃重做。

### 🎨 主题色

- 保留第 6 个「自由选色」：拖动色盘或色相实时应用，并自动显示十六进制色号
- 第 3 个橙色改为 `#fc554c`（珊瑚橙）；第 4 个改为 `#3bb2bf` 并更名为「青绿」
- 新增白字可读性保护（`ensureReadableAccent`）：自定义色 / 随专辑封面色过亮导致白字对比度不足 2.5 时，保持色相与饱和度自动压暗一档；三个预设色均在基线上，不改变原色
- 移除主题色亮度三档调节；旧持久化里的 `themeBrightness` 被忽略，原始色号仍用于选色展示

### 🎤 歌词

- 修复切换放大歌词样式时根节点重挂载、入场透明度从 0 开始导致闪一下主界面的问题
- 样式 4 字号控件去掉外框与白色高光，选中 / 悬停改为方形按压范围
- 右键浮层「重置」与「正常」右侧对齐一致

### 🖥️ 系统菜单与底栏

- macOS 顶部托盘与 Dock 右键菜单：新增「隐藏」，下方分隔线后显示「正在播放：歌名」及播放 / 上一首 / 下一首
- Windows 托盘菜单同步新增「隐藏」与正在播放控制区
- 底边栏恢复 76px 高度与 48px 封面，播放控制按钮略微下移
- 侧栏字标 J 与 local 统一 15px，选中胶囊保持 108px

### ✨ 视觉

- 液态玻璃按 Apple HIG 方向重做：更薄的白色层 + 主题色自适应染色，提升背景面板对比度与文字可读性


## v1.5.3.2 (2026-12-23)

> 012 / 013 / 014 / 019 / 021：隐藏歌曲逻辑、默认收起与底栏放大、系统切歌封面兜底、歌词样式 4/3 调整、主题色第 6 项自由选色。

### 🎵 歌曲与歌单

- 隐藏页右键菜单只保留「恢复」（多选时为「恢复（N 首）」）
- 隐藏歌曲加入歌单（任何入口统一走歌单 store）或被喜欢（单首 / 批量）后自动取消隐藏、恢复显示

### 🎨 界面与底栏

- `uiStore` 首次使用默认 `sidebarCollapsed: true`，已有持久化用户保留原选择
- 底边栏 `76px → 88px`；左下专辑封面 `48px → 56px`，上下留白增大；收起侧栏时左内边距 6px 保持与 68px 图标栏中心对齐

### 🖥️ 系统媒体控制

- macOS「正在播放」未取到封面时，用 512×512 深色画布 + 居中 App Logo（四周留 64px，整体小一圈）兜底，替代系统自带的小图标
- 512px 与 200px 封面并行请求，不再串行等待二次刷新

### 🎤 歌词

- 样式 4：去掉控制区字号药丸外框与专辑硬阴影，专辑封面 `56px → 68px`
- 样式 3：底部专辑圆角 `4px → 12px`，与主页底栏一致

### 🎨 主题色

- 主题色新增第 6 个「自由选色」选项：全色域色盘 + 色相滑条，拖动实时应用并显示十六进制色号（可选中复制）

## v1.5.3.1 (2026-12-23)

> 016 修订：Dock 与顶部菜单栏增加「最小化」。

### 🖥️ 系统菜单

- macOS Dock 右键菜单：移除系统自带的「隐藏」，在「显示主界面」下方新增「最小化」
- 顶部菜单栏托盘菜单：在「显示主窗口」下方第二项新增「最小化」，点击最小化主窗口

### ✅ 验证

- Rust `cargo check` 通过；macOS app 构建并安装

## v1.5.2.10 (2026-12-23)

> 006 修订、侧栏 Logo 等距收窄、macOS Dock 显示主界面与系统切歌文档。

### 🎛️ 歌词与侧栏

- 歌词右键浮层由 256px 收窄到 208px；「提前 / 延后」按钮只保留箭头与 `0.5s`，偏移值显示改为 `+0.5s` / `-0.5s`；字号重置按钮与数值固定右对齐，普通 / 全屏菜单保持同一布局
- 侧边栏 Logo 字标由 `JLocal` 改为 `Jlocal`；展开态 hover 胶囊 108px，左右各留 20px 与 Logo 左缘留白对称，小写 `local` 字号 15px 防止贴边

### 🖥️ 系统集成（macOS）

- Dock 右键菜单新增「显示主界面」，点击取消最小化 / 取消隐藏并聚焦主窗口
- 处理 Tauri `RunEvent::Reopen`，点 Dock 图标或系统「显示全部窗口」时真正唤回最小化窗口

### 📖 文档与规划

- 设置 → 介绍新增「系统媒体控制（Windows / macOS）」条目；README 中英文新增专门的系统切歌与媒体控制章节
- 记录 Agent 功能后续并入 v1.6 开发（本轮仅登记，不实现）

### ✅ 验证

- 更新 Sidebar / LyricsView 测试；`npm run check` 与全量 Vitest 通过；Rust `cargo check` 通过；macOS app 构建并安装

## v1.5.2.9 (2026-12-23)

> 低性能设备滚动优化、歌词菜单与反馈微调；主题色亮度三档。

### 🎛️ 歌词界面

- 歌词右键浮层整体收窄（`w-72` → `w-64`，内边距与分隔线间距略收紧），样式 1 / 2 / 3 播放控制按钮加强悬停放大与按下收缩反馈

### ⚡ 性能优化（低性能笔记本）

- 新增 `VirtualCoverGrid`，专辑 / 歌手 / 歌单网格仅挂载视口附近的行；封面 / 头像按可视行 ±1 行调度加载，并给单张 512px 封面请求增加 4 路并发上限
- 歌曲列表快速滚动时，可见行先登记批量预取占位，再合并为 `get_song_covers_batch` 一次 IPC，避免逐行单张请求堵住队列；封面图增加 `decoding="async"`
- 新增低性能设备探测（≤4 核或 ≤4GB 内存）：自动降低模糊背景半径与放大倍率、压小大面积毛玻璃 blur、关闭背景淡入动画

### 🎨 主题色

- 主题色设置新增 3 档亮度：默认第 3 档保持当前亮度，第 2 / 1 档逐级更暗；只调整主题色控件与高亮，不改变整屏专辑背景

### ✅ 验证

- 新增 `VirtualCoverGrid.test.tsx`、低性能模糊预设测试、封面批量预取测试、主题色亮度 store / SettingsView 测试；`npm run check` 通过；全量 Vitest 87 个文件 764 项全部通过；macOS app 构建并安装

## v1.5.2.8 (2026-12-23)

> mini 提示与歌词布局细节收口；歌词样式按钮改圆形；侧边栏收起文字淡出更顺滑。

### 🎛️ mini 模式

- 歌词、返回、播放模式、上一首、播放 / 暂停、下一首、喜欢、隐藏队列按钮统一使用 `Tooltip`，移除原生 `title`；底部控制行统一在上方显示，顶部按钮统一在下方显示
- 开启歌词时底部控制行 `pb-[104px]` → `pb-24`，按钮行整体下移 8px，视觉更居中并保留歌词空间

### 🎨 歌词界面

- 普通歌词右上角全屏按钮由 `right-4` → `right-8`，与 `top-8` 距上、右边界等距；Windows 同步为 `top: 44px / right: 44px`
- 歌词右键菜单样式 1–4 按钮由两列宽按钮改为 `28px` 圆形小按钮，水平排布
- 样式 2 进度条悬停圆钮增加玻璃高光与主题色光晕（`thumbGlow`），尺寸略增至 `14px`

### 🧊 侧边栏

- 导航与 Logo 品牌文字改为固定定位 + `opacity / transform` 淡出，不再逐帧收缩 `max-width` 重排文字；`Tooltip` 新增 `disabled` 以在展开/收起全程保留同一按钮 DOM，宽度、圆角与文字淡出真正走连续过渡

### ✅ 验证

- 更新 `MiniPlayerView.test.tsx`、`ProgressBar.test.tsx`、`LyricsView.test.tsx`、`Sidebar.test.tsx`；`npm run check` 通过；相关 Vitest 通过；全量 Vitest 并行跑 754/756，剩余 2 项 `SettingsView` 用例单独复跑 20/20 通过；macOS app 构建并安装

## v1.5.2.7 (2026-12-23)

> 收起侧栏顶区恢复横线；Agent 开发中标记仅保留在页面内。

### 🪟 界面细节

- macOS 收起侧栏交通灯顶区恢复底部 `hairline` 横线，与从 40px 以下开始的侧栏右侧竖线衔接；顶区背景仍与右侧标题栏连通
- 设置页标签栏「Agent」去掉「（开发中）」后缀，仅 Agent 页面内标题保留「Agent 控制（开发中）」；同步英文翻译与测试

### ✅ 验证

- 更新 `Sidebar.mac.test.tsx`、`SettingsView.test.tsx` 与 `i18n.test.ts` 断言；`npm run check` 通过；macOS app 构建并安装

## v1.5.2.6 (2026-12-23)

> 模糊档整体压暗、主题介绍精简；修复收起侧栏顶区割裂、底栏文字间距与提示可读性。

### 🖼️ 主题设置

- 模糊 2（`blur-1`）采用原模糊 1 的参数：`scale 1.66 / blur 92 / brightness 0.82 / overlay 0.46–0.66 / tint 40`
- 模糊 1（`blur-2`）继续压暗一截：`brightness 0.70 / overlay 0.58–0.78 / tint 52`，其余模糊参数保持一致
- 主题卡片移除渐变 1 / 2、模糊 1 / 2 的说明文字与模糊 2 悬停介绍；液态玻璃开关去掉说明段落，仅保留标题与开关

### 🪟 界面细节

- macOS 收起侧栏时，顶部 40px 交通灯区域改为透明透出整屏背景，与右侧标题栏颜色连成一体；侧栏材质从 `top-10` 开始绘制并移除顶区底部分割线
- 底栏左下歌曲信息移除 `-mx-2`，文字整体右移 8px，与侧栏竖线保持协调间距
- 设置页「Agent」标签与「Agent 控制」标题标注「开发中」，同步英文翻译 `In development`

### ✨ 可读性

- 「播放全部」主按钮文字增加轻量阴影，提升亮色主题下的对比度
- 主界面播放队列面板与 mini「正在播放列表」文字增加阴影，提升毛玻璃背景上的可读性

### ✅ 验证

- 更新 `mainBackground.test.ts` 模糊档断言、`Sidebar.mac.test.tsx` 收起态背景下层断言与 `i18n.test.ts` Agent 开发中翻译断言；相关 Vitest 通过；`npm run check` 通过；macOS app 构建并安装

All notable changes to JlocalMusic will be documented in this file.

## v1.5.2.5 (2026-12-23)

> 主题色按钮前景统一白色；蓝色主题对齐 Logo 实际显示蓝。

### 🎨 主题色

- `getOnPrimary()` 由「亮色底返回深色 `--surface-0`、暗色底返回白色」改为一律返回白色；侧栏设置按钮、底栏队列角标、激活导航项、播放键、主题色板图标等所有主题色填充元素的前景统一为白色
- Logo 源文件为 Display P3（主像素 `#47A9FF`），浏览器按色彩管理换算后在 sRGB 下显示约为 `#00ACFF`；`THEMES.blue.primary` 与自定义色板「蓝色」同步改为 `#00acff`，消除主题蓝与 Logo 蓝的色差

### ✅ 验证

- `themes.test.ts` 更新 `getOnPrimary` 断言并新增蓝色色值断言；相关 Vitest 通过；`npm run check` 通过；macOS app 构建并安装

## v1.5.2.4 (2026-12-23)

> 歌词样式 2 中文字体改为圆润的站酷快乐体，与英文 SF Pro Rounded 风格统一。

### 🎤 沉浸歌词

- 新增仅覆盖 CJK 字形的 `JLocal Rounded CJK` 字体别名（复用随应用打包的 `JLocalZCOOLKuaiLe-Regular.woff2`），`.lyrics-fx-hero` 字体栈调整为 `ui-rounded → SF Pro Rounded → JLocal Rounded CJK → PingFang SC`：英文 / 数字仍走 SF Pro Rounded，中文不再回退苹方
- `font-synthesis` 由 `none` 改为 `weight`，允许站酷快乐体（仅 400）在 600 字重下合成加粗，保持与英文一致的视觉分量

### ✅ 验证

- 相关 Vitest 单测通过；`npm run check` 通过；macOS app 构建并安装

## v1.5.2.3 (2026-12-23)

> 歌词样式 4 播放键去外框并放大，样式 3 / 4 暂停时歌词缩小 20%。

### 🎤 沉浸歌词

- 歌词样式 4 的播放 / 暂停按钮去掉背景色块、边框与硬阴影，只保留白色图标；图标由 32px 放大到 46px，悬停 / 按下与播放 / 暂停切换加入更明显的缩放 + 旋转反馈
- 歌词样式 3 / 4 从播放切到暂停时，歌词舞台整体从 100% 缩小到 80%，使用 460ms `cubic-bezier(0.22, 1, 0.36, 1)` 过渡；开启「减少动态效果」时关闭动画

### ✅ 验证

- 相关 Vitest 单测通过；`npm run check` 通过；macOS app 构建并安装

## v1.5.2.2 (2026-12-23)

> 修复提示方块细黑条，并简化歌词样式菜单选项。

### 🪟 Tooltip 与歌词菜单

- 恢复全局 `Tooltip` 的圆角与内边距（`rounded-[10px] px-3 py-1.5`），修复 v1.5.2.1 遗漏导致提示显示为紧贴文字的细黑条
- 歌词右键菜单标题改为「切换歌词样式（开发中）」（英文 `Switch lyric style (In development)`），选项按钮仅显示 `1 2 3 4`；无障碍标签与悬停提示保持「切换歌词样式 1–4」

### ✅ 验证

- 相关 Vitest 单测通过；`npm run check` 通过；macOS app 构建并安装

## v1.5.2.1 (2026-12-23)

> 英文右键提示、Tooltip 横排修复、mini 完整歌名悬浮提示与标题避让系统键，以及歌词样式 3 再下移 5%。

### 🪟 Tooltip 与英文模式

- 英文模式下空白区域右键随机提示改用 60 条对齐的英文提示池；同步修正“全屏歌词样式切换”的旧提示文案
- 全局 `Tooltip` 宽度改为 `w-max` + 最大宽度限制，修复贴近屏幕边缘时按剩余宽度压缩导致中文逐字竖排的问题

### 🪟 mini 模式

- macOS mini 标题区左侧留白由 64px 增至 80px，避开第三个系统交通灯
- 歌名或歌手被截断时，鼠标在标题区域停留 300ms 后弹出完整歌名与歌手；离开即收起

### 🎤 歌词

- 歌词样式 3 当前歌词垂直锚点由 42% 下移到 47%（整体下移 5%）

### ✅ 验证

- 相关 Vitest 单测通过；`npm run check` 通过；macOS app 构建并安装

## v1.5.2 (2026-12-23)

> 歌词界面细节调整：样式 1–4 标注开发中、移除右下角常驻样式切换点、歌词 4 去掉锐角三角并下移。

### 🎤 歌词页面

- 歌词样式 1–4 在右键菜单中统一显示为「样式 1（开发中）」等提示（英文模式同步显示 In development）
- 移除歌词样式 1–4 右下角常驻的圆点样式切换按钮；歌词样式统一通过歌词区域右键菜单切换
- 歌词 4 移除右上角锐角三角形装饰（含随版面变化的三角层）
- 歌词 4 当前歌词垂直焦点下移到视口约 51%（原 46%），整体更居中、不再过于靠上

### ✅ 验证
- 自动化测试覆盖移除常驻切换器、右键菜单样式切换、样式 4 三角移除与锚点位置

## v1.5.1.2 (2026-12-23)

> 开发者模式与平面主题隐藏、歌词 2/3 位置互换、歌词 3 左下角圆形专辑图、mini 悬停延迟提示，以及主题色与黑色前景适配。

### 🎛️ 设置与主题

- **开发者模式**：设置在「调试」页新增开发者模式开关（默认关闭、持久化）；关闭时隐藏「平面 1 / 平面 2」主题，若当前正在使用平面主题会自动回退到默认「模糊 1」
- **主题色**：「随专辑」移到主题色选项第一位（新用户默认随专辑）；「Logo 跟随主题变色」从主题设置卡片移入主题色卡片
- **黑色前景适配**：亮色主题底上的近黑前景（`getOnPrimary`）改为使用底层深色背景 token，避免纯黑与有色主题底无法融合，各界面视觉更统一

### 🎤 歌词页面

- **歌词 2 / 3 互换位置**：切换器顺序改为样式 1 → 平面特效 → Windows 适配 → 狂野平面；Agent 控制 `lyrics style 2 / 3` 与前端显示同步映射
- **歌词 3（原平面特效）左下角专辑图**：由圆角矩形改为圆形

### 🪟 mini 模式

- 鼠标悬停在 mini 上先显示歌名 / 歌手，停留约 2.5 秒后追加「双击返回」提示；移除封面原生 `title` 提前弹出的浏览器提示
- 新增英文翻译：开发者模式、主题设置新说明、双击返回

### ✅ 验证

- `npm run check` 通过；全量 Vitest 通过；`cargo test` 通过；macOS app 构建安装

## v1.5.1.1 (2026-12-23)

> 界面缩放扩至 9 档、歌词 3/4 视觉与进度条玻璃优化、歌词右键菜单精简、mini 进度条/右键菜单与加歌单改进，并补齐英文模式残留中文。

### 🎛️ 设置与界面

- **界面缩放 9 档**：`xxsmall 0.7 / xsmall 0.775 / small 0.85 / semismall 0.925 / medium 1 / semilarge 1.075 / large 1.15 / xlarge 1.225 / xxlarge 1.3`，旧 5 档存档自动迁移并保持原倍率（`uiStore` persist 版本 2）
- **英文模式补齐**：设置各标签页、动态扫描结果、备份恢复摘要、日志文件说明、Agent 权限说明、快捷键、确认弹窗、提示与右键菜单文案全部支持英文

### 🎤 歌词页面

- **歌词 4**：去掉左上几何描边内的浅色填充方块；加大背景几何块 / 三角的位移、旋转与缩放幅度
- **歌词 3**：右上装饰提速（光球 10s）并新增两枚漂浮水珠；样式切换按钮缩小并改用主题色玻璃底，去掉过亮白边
- **歌词 1 / 3 进度条**：降低底栏顶部高白线，轨道、填充与玻璃混入主题色，内阴影收敛
- **歌词右键菜单**：面板收窄、字号区紧凑化、重置改为小按钮、偏移改为单行「提前 / 归零 / 延后」

### 🪟 mini 模式与菜单

- **进度条**：默认 40% 透明度，悬停恢复到清晰亮度
- **右键菜单**：显示 / 隐藏播放列表置顶，返回主界面第二并加分割线；加入歌单改为子菜单，列出「我喜欢」与已有歌单，支持「新建歌单…」浮层
- **Tooltip**：修复贴边被窗口裁切，延迟说明出现后重新按视口宽度 / 高度钳制

### ✅ 验证

- `npm run check` 通过；全量 Vitest 85 文件 / 742 项通过；macOS app 构建安装

## v1.5.1 (2026-12-23)

> 修复歌词 1–4 裁切/叠层/高光块、隐藏页空操作列与缺失封面、mini 歌词对比度；主题预览重做、模糊 1 提亮、液态玻璃增强；新增全界面 English 模式。

### 🐛 修复

- **歌词样式 4 顶部半行裁切**：取消渲染上一句（`STYLE4_PREV_LINES = 0`），顶部不再露出上一句的半截文字
- **歌词样式 1 底边半截歌词**：沉浸歌词遮罩下边缘提前到 82%→97% 渐隐，下一句不再硬切露出上半截
- **普通歌词页顶部硬裁切**：新增 `.lyrics-normal-fade` 上下渐隐遮罩
- **歌词样式 3 右侧矩形白块**：移除 `.lyrics-fx-hero::after` 整块扫光矩形，改为与文字同内容的 `.lyrics-fx-sheen` 高光层，用 `background-clip: text` 只扫过字形笔画
- **歌词样式 2 巨型描边回声压住下一句**：根因是回声层未套逐字缩字，宽度超出容器后换行成第二行；现回声层与主句共享同一套逐字字号，完全重合不再换行，并降低描边回声透明度
- **隐藏页空「+」列**：`SongList` 新增 `showAddToPlaylist` 开关，隐藏页关闭该列（仍可批量添加到歌单）
- **《出现又离开》缺失封面**：根因有两层——该 MP3 文件本身无内嵌封面，且 `Database::get_song_cover` 把「行存在但 cover 为 NULL」按 `String` 解码失败返回错误，导致上层永远走不到回退；现已改为 `Option<Option<String>>` 正确返回 `None`，并新增同专辑封面回退（批量预取与单曲封面共用，复用同专辑其他曲目已缓存的封面 token），隐藏页实机已正常显示封面
- **mini 歌词非当前行对比度**：提升到 `text-white/78` 并加深底部渐变遮罩

### 🎨 主题 / 一致性

- **设置页 6 档主题预览**：改为高对比示例预览（平面/渐变/模糊各有明确视觉差异），不再随暗色封面全部发黑
- **模糊 1 过暗**：重模糊档亮度 0.70→0.82、遮罩 0.62/0.83→0.46/0.66、饱和度提升，保留深色定位但不再接近纯黑
- **液态玻璃存在感**：侧栏、底栏、弹窗浮层、设置卡片、搜索区与顶部状态按钮加入主题色斜向玻璃层、内描边与顶部高光，避免固定白色提亮层
- **一致性**：歌词样式 2/4 底栏也显示当前时间/总时长；播放队列当前行改用与歌曲列表一致的均衡器柱；mini 底部进度线内缩成圆角胶囊

### 🌐 英文模式

- 设置 → 通用 → 语言提供「中文 / English」切换并持久化（`jlocal-language`），立即生效
- 新增 i18n 译文词典与动态文案规则，覆盖导航、播放队列、歌曲列表/右键菜单、歌单与弹窗、歌词页面与全屏样式、mini 模式、主题/界面设置、快捷键、Agent 与调试页主要操作
- 切换回中文时恢复原始中文节点，不污染歌曲名、歌词正文与用户输入

### 📸 文档与截图

- `README.md` / `README-zh.md` 全部 26 张界面截图按 v1.5.1 实机重拍，修复 `liked-view.jpg` 与 `theme-liquid-glass.jpg` 重复的问题
- 同步 v1.5.1 版本历史、中 / 英界面说明、模糊 1 / 2 新简介与设置 → 界面预览描述

## v1.5.0.5 (2026-12-23)

> 提示不再卡住、侧栏收起丝滑、macOS 正在播放显示专辑封面；歌词按钮去数字、样式 4 去竖条、液态玻璃回归主题色、右键歌单浮层贴近点击位置

### 🐛 修复

- **「试一下右键」提示卡住**：`useBlankAreaContextHint` 增加独立兜底计时器，每次右键重置并在 2.3s 到期主动 `toast.dismiss`，不再依赖同 id 更新的内部计时
- **边栏收起 Logo 晃动**：侧栏改为固定 148px 内层整体 `translateX(-10px)`，宽度与横向位移共用 300ms `cubic-bezier(0.22,1,0.36,1)`；Logo 固定 48px 锚点缩放，顶部交通灯区域与上边线同曲线收放，去掉 `justify-center` 切换和 `.sidebar-shell` 内边距动画
- **macOS 系统正在播放只显示小 App 图标**：`MediaInfo` 新增 `artwork_base64`；`coverStore` 加载封面后同步当前曲 512px 封面（先用 200px 兜底再升级），`playerStore` 校验当前曲路径避免旧封面串台；macOS 原生层用 `NSImage` + `MPMediaItemArtwork` 写入 `MPMediaItemPropertyArtwork`

### ✨ 优化

- **歌词样式切换按钮去数字**：保留 36px 圆形命中区与当前项主题色实心高亮，内部只显示小圆点，不再显示 1–4 数字
- **歌词样式 4**：移除右下角 `lyrics-wild-bars` 方块竖条装饰，保留大圆环与左上方形
- **液态玻璃颜色**：主题表面占比 34–58% → 54–78%，`backdrop-filter` 加 `saturate(160–168%) brightness(0.94–0.97)`，白色高光梯度大幅降低；播放全部 / 底栏播放键 / 侧栏当前项直接用 `--primary-color`，不再混白
- **歌词样式 1、3 播放键**：主题色只轻微提亮并提高饱和度，白色渐变覆盖从 42% 降到 16%，描边和内高光减弱
- **右键「加入歌单」浮层定位**：`SongContextMenu`、专辑 / 歌手右键菜单改为以被点击的菜单项矩形为锚点；mini 原生菜单使用右键坐标；`AlbumsView` 透传锚点

## v1.5.0.4 (2026-12-23)

> 歌词样式 3 切换更稳、样式 4 背景持续稳定、四种全屏歌词的样式切换按钮更好点

### 🐛 修复

- **歌词样式 3 上下跳动**：移除当前句 / 上下文行的 `font-size` 过渡与 560ms 后的二次 `resyncTimer` 校准；布局在换句时一次到位，滚动锚点只移动约一行内外的高度差（约 29px），当前句从 0.56s 缩到 0.42s 平滑贴合，入场动画从 520ms、`translateY(20px)`、`scale(0.985)`、`blur(6px)` 收敛为 380ms、`translateY(4px)`、`blur(4px)`；视口淡出 / 淡入统一为 200ms / 420ms

### ✨ 优化

- **歌词样式 4 背景稳定**：`LyricsWildImmersive` 的 `variantKey` 固定为 `"a"`，不再按 `lineIndex % WILD_HERO_VARIANTS.length` 每句切换背景构图，切歌词时背景保持持续
- **歌词样式 1–4 切换按钮更易点击**：右下角原 24px 圆点组改为 36px 数字圆按钮（1–4），容器加宽加间距并采用 24px 圆角；未选中为半透明圆底，当前项为主题色实心圆并带 2px 白环与光晕，四个全屏歌词界面共用

## v1.5.0.3 (2026-12-23)

> 液态玻璃 Logo 不再模糊 Logo 本体

### 🐛 修复

- **液态玻璃 Logo**：`.logo-liquid-glass` 移除 `backdrop-filter: blur(1.5px)` 与高光模糊，只保留低透明斜向高光、顶部细高光、内描边与玻璃壳投影；Logo 图形由叠加层直接覆盖改为纯装饰覆盖，不再把白色图形与底色糊成一片

## v1.5.0.2 (2026-12-23)

> 歌词样式 4 单层纯白根因修复与版面简化；样式 3 换系统圆体并柔化过渡；平面 2 右上压暗；模糊档左到右改名；液态玻璃 Logo 不再盖住 Logo；「试一下右键」只在趣味右键空白区出现

### ✨ 优化

- **歌词样式 4 单层白（根因修复）**：打包的 Smiley Sans / ZCOOL KuaiLe 只有 400 字重，原 `.lyrics-wild-hero` 设 `font-weight: 900` 触发 WebKit 伪粗体多次重绘，呈白色叠层；现强制 `font-weight: 400` + `font-synthesis: none` + `text-shadow: none` + `-webkit-text-stroke: 0`，固定得意黑单字族，上下文行改 400 字重
- **歌词样式 4 版面简化**：移除左上十字、右下菱形等零碎小图形，只保留放大的左上方形与右下圆环；竖条加高加宽；`NOW SINGING` 标签 11→13px、曲目信息 13→15px，色块与标记同步放大
- **歌词样式 3 字体与过渡**：字体改为 `ui-rounded / SF Pro Rounded / PingFang SC` 600 字重；切歌改为 200ms 淡出 + 180ms 替换 + 480ms 淡入，场景底色 320ms，歌词流滚动 0.56s；当前句与上下行行高增加 0.54s 字号 / 0.42s 透明度过渡（过渡结束后 560ms 重新校准当前句对位），入场去掉 skew 改为轻微上移 + 缩放 + 6px 模糊淡入
- **平面 2 压暗**：底色提亮由 0.045 降到 0.02，并在右上叠一层 20%→0 的径向压暗渐变（主界面、歌词页与设置预览一致）
- **主题命名与简介**：模糊两档按从左到右改名「模糊 1（原 blur-2，更深）/ 模糊 2（原 blur-1，更亮）」；六档简介精简为当前状态一句话；首次默认仍为 `blur-2`（界面「模糊 1」），旧数据无需迁移
- **液态玻璃 Logo**：去掉 10px backdrop blur + brightness 1.07 与 58% 白色高光，改为 1.5px 轻模糊、16% 低透明高光、内描边与轻投影，保留 Logo 主体可读性
- **「试一下右键」提示收敛**：`ContextMenuHoverHint` 改为只在 `[data-fun-context-hint]` 空白容器内、且不位于 `[data-context-hint]` 自带右键菜单 / 按钮 / 输入等交互控件上时显示；`App` 正常壳层挂 `data-fun-context-hint`，歌曲、专辑、歌单、侧栏、底栏、队列、歌词、mini 原有标记区不再提示
- **版本与验证**：版本升至 1.5.0.2（package / lock、config、SettingsView 版本历史、README / README-zh、docs；Tauri / Cargo 保持三段 1.5.0）；`npm run check` 通过；全量 Vitest 84 文件 / 730 项通过；macOS 构建并安装 app

## v1.5.0.1 (2026-12-23)

> 侧栏胶囊按选定 128px 定稿；设置新增「界面」页并把日志并入「调试」；修复切歌 Logo 闪蓝；歌词样式 1 / 2 / 3 / 4 细节调整；液态玻璃同步作用于 Logo

### ✨ 优化

- **侧栏宽度定稿**：采用用户选定的「专辑」预览档，全部导航项与底部「收起 / 设置」统一 `128×48px`，148px 侧栏内左右各留 10px；图标仍在 28px 起、中心 44px，文字起点保持不变
- **设置结构**：标签页顺序改为 通用 / 界面 / Agent / 介绍 / 调试；新增「界面」页，依次放「主题设置、主题色、界面缩放」；主题设置六个选项与液态玻璃标注「（调试中）」，介绍精简；原「日志」页并入「调试」页
- **切歌 Logo 闪蓝**：`coverStore` 在切歌但新颜色尚未解析时保留上一首强调色，仅在新歌颜色解析完成或明确无封面 / 停止播放时更新，不再短暂回退默认蓝；液态玻璃开启时 Logo 叠加玻璃高光
- **歌词样式 2**：固定使用 Smiley Sans（得意黑），不再与 ZCOOL KuaiLe 交替；播放键改为圆形
- **歌词样式 3**：主歌词使用 ZCOOL KuaiLe 圆体字族并取消伪粗体，降低边缘硬度
- **歌词样式 4**：顶部移除渐隐遮罩，仅底部保留极轻收尾；收缩横向排版预算并限制最大宽度，避免倾斜长句右侧出界；左上 / 右下新增平面几何装饰
- **歌词样式 1**：暂停 / 播放封面动画改为多段非线性回弹；黑胶内收（`left 19.5% / 97%`）并把暂停外移量从 14% 降到 3%，避免被右侧歌词卡片盖住
- **mini 模式右键**：去掉「隐藏 / 恢复」，替换为按歌词浮层状态切换的「显示歌词 / 关闭歌词」；「正在播放」改名为「正在播放列表」（原生菜单与兜底 HTML 菜单同步）

## v1.5.0 (2026-12-23)

> 六档主题全界面适配（弹窗 / 搜索 / 正在播放 / 队列 / 右键菜单）、模糊档位改为左深右浅、侧栏宽度按「设置」按钮统一并完成整体对齐

### ✨ 优化

- **模糊主题排序**：`MAIN_BACKGROUND_OPTIONS` 中模糊组改为「模糊 2（原封面 4，更深）→ 模糊 1（原封面 1，更浅）」，与平面 / 渐变一致，均为左深色、右浅色排序
- **六档主题全界面适配**：新增 `ThemeShellSync` 把 `main-bg-theme-shell` / `main-bg-glass-shell`、主题档位与背景明暗同步到 `<html>`；`useAlbumSurfaceTheme` 不再把 `--surface-*` 写成 html 内联变量，改由 `index.css` 从 `--theme-surface-*` 按当前主题 / 玻璃开关统一派生；portal 弹窗、全局搜索面板、视图搜索框与最近搜索、正在播放按钮、播放队列、继续播放列表、歌曲 / 专辑 / 歌手 / 歌单右键菜单、加入歌单浮层、播放全部下拉、快捷键帮助、歌曲属性、歌词字号右键菜单统一使用主题表面变量并叠加 `.theme-overlay` 毛玻璃（平面主题保持原不透明专辑色，渐变 / 模糊 / 玻璃按档位调整模糊强度）
- **平面主题专属兼容**：`usePlayerBarSurfaceVars` 在平面 1 / 2 且未开玻璃时继续返回底栏同源表面色；渐变 / 模糊 / 玻璃主题下返回空对象，让全局主题表面接管。`NowPlayingButton` 与歌词字号菜单同步改用该规则；mini 模式的「正在播放」队列面板改用 `--surface-1` + `.theme-overlay`
- **侧栏最终对齐**：移除六档预览宽度；展开态侧栏定为 148px，所有导航项与底部「收起 / 设置」统一 108×48px（左缘 20px、右缘 20px、图标中心 44px），Logo 左缘保持 20px、JLocal 字标与菜单文字起点保持 76px；收起态 68px 不变
- **版本**：版本号升至 1.5.0（package / lock、tauri.conf、Cargo.toml / Cargo.lock、config、SettingsView 版本历史、CHANGELOG / README / README-zh / WINDOWS-BUILD 与 docs）

## v1.4.2 (2026-12-22)

> 主题设置收敛为 6 种界面主题 + 独立液态玻璃开关；歌词样式 3 降饱和 / 提亮样式点 / 去进度条白点 / 快切；歌词样式 4 拉开上下文间距、补左上角标签、压紧偏移层；mini 右键菜单精简

### ✨ 优化

- **主题设置（6 种界面主题）**：`mainBackground.ts` 改为 `plane-1` / `plane-2`、`gradient-1` / `gradient-2`、`blur-1` / `blur-2`（`blur-1` = 原封面 1，`blur-2` = 原封面 4）；`DEFAULT_MAIN_BACKGROUND_MODE = 'blur-2'`；平面 2 在同一专辑底色上仅 `lighten(0.045)`；渐变只保留 1.4.1 前两档（暗部 64% / 52%，135deg 左上 → 右下连续过渡）；`BackgroundSettingsCard.tsx` 改名「主题设置」，三栏各 2 档并显示 6 个预览
- **液态玻璃独立开关**：`backgroundStore.ts` 升到 version 3，新增 `glass` 布尔与 `setGlass`，旧渐变档迁移时保留玻璃观感、其余默认关闭；`App.tsx` 根据 `glass` 挂 `.main-bg-glass-shell`，不再只在渐变档自动启用；设置卡片底部加入 `role="switch"` 开关；`index.css` 将 `.main-bg-gradient-shell` 全部迁移为 `.main-bg-glass-shell`
- **歌词样式 3**：`lyricsPalette.ts` 的 `buildFlatLyricsPalette` 支持 `maxSaturation`；`LyricsView.tsx` 对 `flat-fx` 将强调色压到饱和度 0.36、色板压到 0.34；右下角样式切换点增加 `.lyrics-immersive-style-dots` 加深底托 + 亮边 + 提亮圆点；`ProgressBar.tsx` 新增 `hideEndIndicator`，样式 3 传 `true` 隐藏最右端白点；切歌改为 `FX_SONG_SWAP_FADE_MS = 70`，淡出 100ms / 淡入 150ms；同时场景底色平滑 180ms、歌词流滚动 0.32s、当前句 hero 入场 220ms（其余全屏样式保留 240ms / 650ms / 1050ms / 0.95s / 560ms）
- **歌词样式 4**：`LyricsView.tsx` 当前句 `pb-10 pt-2`、下一句 `pt-7`，拉开未播放歌词；`LyricsWildImmersive.tsx` 左上角新增 `.lyrics-wild-stamp`「NOW SINGING + 歌名 / 歌手」并避开 macOS 交通灯；阴影偏移收紧到 `0.024em / 0.048em`，主题色亮度 34、近黑色亮度 5，逐字缩放收窄到 0.94–1.076
- **mini 模式右键**：`miniContextMenu.ts` 精简为「返回主界面 / 加入歌单 / 隐藏（恢复）/ 正在播放 / 在访达中显示（Windows 为在资源管理器中显示）/ 最小化（仅 Windows）」；`MiniPlayerView.tsx` 传入 `onBackToMain: onExit`；`miniPanels.ts` 新增 `openMiniQueuePanel()`，点击「正在播放」直接打开播放队列并收起歌词；`SongContextMenu.tsx` 同步精简兜底菜单
- **歌词右键菜单**：普通歌词页第一项新增「进入全屏歌词」；全屏歌词第一项改为「返回主界面」，第二项新增「切换歌词样式」1 / 2 / 3 / 4 数字选项（由 `IMMERSIVE_STYLE_OPTIONS` 自动生成，后续追加样式会自动多一个数字）
- **侧栏收窄与选中胶囊**：`Sidebar.tsx` 展开态宽度由 `w-48`（192px）收窄到 `w-44`（176px）；侧栏导航标签缩为「喜欢 / 历史 / 本地 / 专辑 / 歌单 / 隐藏」；侧栏展开宽 160px，导航按钮（选中 / 未选中 / 悬停）统一 108×48px：左缘 20px 与 Logo 左缘对齐，48px 胶囊（半径 24）与 32px 图标圆（半径 16）四周留 8px 同心，Logo 文字与菜单文字起点统一在 76px 对齐；底部「收起侧栏 / 展开侧栏」简化为「收起 / 展开」；侧栏去掉「快捷键」入口，移入设置 → 通用新增的「快捷键」卡片（点击「查看快捷键」打开快捷键帮助）
- **提示浮层压暗**：`Tooltip`、`ContextMenuHoverHint` 与空白区右键 toast 保留少量专辑主题色倾向但整体压暗一大档（`.app-tooltip` 使用 `--theme-surface-3` 36% 混入近黑色，toast 使用 `--theme-surface-2` 34% 混入近黑色）
- **测试与版本**：重写 `mainBackground.test.ts`、`MainBackground.test.tsx`、`miniContextMenu.test.ts`，更新 `SettingsView.test.tsx`、`LyricsView.test.tsx`、`ProgressBar.test.tsx`、`lyricsLayout.test.ts`、`lyricsPalette.test.ts`，新增 `backgroundStore.test.ts`；版本号升至 1.4.2


### 🩹 补充修正（2026-12-22）

- **主题设置**：平面 2 改为与平面 1 同一专辑底色、仅提亮 `0.045`，不再混入封面强调色；主题色 1 蓝色由 `#44A8FC` 校准为 Logo 主蓝像素 `#47A9FF`；模糊 2 卡片悬停显示「开发者推荐」提示；新增默认关闭的「Logo 跟随主题变色」开关（canvas 仅替换 Logo 非白色区域，保留白色图形与透明度）
- **歌词样式 4**：当前句彻底移除主题色 / 近黑 `text-shadow` 叠层，只保留单层纯白字形；移除视口 `lyrics-wild-fade` 顶部渐隐遮罩；英文 / 数字单词按整体分词渲染，不再被逐字断行；左上角 NOW SINGING 标签增加底色、硬阴影并放大曲目信息；背景色块 / 圆环 / 三角 / 竖条随当前句版面 a–d 切换构图
- **歌词样式 1**：左上角 `LIQUID LYRICS` 胶囊在 macOS 下移到 `top: 52px` 避开交通灯，Windows 保持 24px
- **播放队列**：`QueuePanel` 通过 `createPortal` 挂到 `document.body`，修复被主题壳层 `backdrop-filter` 压成底栏高度胶囊的 Bug
- **测试**：补充 Logo 开关、模糊 2 推荐提示、样式 4 无渐隐遮罩与背景 variant 断言；相关 8 个测试文件 83 项通过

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
- **头像显示优先级**：设置自定义封面后，歌手卡片与歌手详情头像（封面按钮）统一使用所选歌曲的 xlarge 专辑封面；映射的歌曲已不在该歌手曲库内（如已删除）时自动回退默认专辑封面

### 🖱️ 底栏左下整块进入歌词页

- 底栏左下角（封面 + 歌名 + 歌手 + 当前歌词行）重写为单一 `<button data-no-drag aria-label="打开歌词">`，点击封面、标题、歌手或歌词任意位置都会进入歌词页；保留封面悬停放大镜遮罩与 Tooltip，内部不再嵌套按钮

### 🪟 体验与稳定性修复

- **全屏 / 最大化进入 mini 自动退出全屏**：Rust 新增 `window_health::prepare_mini_window`，进入 mini 前退出系统全屏 / 最大化并等待窗口 frame 稳定；`useMiniWindow` 在异步等待后补 `cancelled` 检查，避免已取消的切换再改窗口
- **歌词右键浮层随专辑配色**：字号 / 偏移浮层改为 `.lg-glass` + `flatPalette.dock` 专辑色玻璃，与底栏风格统一
- **长期稳定性加固**：无音频设备时静默启动、播放失败重置后端并在首次播放 / 失败后懒重连；运行日志 5MB 轮转（先关句柄再 rename）；更新检查 12s 超时；歌手头像缓存上限 200（LRU 淘汰）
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

> 开发迭代 0.15.1.1：整理排序入口并修复时长排序；歌手头像支持自动匹配与本地缓存。开发迭代 0.15.1.2：歌手头像缓存迁入主音乐文件夹 `.jlocal/artist_avatars/`。开发迭代 0.15.1.3：歌手头像缺图时回退到之前的专辑封面。开发迭代 0.15.1.4：放大歌词（原版 / Win 版）视觉重构。开发迭代 0.15.1.5：操作逻辑联通与队列体验修复。开发迭代 0.15.1.6：随机热播图标改为单一火苗、回到当前播放按钮避让控制组、mini 窗口尺寸持久化。开发迭代 0.15.1.7：放大歌词界面风格切换改为右上角圆点、Win 版重做为纯平面设计、当前播放行超大显示与专辑色歌词效果。开发迭代 0.15.1.8：平面歌词改用非纯黑专辑色板、新增第三套「平面特效」歌词界面（右上角第 3 个圆点）。开发迭代 0.15.1.9：mini 模式改为视图内 8 个热区正方形等比实时缩放并持久化边长。开发迭代 0.15.1.10：三套放大歌词统一重设计为液态玻璃风格。开发迭代 0.15.1.11：新版本检测完善（Releases + Tags 多源检测、启动自动检查与侧栏红点）与升级前数据库自动备份 / 失败恢复。版本号约定：当前 0.15.1，后续未获指示的迭代按 0.15.1.1 / 0.15.1.2 / 0.15.1.3 / 0.15.1.4 / 0.15.1.5 / 0.15.1.6 / 0.15.1.7 / 0.15.1.8 / 0.15.1.9 / 0.15.1.10 / 0.15.1.11 记录。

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
- **验证与交付**：前端 48 文件 481 项测试、`tsc` / `eslint` / `prettier` 全绿；后端 198 项测试通过（1 项手动验收 ignored）、`cargo fmt --check` 通过；构建并 ad-hoc 签名后覆盖桌面 `JlocalMusic.app`（不生成 dmg、不 commit/push）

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

- 歌手网格与歌手详情支持歌手头像：使用歌手图片并处理为 300×300 JPEG，缓存到主音乐文件夹下的 `.jlocal/artist_avatars/`（开发迭代 0.15.1.2 起；旧版应用数据目录缓存按需迁移）
- 后端新增 `artist_avatar.rs` 与命令 `get_artist_avatar`，提供歌手头像匹配与本地缓存，支持别名 / 标点归一化匹配，避免用错歌手照片
- 前端新增 `useArtistAvatar`：按歌手名缓存、并发上限 4、in-flight 去重；离线 / 未匹配 / 未知歌手返回 null
- **缺图回退（0.15.1.3）**：`CoverArt` 始终加载专辑封面作为兜底，歌手头像为 null 时回退到之前的专辑封面（旧版行为），专辑封面也没有时才显示主题色占位图标；移除歌手首字占位分支
- 歌手详情左侧头像改为圆形并与网格头像共用同一数据源
- **缓存位置（0.15.1.2）**：`get_artist_avatar` 改为根据数据库 `music_folder` 解析缓存目录到 `<主音乐文件夹>/.jlocal/artist_avatars/`，与 `music.db` 同处隐藏目录，随主音乐文件夹整体备份 / 迁移、不占项目目录或应用包体积；旧 `%LOCAL_DATA_DIR%/artist_avatars/` 缓存首次读取时复制到新位置；主音乐文件夹未配置时临时回退旧目录

### 🧪 验证

- 前端 44 文件 450 项测试通过（新增歌手头像优先 / 缺图回退专辑封面 2 项），`tsc` / `eslint` / `prettier` 全绿；后端 198 项通过（1 项手动验收 ignored），`cargo fmt --check` 通过；0.15.1.4 放大歌词视觉优化仅改前端，`tsc` / `eslint` / `prettier` 与 44 文件 450 项测试通过；未打包。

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
- **Windows 副文件夹显示 `unknown` 且删不掉**：统一只把 `file_type().is_symlink()` 判定为副文件夹链接（普通目录 `.jlocal` 等不再被误判）；读取链接目标失败时不再回退 `unknown`；删除时按 `is_symlink_dir()`（junction → `remove_dir`）/ `is_symlink_file()`（`remove_file`）处理，普通目录直接拒绝，避免误删或残留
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
- Windows 日志文件名解析兼容反斜杠路径；PATH 查找外部工具自动补全 `.exe/.cmd/.bat`；补全多尺寸 `icon.ico` 应用图标；Windows 跳过仅 macOS 需要的未聚焦 hover 合成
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

> 承接 v0.9.8：一轮全量缺陷排查后的集中修复，重点在**换曲库/删文件的数据安全**、**播放竞态**与**扫描稳定性**。功能入口与交互流程保持不变。

### 🔴 数据安全：换曲库与删除文件

- **等价路径不再清空整库**：换音乐文件夹时改为「原始路径 + canonicalize 路径」双形式比较。此前把曲库改成指向同一目录的另一种写法（符号链接、含 `..`、大小写差异）会被判成「完全不同」，整库记录连同喜欢/播放历史被外键级联删除且不可恢复
- **整目录被删的记录不再永久残留**：此前只清理「父目录仍存在」的缺失文件，用户删掉整个专辑目录后记录永远留着（列表可见、播放/收藏/删除却全被路径校验拒绝）。现在若最近存在的祖先仍在曲库根内，即判定为真实删除并清理；外接盘未挂载、或二级文件夹的符号链接目标不可达时（祖先链断在悬空链接上），仍严格保留
- **换曲库清理与扫描串行**：清理改在全局扫描锁内执行，旧扫描不会再把刚删掉的旧目录歌曲写回成幽灵记录

### 🎵 播放与队列

- **切歌竞态修复**：准备过程中此前先点击的歌可能覆盖用户最后点击的歌。新增播放请求序号，过期请求直接放弃
- **同一列表内切歌不重置队列**：此前每次单击都会重建队列，shuffle 模式下整队重新洗牌、已播上下文丢失。现在按歌曲集合判断，同一批歌曲只更新当前索引，并同步更新队列来源（随机播放按来源决定候选范围）
- **底栏爱心处理隐藏歌曲**：正在播放的隐藏歌曲点喜欢时同时取消隐藏，否则「我喜欢」列表过滤后看不到它

### 🖼️ 元数据与封面

- **解析失败时不覆盖正确元数据**：占位记录（「无法播放 / 不支持的格式 / 0 秒」）此前会无条件覆盖库里已有的正确标题/歌手/专辑/时长。现在占位记录只刷新封面与增量扫描字段，解析成功后仍可自愈
- **播放缓存原子写入**：先写 `.part` 临时文件、`sync_all` 后再 rename，并拒绝 0 字节产物；缓存命中时跳过空文件。半截缓存不会再让播放一直失败且无法自愈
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

- 后端 **140** 测试通过（新增等价路径、整目录删除、悬空符号链接、缓存原子写入、占位元数据、回退计数、隐藏口径等回归用例），`cargo clippy --all-targets --no-default-features` 0 warning、`cargo fmt --check` 0 diff
- 前端 **152** 测试通过（新增虚拟列表滚动、搜索清空、队列复用与来源、隐藏歌曲喜欢等用例），`tsc` / `eslint` / `prettier` 全绿

## v0.9.8 (2026-12-03)

> 播放与扫描稳定性改进，同时修复歌曲行鼠标播放与右下角提示遮挡问题。

### 🎵 播放与元数据

- 改进播放准备流程与缓存处理，保持原始曲库路径与播放历史一致
- 完善扫描阶段的元数据与封面入库，解析失败时保留已有正确信息

### 🖱️ 播放交互与提示

- 歌曲行改为**单击播放**（Cmd/Ctrl/Shift 仍用于多选），快捷键说明同步从「双击」改为「单击」
- 右下角提示上移 96px，避开 80px 高的播放栏；喜欢/隐藏提示移除 ❤️/🚫 图标，只保留纯文字

### 📈 验证

- 后端 **127** 测试通过，`cargo clippy --all-targets --no-default-features` 0 warning、`cargo fmt --check` 0 diff
- 前端 **143** 测试通过，`tsc` / `eslint` / `prettier` / `vite build` 全绿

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
- **IPC 只回传统计** — `scan_folder`/启动扫描统一返回 `ScanSummary`（正常 / 跳过 / 元数据异常 / 已保存 / 保存失败），不再把含封面的整库 `Song` 列表经 serde + IPC 回传；前端提示区分「发现 N 首 / 入库 N 首 / 写库失败 / 元数据异常」
- 扫描 IPC 超时 5 分钟 → 30 分钟，适配大曲库/NAS 与启动扫描排队
- 扩展名判断统一收口到 `constants`（唯一真源）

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

- **两份扫描实现已分叉** → 抽出 `scanner::scan_and_persist`（清理 → 扫描 → 落库 → 回收缩略图 → 广播）供启动扫描与设置页扫描共用。启动扫描此前**没有**缩略图回收（导致该功能几乎不执行），设置页则漏了自动隐藏项。顺带修复一个用户可见 bug：两个调用点都用 `mem::take` 搬空结果 Vec 后才返回，前端读到的是空数组 → **扫描提示永远是「发现 0 首歌曲」**
- **元数据提取失败导致整首丢弃** → 标签损坏但音频流可解的文件（播放器其实能播）因 `return Err` **永远不入库**，且文件名兜底逻辑写在 return 之后、永远走不到。改为回退到「文件名作标题 + symphonia 估算时长」并入库，失败原因汇总供界面提示
- **play 失败后播放状态机残留** → `manager.play()` 失败时用 `?` 提前返回，而此前已 `h.stop()` 且清空 handle，界面残留「播放中」、进度冻结、实际无声且不会自我纠正。改为显式置为 `Stopped`、清空 position/duration，并广播 `playback_error`
- **多声道文件被当作「正常结束」** → 3 声道及以上返回 `None` → 解码器报错 → 引擎置停止 → 轮询判为自然结束，于是**播放次数已 +1 却 0 秒跳过**。改为下混为立体声
- **嵌套符号链接产生「幽灵歌」** → 扫描会跟进任意深度的符号链接并以链接路径入库，而二级文件夹白名单只登记一级子项 → 这些歌在列表可见，但播放/收藏/删除全部返回 Access denied。白名单改为递归收集（只对真实目录递归，链接成环也不会失控）
- **隐藏歌曲计数与列表口径不一致** → `hidden_songs` 对 `songs` 无外键，历史数据可能含未入库路径，计数用 `COUNT(*)` 而列表用 INNER JOIN → 数字对不上。计数与路径查询统一加 `EXISTS` 过滤，写入侧也加守卫
- **自动隐藏的恢复逻辑无法撤销** → 用户取消隐藏只是 `DELETE`，没有任何地方记住「用户取消过」，下次扫描又隐藏回来（`is_auto_hidden` 列全程无人读取）。新增 `unhidden_overrides` 表记录用户意愿：自动隐藏跳过这些路径，用户手动重新隐藏则清除标记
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
