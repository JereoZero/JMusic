# Changelog

All notable changes to JlocalMusic will be documented in this file.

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
