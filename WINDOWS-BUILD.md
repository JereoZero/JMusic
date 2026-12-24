# Windows 构建说明（JlocalMusic v1.6.1）

这个压缩包是 Windows 打包用的完整源码，已包含 Windows 专用配置：

- `src-tauri/tauri.windows.conf.json`：Tauri 在 Windows 上会自动合并它（原生深色标题栏、非透明窗口、NSIS 简体中文 / 英文安装包、currentUser 安装模式）。
- `src-tauri/icons/icon.ico`：Windows 多尺寸应用图标（约 22% 圆角透明边角）。
- `scripts/generate-types.mjs`：跨平台类型生成脚本，不依赖 bash，Windows 可直接跑。
- `.npmrc`：设置 `legacy-peer-deps=true`，避免 npm 10 对 ESLint 10 / eslint-plugin-react 的 peer 依赖报错。

## 1. 环境准备

需要安装：

1. **Node.js 20 LTS 或 22**（自带 npm）
2. **Rust stable**（通过 [rustup](https://rustup.rs/) 安装，默认工具链 `x86_64-pc-windows-msvc`）
3. **Visual Studio Build Tools 2022**：安装时勾选「使用 C++ 的桌面开发」（MSVC v143 + Windows 10/11 SDK）
4. **WebView2 Runtime**：Windows 11 自带；Windows 10 如没有请安装 Evergreen Runtime
5. 首次构建需要联网：Cargo 拉取 crates / git 依赖、Tauri 下载 NSIS 打包工具

验证环境（PowerShell 或 CMD）：

```powershell
node -v
npm -v
rustc --version
cargo --version
```

## 2. 解压与构建

建议解压到**纯英文路径**（例如 `D:\dev\JlocalMusic-1.2.0`），避免中文路径或空格带来不必要的麻烦。

```powershell
cd D:\dev\JlocalMusic-1.2.0
npm install
npm run tauri:build
```

说明：

- `npm run tauri:build` 会先执行 `npm run build`（`prebuild` 自动运行 `npm run gen:types` 生成 TS 类型，再 `tsc && vite build`），然后编译 Rust release 并打 NSIS 安装包。
- 如果只想先验证前端：`npm run build`。
- 如果想跑开发模式：`npm run tauri:dev`。
- 首次构建 Rust 依赖会编译较久（5～15 分钟，取决于机器）；release 配置启用了 LTO，内存占用会偏高。

## 3. 产物位置与 out/ 整理

构建成功后，安装包在：

```
src-tauri\target\release\bundle\nsis\JlocalMusic_<version>_x64-setup.exe
```

（例如 v1.3.2 为 `JlocalMusic_1.3.2_x64-setup.exe`，以实际输出为准。）

本机约定：Windows 安装包成品统一放到 `E:\AI-dev-app\JLocal`（不再放桌面）；Windows 构建 / 更新需等用户明确指令后再执行。

将安装包复制到 Mac 仓库根目录的 `out/`，与 macOS 的 `.dmg` 一起作为准备上传 GitHub Releases 的发布包：

```
out/JlocalMusic_<version>_aarch64.dmg
out/JlocalMusic_<version>_x64-setup.exe
```

- `out/` 已写入 `.gitignore`，只用于本地归档和上传 Release，不要提交到源码仓库。
- Windows 安装包必须在 Windows 上构建；当前 GitHub Actions 的 tag 构建只自动产出 macOS arm64 安装包，Windows 安装包需要按本文档在本机构建后手动上传到 Draft Release。
- 上传前可在 Mac 上执行 `shasum -a 256 out/*` 记录 SHA-256 校验值。

## 4. 常见问题

- **`cargo test export_bindings` 编译失败并提示 `dist` 不存在**：`scripts/generate-types.mjs` 会自动创建占位 `dist/`，请确认没有删掉 `scripts/`。
- **npm install 报 peer 依赖冲突**：确认项目根目录的 `.npmrc` 存在（`legacy-peer-deps=true`），或者手动执行 `npm install --legacy-peer-deps`。
- **cargo / link.exe 找不到**：确认已安装 VS Build Tools 的「使用 C++ 的桌面开发」，并在普通 PowerShell / CMD 中能执行 `rustc -vV`（看到 `host: x86_64-pc-windows-msvc`）。
- **NSIS 下载失败**：检查网络 / 代理后重试 `npm run tauri:build`。
