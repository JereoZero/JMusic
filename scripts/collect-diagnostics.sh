#!/usr/bin/env bash
# JlocalMusic 本机故障诊断信息一键收集（macOS）
#
# 用途：当 JlocalMusic 卡死 / 闪退 / 行为异常时，运行本脚本把现场信息收集到一个
# 带时间戳的目录并打包成 zip，然后把这个目录/zip 的路径告诉助手即可定位问题。
# 本脚本只读取信息并复制到 diagnostics 目录，不会修改或删除任何用户数据。
#
# 用法：
#   bash scripts/collect-diagnostics.sh
# 可选环境变量：
#   JLOCAL_DIAG_DIR  指定收集输出目录（默认：仓库上一层目录下的 diagnostics/）
#   JLOCAL_DATA_DIR  应用数据目录覆盖（与开发时 JLOCAL_DATA_DIR 保持一致；默认 ~/Library/Application Support/com.jlocalmusic.app）

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PROJECT_ROOT="$(cd "$REPO_DIR/.." && pwd)"
DIAG_ROOT="${JLOCAL_DIAG_DIR:-$PROJECT_ROOT/diagnostics}"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_DIR="$DIAG_ROOT/diag-$STAMP"
APP_DATA_DIR="${JLOCAL_DATA_DIR:-$HOME/Library/Application Support/com.jlocalmusic.app}"

mkdir -p "$OUT_DIR/logs" "$OUT_DIR/crash-reports"
echo "收集目录: $OUT_DIR"

# ---------- 1. 系统 / 进程 / 应用版本 ----------
{
  echo "=== 收集时间 ==="
  date '+%Y-%m-%d %H:%M:%S %Z'
  echo
  echo "=== 系统 ==="
  sw_vers 2>/dev/null || true
  uname -a 2>/dev/null || true
  echo "CPU: $(sysctl -n machdep.cpu.brand_string 2>/dev/null || echo unknown)"
  echo "内存: $(sysctl -n hw.memsize 2>/dev/null || echo unknown) bytes"
  echo
  echo "=== JlocalMusic 相关进程 ==="
  pgrep -lf 'JlocalMusic|jlocal' 2>/dev/null || echo "(未运行)"
  echo
  echo "=== 应用版本 ==="
  for app in "/Applications/JlocalMusic.app" "$HOME/Desktop/JlocalMusic.app" \
             "$REPO_DIR/src-tauri/target/release/bundle/macos/JlocalMusic.app"; do
    if [ -d "$app" ]; then
      version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist" 2>/dev/null || echo unknown)"
      mtime="$(stat -f '%Sm' -t '%Y-%m-%d %H:%M:%S' "$app" 2>/dev/null || echo unknown)"
      echo "$app | version=$version | mtime=$mtime"
    fi
  done
  echo
  echo "=== 应用数据目录 ==="
  echo "APP_DATA_DIR=$APP_DATA_DIR"
  if [ -d "$APP_DATA_DIR" ]; then
    du -sh "$APP_DATA_DIR" 2>/dev/null || true
    ls -la "$APP_DATA_DIR" 2>/dev/null | head -n 40 || true
    if [ -f "$APP_DATA_DIR/library-root" ]; then
      echo "library-root: $(cat "$APP_DATA_DIR/library-root" 2>/dev/null || true)"
    fi
  else
    echo "(目录不存在)"
  fi
} > "$OUT_DIR/system.txt" 2>&1

# ---------- 2. 持久化日志（当前 + 轮转备份） ----------
shopt -s nullglob
log_files=("$APP_DATA_DIR"/logs/*)
if [ ${#log_files[@]} -gt 0 ]; then
  for f in "${log_files[@]}"; do
    [ -f "$f" ] && cp "$f" "$OUT_DIR/logs/" 2>/dev/null || true
  done
  echo "已复制 ${#log_files[@]} 个日志文件" > "$OUT_DIR/logs/README.txt"
else
  cat > "$OUT_DIR/logs/README.txt" <<MSG
未找到持久化日志目录: $APP_DATA_DIR/logs
可能原因：
1) 当前安装的 app 还是旧版本（尚未包含持久化诊断功能）；
2) 应用数据目录被 JLOCAL_DATA_DIR 改到了别处（请用同名环境变量重跑本脚本）；
3) 应用尚未启动过新版本。
MSG
  echo "未找到持久化日志: $APP_DATA_DIR/logs"
fi
shopt -u nullglob

# ---------- 3. 最近崩溃报告（macOS DiagnosticReports） ----------
CRASH_DIR="$HOME/Library/Logs/DiagnosticReports"
if [ -d "$CRASH_DIR" ]; then
  find "$CRASH_DIR" -maxdepth 1 -type f \( -iname '*jlocal*' \) -mtime -30 -print0 2>/dev/null \
    | xargs -0 ls -t 2>/dev/null | head -n 5 | while IFS= read -r crash; do
        [ -f "$crash" ] && cp "$crash" "$OUT_DIR/crash-reports/" 2>/dev/null || true
      done
fi
if [ -z "$(ls -A "$OUT_DIR/crash-reports" 2>/dev/null)" ]; then
  echo "最近 30 天没有找到 jlocal 相关崩溃报告" > "$OUT_DIR/crash-reports/README.txt"
fi

# ---------- 4. 数据库完整性（只读） ----------
{
  # 实际数据库在 data/music.db；根目录旧版遗留的 0 字节 music.db 不应优先选中
  if [ -f "$APP_DATA_DIR/data/music.db" ]; then
    db_path="$APP_DATA_DIR/data/music.db"
  else
    db_path="$(find "$APP_DATA_DIR" -maxdepth 3 -name 'music.db' -type f -size +0 2>/dev/null | head -n 1)"
  fi
  if [ -n "$db_path" ]; then
    echo "数据库: $db_path"
    ls -lh "$db_path" 2>/dev/null || true
    if command -v sqlite3 >/dev/null 2>&1; then
      echo "--- PRAGMA quick_check ---"
      sqlite3 "file:$db_path?mode=ro" 'PRAGMA quick_check;' 2>&1 || true
    else
      echo "(系统无 sqlite3，跳过完整性检查)"
    fi
  else
    echo "未找到 music.db"
  fi
} > "$OUT_DIR/db.txt" 2>&1

# ---------- 5. 最近 10 分钟统一系统日志（只保留 jlocal 相关） ----------
if command -v log >/dev/null 2>&1; then
  log show --style compact --last 10m --predicate 'process CONTAINS[c] "jlocal"' 2>/dev/null \
    | tail -n 4000 > "$OUT_DIR/unified-log-last10m.txt" || true
else
  echo "(系统无 log 命令)" > "$OUT_DIR/unified-log-last10m.txt"
fi

# ---------- 6. 打包 ----------
ZIP_PATH="$OUT_DIR.zip"
if command -v ditto >/dev/null 2>&1; then
  ditto -c -k --sequesterRsrc --keepParent "$OUT_DIR" "$ZIP_PATH" 2>/dev/null || true
fi

echo "收集完成："
echo "  目录: $OUT_DIR"
[ -f "$ZIP_PATH" ] && echo "  压缩包: $ZIP_PATH"
echo "把上面的目录或 zip 路径发给助手即可。"
