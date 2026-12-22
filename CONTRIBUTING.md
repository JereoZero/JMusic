# 贡献指南

感谢你对 JlocalMusic 项目的关注！欢迎提交 Issue 和 Pull Request。

## 🐛 提交 Bug

在提交 Bug 之前，请先：

1. 搜索 [Issues](https://github.com/JereoZero/JMusic/issues) 确认是否已被报告
2. 确认你使用的是最新版本
3. 准备好以下信息：
   - 操作系统和版本
   - JlocalMusic 版本号
   - 复现步骤
   - 期望行为和实际行为
   - 截图或日志（如有）

## 💡 提交功能建议

1. 先搜索 Issues 确认是否已有类似建议
2. 详细描述功能需求和使用场景
3. 说明为什么这个功能对项目有价值

## 🔧 开发环境设置

### 前置要求

- Node.js 18+（CI 使用 Node.js 22）
- Rust stable
- macOS：Xcode Command Line Tools；Windows：Visual Studio Build Tools 2022（勾选「使用 C++ 的桌面开发」）+ WebView2
- npm（仓库包含 `package-lock.json`）

### 安装步骤

```bash
# 克隆仓库
git clone https://github.com/JereoZero/JMusic.git
cd JMusic

# 安装依赖
npm install

# 启动开发服务器
npm run tauri:dev
```

## 📝 代码规范

### TypeScript/React

- 使用 TypeScript，避免 `any` 类型
- 组件使用函数式组件 + Hooks
- 状态管理使用 Zustand
- 样式使用 Tailwind CSS

### Rust

- 遵循 Rust 标准格式化（`cargo fmt`）
- 使用 `clippy` 进行代码检查
- 异步代码使用 tokio 运行时
- 数据库操作使用 sqlx

### 提交信息

使用约定式提交：

```
feat: 添加新功能
fix: 修复 bug
docs: 文档更新
style: 代码格式调整
refactor: 代码重构
test: 测试相关
chore: 构建/工具相关
```

## 🔄 Pull Request 流程

1. Fork 本仓库
2. 创建功能分支：`git checkout -b feature/your-feature`
3. 提交更改：`git commit -m 'feat: your feature'`
4. 推送分支：`git push origin feature/your-feature`
5. 创建 Pull Request

### PR 检查清单

- [ ] `npm run check` 通过（typecheck + lint + format）
- [ ] `npx vitest run` 通过
- [ ] `cargo fmt --check`、`cargo test`、`cargo clippy --all-targets --no-default-features` 通过
- [ ] 提交信息符合约定式提交规范

## 🚀 版本发布（维护者）

### 1. 发版前验证

```bash
npm run check
npx vitest run

cd src-tauri
cargo fmt --check
cargo test
cargo clippy --all-targets --no-default-features
cd ..

npm run gen:types
git status --porcelain -- src/types/generated/
```

### 2. 更新版本号

```bash
node scripts/version.js 0.9.9   # 或 patch / minor / major
node scripts/version.js current
```

该脚本更新 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src/config/index.ts`。
还需手动确认：

- `package-lock.json` 两处 `version`
- `src-tauri/Cargo.lock` 的 `jlocal` 版本（`cargo test` 会自动刷新）
- **必须**在 `src/views/SettingsView.tsx` 的 `VERSION_HISTORY` 顶部追加本版本更新内容（用户可见的更新日志，pre-push 会校验）
- `README.md` / `README-zh.md` 版本历史
- `CHANGELOG.md` 新版本条目

### 3. 同步文档

```bash
bash scripts/sync-docs.sh
```

需要手动补齐 `CHANGELOG.md`、`README.md`、`README-zh.md`、`docs/DEVELOPMENT_LOG.md`、`docs/PROJECT.md`、`docs/FEATURES_AND_LOGIC.md` 的版本条目（`docs/` 为本地文档，已被 `.gitignore` 排除，不随 Git 推送）。
pre-push 钩子会检查类型生成和文档版本，未同步会阻止推送。

### 4. 提交并推送 main + tag

```bash
git add -A
git commit -m "release(vX.Y.Z): 简要说明"
git tag -a vX.Y.Z -m "vX.Y.Z: 简要说明"

# 必须同时推送 main 和 tag
git push origin main vX.Y.Z
```

> 只推 `main` 只跑 CI，不会生成安装包；tag 才会触发构建。

### 5. 本地构建安装包并整理到 out/

仓库根目录的 `out/` 专门存放准备上传到 GitHub Releases 的安装包，已写入 `.gitignore`，**不要提交到源码仓库**。每次发版按版本号整理以下两个文件：

```
out/JlocalMusic_<version>_aarch64.dmg
out/JlocalMusic_<version>_x64-setup.exe
```

安装包必须在目标系统上构建（Tauri 不支持在单一平台上交叉产出两端的完整安装包）：

```bash
# macOS（Apple Silicon）：产出 .app + .dmg
npm run tauri:build -- --bundles dmg
cp src-tauri/target/release/bundle/dmg/JlocalMusic_<version>_aarch64.dmg out/

# Windows（x64，在 Windows 机器上执行）：产出 NSIS .exe
npm run tauri:build
# 产物：src-tauri\target\release\bundle\nsis\JlocalMusic_<version>_x64-setup.exe
# 将该 exe 复制到 Mac 仓库根目录的 out/
```

Windows 构建说明见 [WINDOWS-BUILD.md](WINDOWS-BUILD.md)。上传前可以用 `shasum -a 256 out/*` 记录校验值。

### 6. GitHub Actions 与 Release

- 工作流：`.github/workflows/build.yml`（`Build and Release`）
- main / PR：运行 `ci`（前端 build、类型同步、lint、format、tsc、vitest、cargo check/test）
- tag `vX.Y.Z`：`ci` 通过后在 `macos-latest` 构建 arm64 dmg/app，并创建 **Draft release** `Jlocal vX.Y.Z`
- **当前 tag 自动构建只包含 macOS arm64 安装包**；Windows x64 的 NSIS 安装包尚未加入 Actions 构建矩阵，需要按第 5 节在 Windows 本机手动打包后上传到该 Draft Release（或本地放入 `out/` 归档）

查看状态：

```bash
gh run list --limit 5
gh release list --limit 5
```

构建成功后需要到 GitHub Releases 手动检查并 **Publish** draft。

## 🏗️ 项目架构

```
Jlocal/
├── src/                    # React 前端
│   ├── api/                # Tauri 命令调用
│   ├── components/         # UI 组件
│   ├── stores/             # Zustand 状态管理
│   └── views/              # 页面视图
└── src-tauri/              # Rust 后端
    └── src/
        ├── commands/       # Tauri 命令定义
        ├── database.rs     # SQLite 数据库
        ├── player.rs       # 音频播放器
        └── scanner.rs      # 文件扫描
```

## 📞 联系方式

如有问题，可以：
- 在 GitHub 上开 Issue
- 查看 [Wiki](https://github.com/JereoZero/JMusic/wiki)（如有）

---

再次感谢你的贡献！
