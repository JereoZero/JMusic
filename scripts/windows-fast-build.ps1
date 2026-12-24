# Windows 快速验证构建（不改 Cargo.toml 的正式 release 配置）
# 用法：在仓库根目录执行 npm run tauri:build:win-fast
# 原理：通过环境变量覆盖本次 Cargo profile，关闭 fat LTO、提高 codegen-units、开启增量代码生成。
# 说明：首次使用快速参数会重新编译一次依赖并写入 src-tauri/target 缓存；之后保留 target
#      和 node_modules，增量编译通常只需几十秒到两分钟。正式发布仍用 npm run tauri:build。

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$env:CARGO_PROFILE_RELEASE_LTO = 'false'
$env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '16'
$env:CARGO_PROFILE_RELEASE_OPT_LEVEL = '2'
$env:CARGO_PROFILE_RELEASE_INCREMENTAL = 'true'
$env:CARGO_INCREMENTAL = '1'
$start = Get-Date
& npm run tauri:build
$code = $LASTEXITCODE
$seconds = ((Get-Date) - $start).TotalSeconds
Write-Host ("fast-build exit={0} total_sec={1:N1}" -f $code, $seconds)
if ($code -ne 0) { exit $code }

$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$bundleDir = Join-Path $root 'src-tauri\target\release\bundle\nsis'
$bundleVersion = $version -replace '^(\d+\.\d+\.\d+)\.\d+$', '$1'
$bundle = Join-Path $bundleDir ("JlocalMusic_{0}_x64-setup.exe" -f $bundleVersion)
if (Test-Path -LiteralPath $bundle) {
  $item = Get-Item -LiteralPath $bundle
  Write-Host ("installer={0} size={1}" -f $item.FullName, $item.Length)
} else {
  Write-Warning "未找到预期安装包：$bundle"
}